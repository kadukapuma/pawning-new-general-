<?php

namespace App\Domain\Core\Http\Resources;

use App\Domain\Core\Services\FeatureService;
use App\Domain\Core\Support\BranchContext;
use App\Domain\Core\Support\Feature;
use App\Domain\Pawning\Calculation\SchemeSelector;
use App\Domain\Pawning\Models\PawnTicket;
use Database\Seeders\RolesAndPermissionsSeeder;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;
use Spatie\Permission\Models\Permission;

/**
 * The signed-in user as the SPA needs it: identity, branches it may work in,
 * roles and the flat permission list used to show/hide UI.
 *
 * @mixin \App\Models\User
 */
class AuthUserResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        $permissions = $this->hasRole('super_admin')
            ? Permission::whereNotIn('name', RolesAndPermissionsSeeder::DEVELOPER_PERMISSIONS)->pluck('name')
            : $this->getAllPermissions()->pluck('name');

        $context = app(BranchContext::class);
        $branchId = $context->id() ?? $this->branch_id;
        $loanTypes = app(SchemeSelector::class)->loanTypes($branchId, app(FeatureService::class)->enabled(Feature::NewLoanProcess, $branchId));

        return [
            'id' => $this->id,
            'username' => $this->username,
            'name' => $this->name,
            'email' => $this->email,
            'phone' => $this->phone,
            'home_branch_id' => $this->branch_id,
            'current_branch_id' => $context->id() ?? $this->branch_id,
            // Loan types this branch can issue now.
            'loan_types' => $loanTypes,
            // New Ticket loans still need Open Day and approvals after their schemes are turned off.
            'has_new_loans' => in_array(PawnTicket::PROCESS_NEW, $loanTypes, true)
                || PawnTicket::withoutBranchScope()->where('branch_id', $branchId)->where('loan_process', PawnTicket::PROCESS_NEW)->exists(),
            // A developer turned New Ticket loans on in some branch: show their schemes and settings.
            'new_ticket_enabled' => app(FeatureService::class)->enabledAnywhere(Feature::NewLoanProcess),
            'branches' => BranchResource::collection($this->accessibleBranches()),
            'roles' => $this->getRoleNames()->values(),
            'permissions' => $permissions->sort()->values(),
            'last_login_at' => $this->last_login_at?->toIso8601String(),
        ];
    }
}
