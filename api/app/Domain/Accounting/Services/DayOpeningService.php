<?php

namespace App\Domain\Accounting\Services;

use App\Domain\Accounting\Models\DayClosing;
use App\Domain\Accounting\Models\DayOpening;
use App\Domain\Core\Support\BranchContext;
use Illuminate\Validation\ValidationException;

class DayOpeningService
{
    public function __construct(private BranchContext $branch) {}

    public function today(): ?DayOpening
    {
        return DayOpening::with('opener:id,name')->where('branch_id', $this->branch->requireId())
            ->whereDate('business_date', today())->first();
    }

    public function open(): DayOpening
    {
        $branchId = $this->branch->requireId();
        $closed = DayClosing::where('branch_id', $branchId)->whereDate('business_date', today())
            ->where('status', 'closed')->exists();
        if ($closed) {
            throw ValidationException::withMessages(['day' => 'Today is already closed for this branch.']);
        }

        return $this->today() ?? DayOpening::create([
            'branch_id' => $branchId, 'business_date' => today(), 'opened_by' => auth()->id(), 'opened_at' => now(),
        ])->load('opener:id,name');
    }

    /** New Ticket loans need an open day; Same Ticket loans never call this. */
    public function assertOpen(int $branchId): void
    {
        if (! DayOpening::withoutBranchScope()->where('branch_id', $branchId)->whereDate('business_date', today())->exists()) {
            throw ValidationException::withMessages(['day' => 'The day is not open yet. Ask a manager to open the day and confirm the gold rates.']);
        }
    }
}
