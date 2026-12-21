<?php

namespace App\Domain\Pawning\Services;

use App\Domain\Core\Support\Money;
use App\Domain\Pawning\Models\PawnTicket;
use App\Domain\Pawning\Models\PawnTransaction;

/** Every receipt of one loan, from the first pawn to the latest renewal. */
class RenewalHistory
{
    /**
     * Oldest first; empty when the loan was never renewed. `renewal` is what the customer
     * paid to close that receipt (null on the latest one). Reversed renewals are left out:
     * the ticket's own transactions still show them.
     *
     * @return list<array<string, mixed>>
     */
    public function for(PawnTicket $ticket): array
    {
        // A cancelled renewal is not part of the loan; show the loan it came from.
        if ($ticket->status === PawnTicket::STATUS_CANCELLED) {
            $ticket = $ticket->renewedFrom;
        }
        if (! $ticket) {
            return [];
        }

        $chain = [$ticket];
        while ($older = $chain[0]->renewedFrom) {
            array_unshift($chain, $older);
        }
        while ($newer = end($chain)->renewedTo) {
            $chain[] = $newer;
        }
        if (count($chain) === 1) {
            return [];
        }

        $txns = PawnTransaction::with('creator:id,name')->whereIn('pawn_ticket_id', array_column($chain, 'id'))
            ->whereIn('type', [PawnTransaction::RENEWAL, PawnTransaction::REVERSAL])->get();
        $renewals = $txns->where('type', PawnTransaction::RENEWAL)
            ->whereNotIn('id', $txns->pluck('reversal_of_id')->filter())->keyBy('pawn_ticket_id');

        return array_map(function (PawnTicket $t) use ($renewals) {
            $x = $renewals->get($t->id);

            return [
                'id' => $t->id,
                'receipt_no' => $t->receipt_no,
                'status' => $t->status,
                'pawn_date' => $t->pawn_date->toDateString(),
                'maturity_date' => $t->maturity_date->toDateString(),
                'principal' => $t->principal_original,
                'monthly_interest_rate' => $t->monthly_interest_rate,
                'renewal' => $x ? [
                    'txn_no' => $x->txn_no,
                    'date' => $x->business_date->toDateString(),
                    'interest' => $x->interest_paid,
                    'charges' => Money::add($x->service_charge, $x->postage_charge, $x->stamp_duty),
                    'discount' => $x->discount,
                    'principal_paid' => $x->principal_paid,
                    'cash_received' => $x->cash_received,
                    'created_by' => $x->creator?->name,
                ] : null,
            ];
        }, $chain);
    }
}
