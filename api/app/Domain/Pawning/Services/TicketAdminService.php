<?php

namespace App\Domain\Pawning\Services;

use App\Domain\Pawning\Models\PawnTicket;
use App\Domain\Pawning\Models\PawnTicketEvent;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/** Block / unblock. */
class TicketAdminService extends TicketActionSupport
{
    /** A manager may block a ticket at any time. */
    protected function needsOpenDay(): bool
    {
        return false;
    }

    public function setBlocked(int $ticketId, bool $blocked, ?string $reason): PawnTicket
    {
        return DB::transaction(function () use ($ticketId, $blocked, $reason) {
            $ticket = $this->lock($ticketId, true);
            if ($ticket->is_blocked === $blocked) {
                throw ValidationException::withMessages(['ticket' => $blocked ? 'Ticket is already blocked.' : 'Ticket is not blocked.']);
            }

            $ticket->update($blocked
                ? ['is_blocked' => true, 'blocked_at' => now(), 'blocked_by' => auth()->id(), 'block_reason' => $reason]
                : ['is_blocked' => false, 'blocked_at' => null, 'blocked_by' => null, 'block_reason' => null]);
            PawnTicketEvent::record($ticket, $blocked ? 'blocked' : 'unblocked', $reason);

            return $ticket->fresh();
        });
    }
}
