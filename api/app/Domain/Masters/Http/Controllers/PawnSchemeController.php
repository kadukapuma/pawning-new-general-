<?php

namespace App\Domain\Masters\Http\Controllers;

use App\Domain\Masters\Http\Requests\SchemeTermsRequest;
use App\Domain\Masters\Models\PawnScheme;
use App\Domain\Masters\Services\SchemeVersionService;
use App\Http\Controllers\Controller;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;
use Illuminate\Support\Arr;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;

class PawnSchemeController extends Controller
{
    public function __construct(private SchemeVersionService $versions) {}

    public function index(): JsonResource
    {
        return JsonResource::collection(
            PawnScheme::with(['currentVersion', 'branches:id,code,name'])
                ->orderBy('code')->get()
        );
    }

    public function show(PawnScheme $scheme): JsonResource
    {
        return new JsonResource($scheme->load(['currentVersion', 'versions.creator:id,name']));
    }

    /** New scheme with its first version. */
    public function store(Request $request): JsonResource
    {
        $this->authorize('schemes.manage');
        $data = $request->validate([
            'code' => ['required', 'string', 'max:20', 'alpha_dash', 'unique:pawn_schemes,code'],
            'name' => ['required', 'string', 'max:60'],
            'metal' => ['required', Rule::in(['gold', 'silver'])],
            'branch_ids' => ['required', 'array', 'min:1'],
            'branch_ids.*' => ['integer', 'distinct', 'exists:branches,id'],
        ] + SchemeTermsRequest::termRules(), ['branch_ids.required' => 'Choose at least one branch.', 'branch_ids.min' => 'Choose at least one branch.']);

        $scheme = DB::transaction(function () use ($data) {
            $scheme = PawnScheme::create([
                'code' => strtoupper($data['code']),
                'name' => $data['name'],
                'metal' => $data['metal'],
                'is_active' => true,
            ]);
            $this->versions->createVersion($scheme, $data, $data['effective_from'] ?? null);
            $this->syncBranches($scheme, $data['branch_ids']);

            return $scheme;
        });

        return new JsonResource($scheme->load(['currentVersion', 'branches:id,code,name']));
    }

    /** Name, on/off and branches only. Code and metal are fixed once tickets may reference the scheme. */
    public function update(Request $request, PawnScheme $scheme): JsonResource
    {
        $this->authorize('schemes.manage');
        $data = $request->validate([
            'name' => ['sometimes', 'string', 'max:60'],
            'is_active' => ['sometimes', 'boolean'],
            'branch_ids' => ['sometimes', 'array', 'min:1'],
            'branch_ids.*' => ['integer', 'distinct', 'exists:branches,id'],
        ], ['branch_ids.min' => 'Choose at least one branch.']);

        DB::transaction(function () use ($scheme, $data) {
            $scheme->update(Arr::only($data, ['name', 'is_active']));
            if (isset($data['branch_ids'])) {
                $this->syncBranches($scheme, $data['branch_ids']);
            }
        });

        return new JsonResource($scheme->load(['currentVersion', 'branches:id,code,name']));
    }

    /** @param  list<int>  $ids */
    private function syncBranches(PawnScheme $scheme, array $ids): void
    {
        $old = $scheme->branches()->pluck('branches.id')->sort()->values()->all();
        $new = collect($ids)->map(fn ($id) => (int) $id)->sort()->values()->all();
        if ($old !== $new) {
            $scheme->branches()->sync($new);
            $scheme->writeAudit('branches_changed', ['branch_ids' => $old], ['branch_ids' => $new]);
        }
    }

    /** Change terms: closes the current version and adds a new one. */
    public function storeVersion(SchemeTermsRequest $request, PawnScheme $scheme): JsonResource
    {
        $version = $this->versions->createVersion($scheme, $request->validated(), $request->input('effective_from'));

        return new JsonResource($version);
    }
}
