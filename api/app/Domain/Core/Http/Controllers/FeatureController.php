<?php

namespace App\Domain\Core\Http\Controllers;

use App\Domain\Core\Models\Branch;
use App\Domain\Core\Models\BranchFeature;
use App\Domain\Core\Services\FeatureService;
use App\Domain\Core\Support\Feature;
use App\Http\Controllers\Controller;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/** Feature Control. Developers only: super_admin does not pass features.manage (AppServiceProvider). */
class FeatureController extends Controller
{
    public function __construct(private FeatureService $features) {}

    public function index(): JsonResponse
    {
        $this->authorize('features.manage');
        $rows = BranchFeature::with('updater:id,name')->get()->keyBy(fn ($r) => "{$r->feature}|{$r->branch_id}");
        $branches = Branch::active()->orderBy('code')->get(['id', 'code', 'name']);

        return response()->json(['data' => array_map(fn (Feature $f) => [
            'key' => $f->value,
            'label' => $f->label(),
            'description' => $f->description(),
            'branches' => $branches->map(function (Branch $b) use ($f, $rows) {
                $row = $rows["{$f->value}|{$b->id}"] ?? null;

                return [
                    'id' => $b->id, 'code' => $b->code, 'name' => $b->name,
                    'enabled' => (bool) $row?->enabled,
                    'changed_by' => $row?->updater?->name,
                    'changed_at' => $row?->updated_at?->toIso8601String(),
                ];
            }),
        ], Feature::cases())]);
    }

    public function update(Request $request, Branch $branch, Feature $feature): JsonResponse
    {
        $this->authorize('features.manage');
        $enabled = $request->validate(['enabled' => ['required', 'boolean']])['enabled'];
        $row = $this->features->set($feature, $branch, (bool) $enabled);

        return response()->json(['data' => ['feature' => $row->feature, 'branch_id' => $row->branch_id, 'enabled' => $row->enabled]]);
    }
}
