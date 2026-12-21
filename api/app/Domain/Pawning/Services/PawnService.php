<?php

namespace App\Domain\Pawning\Services;

use App\Domain\Accounting\Services\DayOpeningService;
use App\Domain\Accounting\Services\JournalLineData;
use App\Domain\Accounting\Services\LedgerPoster;
use App\Domain\Core\Services\SequenceService;
use App\Domain\Core\Support\BranchContext;
use App\Domain\Core\Support\Money;
use App\Domain\Customers\Models\Customer;
use App\Domain\Customers\Services\CustomerExposure;
use App\Domain\Masters\Models\PawnSchemeVersion;
use App\Domain\Pawning\Calculation\CycleDates;
use App\Domain\Pawning\Calculation\SchemeSelector;
use App\Domain\Pawning\Calculation\StartedMonthInterest;
use App\Domain\Pawning\Models\PawnTicket;
use App\Domain\Pawning\Models\PawnTicketEvent;
use App\Domain\Pawning\Models\PawnTransaction;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/**
 * Writes new tickets and enters opening (carried-over) ones. Values are computed
 * from the articles and today's rates — the client only sends inputs.
 */
class PawnService
{
    public function __construct(
        private ItemValuer $valuer,
        private SchemeSelector $selector,
        private CustomerExposure $exposure,
        private SequenceService $sequences,
        private LedgerPoster $ledger,
        private DayOpeningService $day,
        private BranchContext $branch,
    ) {}

    /**
     * A ticket carried over from the paper / old system. The money was lent
     * before this system, so the ledger is credited to the head-office
     * account, not cash. The maximum loan is not checked: the money is already out.
     * interest_months_paid = months of interest paid before the ticket was entered here.
     *
     * @param  array{customer_id:int, items:list<array>, principal:string|float, pawn_date:string, scheme_id:int, months:int, interest_months_paid?:?int, legacy_receipt_no:string, remarks?:?string}  $data
     */
    public function createOpening(array $data): PawnTicket
    {
        return DB::transaction(function () use ($data) {
            $this->day->assertOpen($this->branch->requireId());
            $customer = Customer::lockForUpdate()->findOrFail($data['customer_id']);
            $principal = Money::of($data['principal']);
            $pawnDate = CarbonImmutable::parse($data['pawn_date'])->startOfDay();

            if (PawnTicket::where('legacy_receipt_no', $data['legacy_receipt_no'])->where('status', '!=', PawnTicket::STATUS_CANCELLED)->exists()) {
                throw ValidationException::withMessages(['legacy_receipt_no' => 'This old receipt number is already entered in this branch.']);
            }
            $this->exposure->assertCanBorrow($customer, $principal);

            $monthsPaid = (int) ($data['interest_months_paid'] ?? 0);
            $started = StartedMonthInterest::monthsElapsed($pawnDate, today());
            if ($monthsPaid > $started) {
                throw ValidationException::withMessages(['interest_months_paid' => "Only {$started} month(s) have started since the pawn date."]);
            }

            $valuation = $this->valuer->value($data['items']);
            $version = $this->selector->chosen((int) $data['scheme_id'], $principal, $valuation['is_silver'], $this->branch->requireId());

            return $this->persist($customer, $valuation, $version, $principal, (int) $data['months'], $pawnDate, true, $data['legacy_receipt_no'],
                $data['remarks'] ?? null, ['interest_months_paid' => $monthsPaid]);
        });
    }

    /**
     * Writes the ticket, its articles, the first transaction and the cash journal.
     * Callers validate first (LoanService, createOpening).
     *
     * @param  array<string, mixed>  $extra  more ticket columns
     */
    public function persist(
        Customer $customer,
        array $valuation,
        PawnSchemeVersion $version,
        string $amount,
        int $months,
        CarbonImmutable $pawnDate,
        bool $opening,
        ?string $legacyNo,
        ?string $remarks,
        array $extra = [],
    ): PawnTicket {
        $branchId = $this->branch->requireId();

        $ticket = PawnTicket::create($extra + [
            'branch_id' => $branchId,
            'customer_id' => $customer->id,
            'scheme_id' => $version->scheme_id,
            'scheme_version_id' => $version->id,
            'receipt_no' => $this->sequences->next('receipt'),
            'ticket_no' => $this->sequences->next('ticket'),
            'stock_no' => $this->sequences->next('stock'),
            'pawn_date' => $pawnDate,
            'cycle_start_date' => $pawnDate,
            'maturity_date' => CycleDates::maturity($pawnDate, $months),
            'valid_months' => $months,
            'gross_weight' => $valuation['gross_weight'],
            'net_weight' => $valuation['net_weight'],
            'assessed_value' => $valuation['assessed_value'],
            'market_value' => $valuation['market_value'],
            'principal_original' => $amount,
            'principal_current' => $amount,
            'monthly_interest_rate' => $version->rateRange($amount)['rate'],
            'is_opening' => $opening,
            'legacy_receipt_no' => $legacyNo,
            'created_by' => auth()->id(),
            'updated_by' => auth()->id(),
        ]);
        $ticket->items()->createMany($valuation['items']);

        $type = $opening ? PawnTransaction::OPENING : PawnTransaction::PAWN;
        $txn = PawnTransaction::create([
            'branch_id' => $branchId,
            'pawn_ticket_id' => $ticket->id,
            'txn_no' => $this->sequences->next(PawnTransaction::SEQUENCE[$type]),
            'type' => $type,
            'txn_at' => now(),
            'business_date' => $opening ? today() : $pawnDate,
            'principal_before' => 0,
            'principal_added' => $amount,
            'principal_after' => $amount,
            'cash_paid' => $opening ? 0 : $amount,
            'new_maturity_date' => $ticket->maturity_date,
            'new_scheme_version_id' => $version->id,
            'remarks' => $remarks,
            'created_by' => auth()->id(),
        ]);

        $journal = $this->ledger->post([
            JournalLineData::debit('pawn_loans_receivable', $amount, "Loan {$ticket->receipt_no}", $ticket->id, $customer->id),
            JournalLineData::credit($opening ? 'head_office_current' : 'cash', $amount,
                $opening ? "Opening ticket {$legacyNo}" : "Cash paid {$ticket->receipt_no}", $ticket->id, $customer->id),
        ], ($opening ? 'Opening ticket ' : 'Pawn ').$ticket->receipt_no, today(), $txn, $branchId);
        $txn->update(['journal_entry_id' => $journal->id]);

        PawnTicketEvent::record($ticket, $opening ? 'opening_entered' : 'pawned',
            $opening ? "Opening ticket from old receipt {$legacyNo}" : 'Pawned', $amount,
            ['scheme' => $version->scheme->code, 'months' => $months, 'value' => $valuation['assessed_value']]);

        return $ticket;
    }
}
