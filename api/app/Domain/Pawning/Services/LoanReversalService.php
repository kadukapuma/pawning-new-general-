<?php

namespace App\Domain\Pawning\NewProcess;

use App\Domain\Accounting\Models\JournalEntry;
use App\Domain\Accounting\Services\DayOpeningService;
use App\Domain\Forfeit\Models\ForfeitPromise;
use App\Domain\Pawning\Models\PawnTicket;
use App\Domain\Pawning\Models\PawnTicketEvent;
use App\Domain\Pawning\Models\PawnTransaction;
use App\Domain\Pawning\Services\TicketActionSupport;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/**
 * Undo the latest transaction of a new-process loan. The journal is reversed
 * on today's date, the ticket goes back to its stored state, and both the
 * original and the reversal stay in the history.
 */
class LoanReversalService extends TicketActionSupport
{
    protected function process(): ?string
    {
        return PawnTicket::PROCESS_NEW;
    }

    /** @return PawnTicket the ticket that is current again (or the cancelled one, for a new loan) */
    public function reverse(int $ticketId, string $reason): PawnTicket
    {
        return DB::transaction(function () use ($ticketId, $reason) {
            $ticket = PawnTicket::lockForUpdate()->findOrFail($ticketId);
            $this->assertProcess($ticket);
            app(DayOpeningService::class)->assertOpen($ticket->branch_id);
            $txn = $this->latest($ticket);

            // Reversing a renewed loan's first row means undoing the renewal itself.
            if ($txn->type === PawnTransaction::RENEWAL_IN) {
                $ticket = PawnTicket::lockForUpdate()->findOrFail($ticket->renewed_from_id);
                $txn = $this->latest($ticket);
            }

            match ($txn->type) {
                PawnTransaction::PAWN => $this->cancelLoan($ticket, $txn, $reason),
                PawnTransaction::PART_PAYMENT, PawnTransaction::REDEMPTION => $this->undo($ticket, $txn, $reason),
                PawnTransaction::ROUNDING => $this->undoRoundedRedemption($ticket, $txn, $reason),
                PawnTransaction::RENEWAL => $this->undoRenewal($ticket, $txn, $reason),
                default => throw ValidationException::withMessages(['ticket' => 'This transaction cannot be reversed.']),
            };

            return $ticket->fresh();
        });
    }

    private function undoRoundedRedemption(PawnTicket $ticket, PawnTransaction $rounding, string $reason): void
    {
        $this->reverseTxn($ticket, $rounding, $reason);
        $this->undo($ticket, $this->latest($ticket), $reason);
    }

    private function undoRenewal(PawnTicket $ticket, PawnTransaction $txn, string $reason): void
    {
        $child = PawnTicket::lockForUpdate()->where('renewed_from_id', $ticket->id)
            ->where('status', '!=', PawnTicket::STATUS_CANCELLED)->firstOrFail();
        $first = $this->latest($child);
        if ($first->type !== PawnTransaction::RENEWAL_IN || ! $child->isActive()) {
            throw ValidationException::withMessages(['ticket' => "The renewed loan {$child->receipt_no} has later transactions. Reverse those first."]);
        }
        $this->assertNothingSince($child, 0);

        $this->undo($ticket, $txn, $reason);
        $this->reverseTxn($child, $first, $reason, false);      // same journal, already reversed above
        $this->close($child, $reason);
    }

    private function cancelLoan(PawnTicket $ticket, PawnTransaction $txn, string $reason): void
    {
        if (! $ticket->isActive()) {
            throw ValidationException::withMessages(['ticket' => "Ticket {$ticket->receipt_no} is {$ticket->status}."]);
        }
        $this->assertNothingSince($ticket, 0);
        $this->reverseTxn($ticket, $txn, $reason);
        $this->close($ticket, $reason);
    }

    private function close(PawnTicket $ticket, string $reason): void
    {
        $ticket->update([
            'status' => PawnTicket::STATUS_CANCELLED,
            'principal_current' => 0,
            'cancelled_at' => now(),
            'cancelled_by' => auth()->id(),
            'cancel_reason' => $reason,
            'updated_by' => auth()->id(),
        ]);
        $ticket->items()->update(['status' => 'returned']);
        PawnTicketEvent::record($ticket, 'cancelled', $reason);
    }

    /** Reverse a transaction and restore the state stored on it. */
    private function undo(PawnTicket $ticket, PawnTransaction $txn, string $reason): void
    {
        $before = $txn->before_snapshot
            ?? throw ValidationException::withMessages(['ticket' => 'This transaction cannot be reversed.']);
        $this->assertNothingSince($ticket, $before['last_event_id']);

        $reversal = $this->reverseTxn($ticket, $txn, $reason);
        $ticket->update($before['ticket'] + ['updated_by' => auth()->id()]);
        foreach ($before['items'] as $itemId => $status) {
            $ticket->items()->whereKey($itemId)->update(['status' => $status]);
        }
        ForfeitPromise::where('pawn_ticket_id', $ticket->id)->whereIn('id', $before['pending_promises'])
            ->update(['status' => ForfeitPromise::PENDING, 'updated_by' => auth()->id(), 'updated_at' => now()]);
        PawnTicketEvent::record($ticket, 'reversed', mb_substr("{$txn->txn_no} reversed by {$reversal->txn_no}: {$reason}", 0, 500));
    }

    private function reverseTxn(PawnTicket $ticket, PawnTransaction $txn, string $reason, bool $reverseJournal = true): PawnTransaction
    {
        $journalId = $reverseJournal
            ? $this->ledger->reverse(JournalEntry::withoutBranchScope()->findOrFail($txn->journal_entry_id), $reason)->id
            : null;

        return $this->newTransaction($ticket, PawnTransaction::REVERSAL, [
            'principal_before' => $txn->principal_after,
            'principal_after' => $txn->principal_before,
            'cash_received' => $txn->cash_paid,
            'cash_paid' => $txn->cash_received,
            'reversal_of_id' => $txn->id,
            'journal_entry_id' => $journalId,
            'remarks' => mb_substr("Reversal of {$txn->txn_no}: {$reason}", 0, 500),
        ]);
    }

    /** Latest transaction that is neither a reversal nor already reversed. */
    private function latest(PawnTicket $ticket): PawnTransaction
    {
        $reversed = PawnTransaction::where('pawn_ticket_id', $ticket->id)->whereNotNull('reversal_of_id')->pluck('reversal_of_id');

        return PawnTransaction::where('pawn_ticket_id', $ticket->id)->where('type', '!=', PawnTransaction::REVERSAL)
            ->whereNotIn('id', $reversed)->orderByDesc('id')->first()
            ?? throw ValidationException::withMessages(['ticket' => 'There is nothing left to reverse on this loan.']);
    }

    /** Letters, promises and forfeit steps taken after the transaction depend on it. */
    private function assertNothingSince(PawnTicket $ticket, int $eventId): void
    {
        $event = PawnTicketEvent::where('pawn_ticket_id', $ticket->id)->where('id', '>', $eventId)
            ->where(fn ($q) => $q->where('event_type', 'like', 'letter\_%')->orWhere('event_type', 'like', 'promise\_%')
                ->orWhere('event_type', 'like', 'forfeit%')->orWhere('event_type', 'transferred_to_stock'))
            ->orderByDesc('id')->first();

        if ($event) {
            throw ValidationException::withMessages([
                'ticket' => 'Cannot reverse: a later step was taken on '.$event->event_at->toDateString().' ('.str_replace('_', ' ', $event->event_type).').',
            ]);
        }
    }
}
