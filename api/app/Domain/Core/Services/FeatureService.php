<?php

namespace App\Domain\Core\Services;

use App\Domain\Core\Models\Branch;
use App\Domain\Core\Models\BranchFeature;
use App\Domain\Core\Support\Feature;

/** Optional features per branch. A feature is off until a developer turns it on. */
class FeatureService
{
    public function enabled(Feature $feature, int $branchId): bool
    {
        return BranchFeature::where('branch_id', $branchId)->where('feature', $feature->value)->where('enabled', true)->exists();
    }

    /** On in at least one active branch: company-wide screens (Pawn Schemes) show the feature. */
    public function enabledAnywhere(Feature $feature): bool
    {
        return BranchFeature::where('feature', $feature->value)->where('enabled', true)
            ->whereIn('branch_id', Branch::active()->select('id'))->exists();
    }

    public function set(Feature $feature, Branch $branch, bool $enabled): BranchFeature
    {
        return BranchFeature::updateOrCreate(
            ['branch_id' => $branch->id, 'feature' => $feature->value],
            ['enabled' => $enabled, 'updated_by' => auth()->id()],
        );
    }
}
