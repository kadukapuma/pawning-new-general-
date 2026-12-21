<?php

namespace App\Domain\Pawning\NewProcess;

use App\Domain\Core\Support\Money;
use App\Domain\Pawning\Models\LoanApproval;
use App\Domain\Pawning\Models\PawnTransaction;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/** Approve / reject / pay out loans above a limit. The approver can never be the requester. */
class LoanApprovalService
{
    public function __construct(private LoanService $loans, private LoanRenewalService $renewals) {}

    public function approve(LoanApproval $approval): LoanApproval
    {
        return DB::transaction(function () use ($approval) {
            $a = $this->lock($approval, LoanApproval::PENDING);
            if ($a->requested_by === auth()->id()) {
                throw ValidationException::withMessages(['approval' => 'You cannot approve a loan you requested.']);
            }
            $limit = auth()->user()?->loan_limit;
            if ($limit !== null && Money::compare($a->amount, $limit) > 0) {
                throw ValidationException::withMessages(['approval' => 'This loan is above your own limit of Rs. '.number_format((float) $limit, 2).'.']);
            }
            $a->update(['status' => LoanApproval::APPROVED, 'approved_by' => auth()->id(), 'approved_at' => now()]);

            return $a;
        });
    }

    public function reject(LoanApproval $approval, string $reason): LoanApproval
    {
        return DB::transaction(function () use ($approval, $reason) {
            $a = $this->lock($approval, LoanApproval::PENDING);
            $a->update(['status' => LoanApproval::REJECTED, 'approved_by' => auth()->id(), 'approved_at' => now(), 'rejection_reason' => $reason]);

            return $a;
        });
    }

    /** Pay out the approved loan / finish the approved renewal. Returns its transaction. */
    public function complete(LoanApproval $approval): PawnTransaction
    {
        return DB::transaction(function () use ($approval) {
            $a = $this->lock($approval, LoanApproval::APPROVED);
            if ($a->type === LoanApproval::LOAN) {
                $ticket = $this->loans->completeApproved($a);
                $txn = $ticket->transactions()->firstOrFail();
            } else {
                $txn = $this->renewals->completeApproved($a);
                $ticket = $a->ticket()->firstOrFail()->renewedTo()->firstOrFail();
            }
            $a->update(['status' => LoanApproval::COMPLETED, 'result_ticket_id' => $ticket->id]);

            return $txn;
        });
    }

    /** A rate drop after approval means the approver decided on a better value than today's. */
    public static function assertMaximumUnchanged(LoanApproval $approval, string $maxNow): void
    {
        if (Money::compare($maxNow, $approval->max_loan) < 0) {
            throw ValidationException::withMessages(['approval' => 'The gold rate or scheme changed since this was approved. Send a new request.']);
        }
    }

    private function lock(LoanApproval $approval, string $expected): LoanApproval
    {
        $a = LoanApproval::lockForUpdate()->findOrFail($approval->id);
        if ($a->isExpired()) {
            throw ValidationException::withMessages(['approval' => 'This request was only valid on '.$a->business_date->toDateString().'. Send a new request.']);
        }
        if ($a->status !== $expected) {
            throw ValidationException::withMessages(['approval' => "This request is {$a->status}."]);
        }

        return $a;
    }
}
