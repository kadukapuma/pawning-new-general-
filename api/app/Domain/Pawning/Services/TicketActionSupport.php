<?php

namespace App\Domain\Pawning\Services;

use App\Domain\Accounting\Services\DayOpeningService;
use App\Domain\Accounting\Services\JournalLineData;
use App\Domain\Accounting\Services\LedgerPoster;
use App\Domain\Core\Services\SequenceService;
use App\Domain\Core\Support\Money;
use App\Domain\Forfeit\Models\ForfeitPromise;
use App\Domain\Pawning\Models\PawnTicket;
use App\Domain\Pawning\Models\PawnTicketEvent;
use App\Domain\Pawning\Models\PawnTransaction;
use Illuminate\Validation\ValidationException;

/**
 * Shared plumbing for payment / renewal / redemption. Locking a ticket needs an
 * open day and stores its state on the next transaction, so LoanReversalService
 * can put it back.
 */
abstract class TicketActionSupport
{
    public function __construct(
        protected TicketCalculator $calculator,
        protected SequenceService $sequences,
        protected LedgerPoster $ledger,
    ) {}

    private ?array $before = null;

    /** False for actions that move no money (block / unblock). */
    protected function needsOpenDay(): bool
    {
        return true;
    }

    /** Lock the ticket row (in the working branch) and check it can take this action. */
    protected function lock(int $ticketId, bool $allowBlocked): PawnTicket
    {
        $ticket = PawnTicket::with(['scheme', 'schemeVersion', 'customer'])->lockForUpdate()->findOrFail($ticketId);
        $this->assertOpen($ticket, $allowBlocked);
        if ($this->needsOpenDay()) {
            app(DayOpeningService::class)->assertOpen($ticket->branch_id);
        }
        $this->before = self::snapshot($ticket);

        return $ticket;
    }

    protected function assertOpen(PawnTicket $ticket, bool $allowBlocked): void
    {
        if (! $ticket->isActive()) {
            throw ValidationException::withMessages(['ticket' => "Ticket {$ticket->receipt_no} is {$ticket->status}."]);
        }
        if ($ticket->is_blocked && ! $allowBlocked) {
            throw ValidationException::withMessages(['ticket' => "Ticket {$ticket->receipt_no} is blocked: {$ticket->block_reason}"]);
        }
    }

    /** Everything a payment, renewal or redemption may change. */
    private static function snapshot(PawnTicket $t): array
    {
        return [
            'ticket' => [
                'status' => $t->status,
                'principal_current' => (string) $t->principal_current,
                'interest_months_paid' => $t->interest_months_paid,
                'interest_part_paid' => (string) $t->interest_part_paid,
                'letter_charges_paid' => (string) $t->letter_charges_paid,
                'arrears_stage' => $t->arrears_stage,
                'forfeit_queued_at' => $t->forfeit_queued_at?->toDateTimeString(),
                'redeemed_at' => null,
            ],
            'items' => $t->items()->pluck('status', 'id')->all(),
            'pending_promises' => ForfeitPromise::where('pawn_ticket_id', $t->id)->where('status', ForfeitPromise::PENDING)->pluck('id')->all(),
            'last_event_id' => (int) PawnTicketEvent::where('pawn_ticket_id', $t->id)->max('id'),
        ];
    }

    protected function assertDiscountAllowed(string $discount): void
    {
        if (Money::isPositive($discount) && ! auth()->user()?->can('pawn.discount')) {
            throw ValidationException::withMessages(['discount' => 'You are not allowed to give discounts.']);
        }
    }

    protected function newTransaction(PawnTicket $ticket, string $type, array $values): PawnTransaction
    {
        return PawnTransaction::create($values + [
            'before_snapshot' => $this->before,
            'branch_id' => $ticket->branch_id,
            'pawn_ticket_id' => $ticket->id,
            'txn_no' => $this->sequences->next(PawnTransaction::SEQUENCE[$type], $ticket->branch_id),
            'type' => $type,
            'txn_at' => now(),
            'business_date' => today(),
            'created_by' => auth()->id(),
        ]);
    }

    /** @param list<JournalLineData> $lines */
    protected function post(PawnTransaction $txn, PawnTicket $ticket, array $lines, string $narration): void
    {
        $journal = $this->ledger->post($lines, $narration, $txn->business_date, $txn, $ticket->branch_id);
        $txn->update(['journal_entry_id' => $journal->id]);
    }

    /** Helpers so journal lines always carry the ticket and customer. */
    protected function dr(PawnTicket $t, string $account, string $amount, string $desc): JournalLineData
    {
        return JournalLineData::debit($account, $amount, $desc, $t->id, $t->customer_id);
    }

    protected function cr(PawnTicket $t, string $account, string $amount, string $desc): JournalLineData
    {
        return JournalLineData::credit($account, $amount, $desc, $t->id, $t->customer_id);
    }
}
