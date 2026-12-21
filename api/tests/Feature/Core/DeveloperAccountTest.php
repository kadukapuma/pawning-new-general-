<?php

use App\Models\User;
use Database\Seeders\DeveloperUserSeeder;
use Database\Seeders\RolesAndPermissionsSeeder;
use Illuminate\Support\Facades\DB;

function as_(User $user)
{
    return test()->actingAs($user)->withHeaders(spaHeaders());
}

beforeEach(function () {
    $this->admin = User::where('username', 'admin')->first();
    $this->developer = userWithRole('developer');
    $this->url = '/api/v1/developer/features/'.branch('001')->id.'/new_loan_process';
});

it('lets only a developer see and change features', function () {
    foreach ([$this->admin, userWithRole('head_office'), userWithRole('branch_manager'), userWithRole('cashier')] as $user) {
        as_($user)->getJson('/api/v1/developer/features')->assertForbidden();
        as_($user)->putJson($this->url, ['enabled' => true])->assertForbidden();
        expect(as_($user)->getJson('/api/v1/auth/me')->json('data.permissions'))->not->toContain('features.manage');
    }

    as_($this->developer)->getJson('/api/v1/developer/features')->assertOk()
        ->assertJsonPath('data.0.key', 'new_loan_process')
        ->assertJsonPath('data.0.branches.0.enabled', false);
    expect(as_($this->developer)->getJson('/api/v1/auth/me')->json('data.permissions'))
        ->toEqualCanonicalizing([...RolesAndPermissionsSeeder::PERMISSIONS, 'features.manage']);
});

it('stops New Ticket loans in one branch only', function () {
    newScheme();
    as_($this->developer)->putJson($this->url, ['enabled' => false])->assertOk()->assertJsonPath('data.enabled', false);

    as_(userWithRole('cashier', '001'))->getJson('/api/v1/auth/me')->assertJsonPath('data.loan_types', ['classic'])->assertJsonPath('data.has_new_loans', false);
    as_(userWithRole('cashier', '002'))->getJson('/api/v1/auth/me')->assertJsonPath('data.loan_types', ['classic', 'new']);
    expect(DB::table('audit_logs')->where('auditable_type', 'branch_feature')->where('user_id', $this->developer->id)->exists())->toBeTrue();

    as_($this->developer)->putJson($this->url, ['enabled' => true])->assertOk();
    as_(userWithRole('cashier', '001'))->getJson('/api/v1/auth/me')->assertJsonPath('data.loan_types', ['classic', 'new']);
    as_($this->developer)->putJson('/api/v1/developer/features/'.branch('001')->id.'/made_up', ['enabled' => false])->assertNotFound();
});

it('hides New Ticket schemes until a developer turns the feature on', function () {
    $scheme = newScheme();
    DB::table('branch_features')->delete();
    $url = "/api/v1/schemes/{$scheme->id}";
    $codes = fn () => collect(as_($this->admin)->getJson('/api/v1/schemes')->assertOk()->json('data'))->pluck('code');

    expect($codes())->not->toContain('N2')->not->toBeEmpty();
    as_($this->admin)->getJson('/api/v1/auth/me')->assertJsonPath('data.new_ticket_enabled', false)->assertJsonPath('data.loan_types', ['classic']);
    as_($this->admin)->getJson($url)->assertNotFound();
    as_($this->admin)->putJson($url, ['is_active' => false])->assertNotFound();
    as_($this->admin)->postJson('/api/v1/schemes', ['interest_method' => 'started_month'])->assertStatus(422)->assertJsonValidationErrors('interest_method');

    as_($this->developer)->putJson($this->url, ['enabled' => true])->assertOk();
    expect($codes())->toContain('N2');
    as_($this->admin)->getJson('/api/v1/auth/me')->assertJsonPath('data.new_ticket_enabled', true);
    as_($this->admin)->getJson($url)->assertOk();
});

it('hides developer accounts from user administration', function () {
    $dev = $this->developer;

    expect(collect(as_($this->admin)->getJson('/api/v1/admin/users')->json('data'))->pluck('id'))->not->toContain($dev->id)
        ->and(collect(as_($this->admin)->getJson('/api/v1/admin/roles')->json('data'))->pluck('name'))->not->toContain('developer')
        ->and(as_($this->admin)->getJson('/api/v1/lookups')->json('data.roles'))->not->toContain('developer');

    as_($this->admin)->putJson("/api/v1/admin/users/{$dev->id}/password", ['password' => 'Takeover-2026x'])->assertNotFound();
    as_($this->admin)->putJson("/api/v1/admin/users/{$dev->id}", ['name' => 'x', 'branch_id' => branch()->id, 'role' => 'cashier'])->assertNotFound();
    as_($this->admin)->putJson('/api/v1/admin/roles/developer', ['permissions' => []])->assertNotFound();
    as_($this->admin)->putJson('/api/v1/admin/roles/cashier', ['permissions' => ['features.manage']])->assertStatus(422);
    as_($this->admin)->postJson('/api/v1/admin/users', [
        'username' => 'sneaky', 'name' => 'x', 'password' => 'Sneaky-2026x', 'branch_id' => branch()->id, 'role' => 'developer',
    ])->assertStatus(422)->assertJsonValidationErrors('role');
});

it('stops user managers from resetting a super admin password', function () {
    \Spatie\Permission\Models\Role::findByName('head_office')->givePermissionTo('users.manage');

    as_(userWithRole('head_office'))->putJson("/api/v1/admin/users/{$this->admin->id}/password", ['password' => 'Takeover-2026x'])
        ->assertStatus(422)->assertJsonValidationErrors('role');
});

it('never gives developer permissions to super admin when the seeder is re-run', function () {
    $this->seed(RolesAndPermissionsSeeder::class);

    expect($this->admin->fresh()->can('features.manage'))->toBeFalse()
        ->and($this->developer->fresh()->can('features.manage'))->toBeTrue();
});

it('gives the developer role to an account left without one, whatever order the seeders ran in', function () {
    $_ENV['SEED_DEVELOPER_USERNAME'] = $_SERVER['SEED_DEVELOPER_USERNAME'] = 'devseed';
    $_ENV['SEED_DEVELOPER_PASSWORD'] = $_SERVER['SEED_DEVELOPER_PASSWORD'] = 'Seeded-2026x';

    try {
        DB::table('roles')->where('name', 'developer')->delete();
        $this->seed(DeveloperUserSeeder::class);
        $user = User::where('username', 'devseed')->firstOrFail();
        expect($user->getRoleNames()->all())->toBe(['developer']);

        $user->syncRoles([]);
        $this->seed(DeveloperUserSeeder::class);
        expect($user->fresh()->getRoleNames()->all())->toBe(['developer']);

        $user->syncRoles(['cashier']);
        $this->seed(DeveloperUserSeeder::class);
        expect($user->fresh()->getRoleNames()->all())->toBe(['cashier']);
    } finally {
        foreach (['SEED_DEVELOPER_USERNAME', 'SEED_DEVELOPER_PASSWORD'] as $key) {
            unset($_ENV[$key], $_SERVER[$key]);
        }
    }
});

it('gives the developer every other page too, also when the role was seeded with less', function () {
    \Spatie\Permission\Models\Role::findByName('developer')->syncPermissions(['features.manage']);
    $this->seed(RolesAndPermissionsSeeder::class);
    $dev = $this->developer->fresh();

    foreach (['/api/v1/admin/users', '/api/v1/admin/roles', '/api/v1/customers', '/api/v1/developer/features'] as $url) {
        as_($dev)->getJson($url)->assertOk();
    }
    // Super admin accounts stay under super admins' control.
    as_($dev)->putJson("/api/v1/admin/users/{$this->admin->id}/password", ['password' => 'Takeover-2026x'])->assertStatus(422);
});
