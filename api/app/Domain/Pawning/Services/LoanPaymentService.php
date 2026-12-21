<?php

namespace App\Domain\Pawning\Services;

use App\Domain\Core\Support\Money;
use App\Domain\Forfeit\Models\ForfeitPromise;
use App\Domain\Pawning\Models\PawnTicket;
use App\Domain\Pawning\Models\PawnTicketEvent;
use App\Domain\Pawning\Models\PawnTransaction;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/**
 * Take payment: all interest and letter postage due, then any part of the
 * loan. The receipt number, due date and scheme stay the same. Allowed on
 * blocked tickets.
 */
class LoanPaymentService extends TicketActionSupport
{
    public function quote(PawnTicket $ticket, string $amount, string $discount = '0'): array
    {
        $this->assertOpen($ticket, true);
        $ticket->loadMissing('schemeVersion');
        if ($ticket->schemeVersion->hasEarlyRate((string) $ticket->principal_original)) {
            throw ValidationException::withMessages(['amount' => 'Use Renew to pay interest or part of the loan on an early-rate ticket.']);
        }
        $s = $this->calculator->statement($ticket);
        $charges = Money::add($s->interest, $s->letterCharge);
        $due = Money::max(Money::sub($charges, $discount), 0);
        $toLoan = Money::max(Money::sub($amount, $due), 0);

        return [
            'statement' => $s->toArray(),
            'due' => $due,
            'principal_paid' => $toLoan,
            'new_principal' => Money::max(Money::sub($s->principal, $toLoan), 0),
            'min_capital' => (string) $ticket->schemeVersion->min_capital_after_part_payment,
            '_statement' => $s,
            '_charges' => $charges,
        ];
    }

    public function pay(int $ticketId, string $amount, string $discount, ?string $remarks = null): PawnTransaction
    {
        return DB::transaction(function () use ($ticketId, $amount, $discount, $remarks) {
            $ticket = $this->lock($ticketId, true);
            $amount = Money::of($amount);
            $discount = Money::of($discount);
            $this->assertDiscountAllowed($discount);
            $q = $this->quote($ticket, $amount, $discount);
            $s = $q['_statement'];

            if (Money::compare($discount, $q['_charges']) > 0) {
                throw ValidationException::withMessages(['discount' => 'Discount cannot be more than the interest and postage due.']);
            }
            if (! Money::isPositive($amount)) {
                throw ValidationException::withMessages(['amount' => 'Enter the amount paid.']);
            }
            if (Money::compare($amount, $q['due']) < 0) {
                throw ValidationException::withMessages(['amount' => 'The payment must cover the interest and postage due (Rs. '.number_format((float) $q['due'], 2).').']);
            }
            if (! Money::isPositive($q['new_principal'])) {
                throw ValidationException::withMessages(['amount' => 'This pays the whole loan. Use Redeem instead.']);
            }
            if (Money::isPositive($q['principal_paid']) && Money::compare($q['new_principal'], $q['min_capital']) < 0) {
                throw ValidationException::withMessages(['amount' => 'At least Rs. '.number_format((float) $q['min_capital'], 2).' of the loan must remain.']);
            }

            $txn = $this->newTransaction($ticket, PawnTransaction::PART_PAYMENT, [
                'interest_days' => $s->days,
                'principal_before' => $s->principal,
                'interest_due' => $s->interest,
                'interest_paid' => $s->interest,
                'postage_charge' => $s->letterCharge,
                'discount' => $discount,
                'principal_paid' => $q['principal_paid'],
                'principal_after' => $q['new_principal'],
                'cash_received' => $amount,
                'remarks' => $remarks,
            ]);
            $this->post($txn, $ticket, [
                $this->dr($ticket, 'cash', $amount, 'Payment received'),
                $this->dr($ticket, 'discount_allowed', $discount, 'Discount on payment'),
                $this->cr($ticket, 'interest_income', $s->interest, "Interest {$s->monthsDue} month(s)"),
                $this->cr($ticket, 'postage_income', $s->letterCharge, 'Letter postage'),
                $this->cr($ticket, 'pawn_loans_receivable', $q['principal_paid'], 'Capital repaid'),
            ], "Payment {$txn->txn_no} on {$ticket->receipt_no}");

            $ticket->update([
                'principal_current' => $q['new_principal'],
                'interest_months_paid' => max($ticket->interest_months_paid, $s->monthsElapsed),
                'letter_charges_paid' => Money::add($ticket->letter_charges_paid, $s->letterCharge),
                // Still overdue until renewed, but the customer paid: take it off the forfeit queue.
                'arrears_stage' => $ticket->forfeit_queued_at ? 'reminder' : $ticket->arrears_stage,
                'forfeit_queued_at' => null,
                'updated_by' => auth()->id(),
            ]);
            ForfeitPromise::markKept($ticket);
            PawnTicketEvent::record($ticket, 'payment', "Payment {$txn->txn_no}, interest paid to {$s->interestCoversTo}", $amount,
                ['new_principal' => $q['new_principal']]);

            return $txn;
        });
    }
}
