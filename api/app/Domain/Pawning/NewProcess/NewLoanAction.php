<?php

namespace App\Domain\Pawning\NewProcess;

use App\Domain\Accounting\Services\DayOpeningService;
use App\Domain\Forfeit\Models\ForfeitPromise;
use App\Domain\Pawning\Models\PawnTicket;
use App\Domain\Pawning\Models\PawnTicketEvent;
use App\Domain\Pawning\Models\PawnTransaction;

/**
 * For TicketActionSupport services of the new loan process: only touches
 * "new" tickets, needs an open day, and stores the ticket's state before the
 * change on the transaction so LoanReversalService can put it back.
 */
trait NewLoanAction
{
    private ?array $before = null;

    protected function process(): ?string
    {
        return PawnTicket::PROCESS_NEW;
    }

    protected function lock(int $ticketId, bool $allowBlocked): PawnTicket
    {
        $ticket = parent::lock($ticketId, $allowBlocked);
        app(DayOpeningService::class)->assertOpen($ticket->branch_id);
        $this->before = self::snapshot($ticket);

        return $ticket;
    }

    protected function newTransaction(PawnTicket $ticket, string $type, array $values): PawnTransaction
    {
        return parent::newTransaction($ticket, $type, $values + ['before_snapshot' => $this->before]);
    }

    /** Everything a payment, renewal or redemption may change. */
    private static function snapshot(PawnTicket $t): array
    {
        return [
            'ticket' => [
                'status' => $t->status,
                'principal_current' => (string) $t->principal_current,
                'interest_months_paid' => $t->interest_months_paid,
                'letter_charges_paid' => (string) $t->letter_charges_paid,
                'interest_paid_cycle' => (string) $t->interest_paid_cycle,
                'interest_carried' => (string) $t->interest_carried,
                'arrears_stage' => $t->arrears_stage,
                'forfeit_queued_at' => $t->forfeit_queued_at?->toDateTimeString(),
                'redeemed_at' => null,
            ],
            'items' => $t->items()->pluck('status', 'id')->all(),
            'pending_promises' => ForfeitPromise::where('pawn_ticket_id', $t->id)->where('status', ForfeitPromise::PENDING)->pluck('id')->all(),
            'last_event_id' => (int) PawnTicketEvent::where('pawn_ticket_id', $t->id)->max('id'),
        ];
    }
}
