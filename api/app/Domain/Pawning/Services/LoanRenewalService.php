<?php

namespace App\Domain\Pawning\Services;

use App\Domain\Core\Support\Money;
use App\Domain\Customers\Services\CustomerExposure;
use App\Domain\Forfeit\Models\ForfeitPromise;
use App\Domain\Pawning\Calculation\CycleDates;
use App\Domain\Pawning\Calculation\SchemeSelector;
use App\Domain\Pawning\Calculation\Valuation;
use App\Domain\Pawning\Models\LoanApproval;
use App\Domain\Pawning\Models\PawnTicket;
use App\Domain\Pawning\Models\PawnTicketEvent;
use App\Domain\Pawning\Models\PawnTransaction;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/**
 * Renew: the customer pays everything due and optionally part of the loan.
 * The old ticket closes as "renewed" and a linked ticket opens with new
 * numbers, scheme and due date. Only early-rate tickets restart interest on renewal.
 */
class LoanRenewalService extends TicketActionSupport
{
    /**
     * $amount is everything the customer pays: interest and charges are taken first, the rest
     * reduces the loan. Without it, $principalPayment is paid on top of what is due.
     */
    public function quote(PawnTicket $ticket, ?int $schemeId, string $principalPayment = '0', string $discount = '0', int $months = 1, ?string $amount = null): array
    {
        $this->assertOpen($ticket, false);
        $ticket->loadMissing('items');
        $s = $this->calculator->statement($ticket);
        $stamp = $this->calculator->stampDuty($ticket);
        $charges = Money::add($s->interest, $s->serviceCharge, $s->letterCharge, $stamp);
        $due = Money::max(Money::sub($charges, $discount), 0);
        if ($amount !== null) {
            $principalPayment = Money::max(Money::sub($amount, $due), 0);
        }
        $newPrincipal = Money::sub($s->principal, $principalPayment);

        $valuation = app(ItemValuer::class)->value($ticket->items->map(fn ($i) => [
            'category_id' => $i->category_id, 'article_type_id' => $i->article_type_id, 'condition_id' => $i->condition_id,
            'karat_id' => $i->karat_id, 'description' => $i->description, 'quantity' => $i->quantity,
            'gross_weight' => (string) $i->gross_weight, 'net_weight' => (string) $i->net_weight,
            'density_reading' => $i->density_reading,
        ])->all());
        $version = $schemeId ? app(SchemeSelector::class)->versionOn($schemeId, today()) : null;
        $max = $version ? Valuation::maxLoan($valuation['market_value'], $version->max_loan_percent) : null;

        return [
            'statement' => $s->toArray(),
            'interest_restarts' => $ticket->schemeVersion->hasEarlyRate((string) $ticket->principal_original),
            'stamp_duty' => Money::of($stamp),
            'due' => $due,
            'principal_payment' => Money::of($principalPayment),
            'to_collect' => Money::max(Money::sub(Money::add($charges, $principalPayment), $discount), 0),
            'new_principal' => $newPrincipal,
            'new_rate_range' => $version?->rateRange($newPrincipal),
            'market_value' => $valuation['market_value'],
            'max_loan' => $max,
            'max_term' => $version?->max_term_months,
            'is_silver' => $valuation['is_silver'],
            'new_maturity' => CycleDates::maturity(today(), $months)->toDateString(),
            'approval_reasons' => $max !== null ? $this->approvalReasons($newPrincipal, $max) : [],
            '_statement' => $s,
            '_charges' => $charges,
            '_valuation' => $valuation,
        ];
    }

    /**
     * @param  array{scheme_id:int, months:int, amount?:string|float|null, principal_payment?:string|float|null, discount?:string|float|null, remarks?:?string}  $data
     */
    public function renew(int $ticketId, array $data): PawnTransaction|LoanApproval
    {
        return DB::transaction(fn () => $this->run($ticketId, $data, null));
    }

    /** Called by LoanApprovalService with the approval row locked. */
    public function completeApproved(LoanApproval $approval): PawnTransaction
    {
        return $this->run($approval->pawn_ticket_id, $approval->payload, $approval);
    }

    private function run(int $ticketId, array $data, ?LoanApproval $approval): PawnTransaction|LoanApproval
    {
        $ticket = $this->lock($ticketId, false);
        $amount = isset($data['amount']) ? Money::of($data['amount']) : null;
        $field = $amount !== null ? 'amount' : 'principal_payment';
        $discount = Money::of($data['discount'] ?? 0);
        $months = (int) $data['months'];
        $this->assertDiscountAllowed($discount);

        $q = $this->quote($ticket, (int) $data['scheme_id'], Money::of($data['principal_payment'] ?? 0), $discount, $months, $amount);
        $payment = $q['principal_payment'];
        $s = $q['_statement'];
        $new = $q['new_principal'];

        if ($amount !== null && Money::compare($amount, $q['due']) < 0) {
            throw ValidationException::withMessages(['amount' => 'At least Rs. '.number_format((float) $q['due'], 2).' is needed for the interest and charges.']);
        }
        if (! Money::isPositive($new)) {
            throw ValidationException::withMessages([$field => 'This pays the whole loan. Use Redeem instead.']);
        }
        if (Money::compare($discount, $q['_charges']) > 0) {
            throw ValidationException::withMessages(['discount' => 'Discount cannot be more than the interest and charges.']);
        }
        $version = app(SchemeSelector::class)->chosen((int) $data['scheme_id'], $new, $q['is_silver'], $ticket->branch_id, $ticket->scheme_id);
        if (Money::isPositive($payment) && Money::compare($new, $version->min_capital_after_part_payment) < 0) {
            throw ValidationException::withMessages([$field => 'At least Rs. '.number_format((float) $version->min_capital_after_part_payment, 2).' of the loan must remain.']);
        }
        if ($months < 1 || $months > $version->max_term_months) {
            throw ValidationException::withMessages(['months' => "Term must be 1 to {$version->max_term_months} months."]);
        }
        app(CustomerExposure::class)->assertCanBorrow($ticket->customer, '0', 0);

        if ($approval) {
            if (Money::compare($new, $approval->amount) !== 0) {
                throw ValidationException::withMessages(['approval' => 'The loan changed since this was approved. Send a new request.']);
            }
            LoanApprovalService::assertMaximumUnchanged($approval, $q['max_loan']);
        } elseif ($q['approval_reasons'] !== []) {
            return LoanApproval::create([
                'branch_id' => $ticket->branch_id,
                'type' => LoanApproval::RENEWAL,
                'customer_id' => $ticket->customer_id,
                'pawn_ticket_id' => $ticket->id,
                'business_date' => today(),
                'amount' => $new,
                'max_loan' => $q['max_loan'],
                'reasons' => $q['approval_reasons'],
                'payload' => $data,
                'requested_by' => auth()->id(),
            ]);
        }

        $valuation = $q['_valuation'];
        $child = PawnTicket::create([
            'branch_id' => $ticket->branch_id,
            'customer_id' => $ticket->customer_id,
            'scheme_id' => $version->scheme_id,
            'scheme_version_id' => $version->id,
            'renewed_from_id' => $ticket->id,
            'receipt_no' => $this->sequences->next('receipt', $ticket->branch_id),
            'ticket_no' => $this->sequences->next('ticket', $ticket->branch_id),
            'stock_no' => $this->sequences->next('stock', $ticket->branch_id),
            'pawn_date' => today(),
            'cycle_start_date' => $q['interest_restarts'] ? today() : $ticket->cycle_start_date,
            'interest_months_paid' => $q['interest_restarts'] ? 0 : max($ticket->interest_months_paid, $s->monthsElapsed),
            'maturity_date' => $q['new_maturity'],
            'valid_months' => $months,
            'gross_weight' => $valuation['gross_weight'],
            'net_weight' => $valuation['net_weight'],
            'assessed_value' => $valuation['assessed_value'],
            'market_value' => $valuation['market_value'],
            'principal_original' => $new,
            'principal_current' => $new,
            'monthly_interest_rate' => $version->rateRange($new)['rate'],
            'created_by' => auth()->id(),
            'updated_by' => auth()->id(),
        ]);
        $child->items()->createMany($valuation['items']);

        $txn = $this->newTransaction($ticket, PawnTransaction::RENEWAL, [
            'interest_days' => $s->days,
            'principal_before' => $s->principal,
            'interest_due' => $s->interest,
            'interest_paid' => $s->interest,
            'service_charge' => $s->serviceCharge,
            'postage_charge' => $s->letterCharge,
            'stamp_duty' => $q['stamp_duty'],
            'discount' => $discount,
            'principal_paid' => $payment,
            'principal_after' => $new,                       // carried to the new receipt
            'cash_received' => $q['to_collect'],
            'new_maturity_date' => $q['new_maturity'],
            'new_scheme_version_id' => $version->id,
            'remarks' => $data['remarks'] ?? null,
        ]);
        $this->post($txn, $ticket, [
            $this->dr($ticket, 'cash', $q['to_collect'], 'Received on renewal'),
            $this->dr($ticket, 'discount_allowed', $discount, 'Discount on renewal'),
            $this->dr($child, 'pawn_loans_receivable', $new, "Loan renewed from {$ticket->receipt_no}"),
            $this->cr($ticket, 'interest_income', $s->interest, "Interest {$s->monthsDue} month(s)"),
            $this->cr($ticket, 'service_charge_income', $s->serviceCharge, 'Service charge'),
            $this->cr($ticket, 'postage_income', $s->letterCharge, 'Letter postage'),
            $this->cr($ticket, 'stamp_duty_payable', $q['stamp_duty'], 'Stamp duty'),
            $this->cr($ticket, 'pawn_loans_receivable', $s->principal, "Loan closed by renewal to {$child->receipt_no}"),
        ], "Renewal {$txn->txn_no}: {$ticket->receipt_no} to {$child->receipt_no}");

        $this->newTransaction($child, PawnTransaction::RENEWAL_IN, [
            'principal_before' => 0,
            'principal_added' => $new,
            'principal_after' => $new,
            'new_maturity_date' => $q['new_maturity'],
            'new_scheme_version_id' => $version->id,
            'journal_entry_id' => $txn->journal_entry_id,
            'before_snapshot' => null,
            'remarks' => "Renewed from receipt {$ticket->receipt_no}",
        ]);

        $ticket->update([
            'status' => PawnTicket::STATUS_RENEWED,
            'principal_current' => 0,
            'arrears_stage' => 'none',
            'forfeit_queued_at' => null,
            'updated_by' => auth()->id(),
        ]);
        $ticket->items()->update(['status' => 'renewed']);
        ForfeitPromise::markKept($ticket);
        PawnTicketEvent::record($ticket, 'renewed', "Renewed to receipt {$child->receipt_no}", $q['to_collect'], ['new_ticket_id' => $child->id]);
        PawnTicketEvent::record($child, 'renewed', "Renewed from receipt {$ticket->receipt_no}", $new, ['old_ticket_id' => $ticket->id]);

        return $txn;
    }

    /** @return list<string> */
    private function approvalReasons(string $amount, string $maxLoan): array
    {
        return Money::compare($amount, $maxLoan) > 0
            ? ["Above today's maximum loan of Rs. ".number_format((float) $maxLoan, 2)]
            : [];
    }
}
