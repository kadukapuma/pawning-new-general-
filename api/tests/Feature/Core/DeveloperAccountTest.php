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
});

it('hides developer accounts from user administration', function () {
    $dev = $this->developer;

    expect(collect(as_($this->admin)->getJson('/api/v1/admin/users')->json('data'))->pluck('id'))->not->toContain($dev->id)
        ->and(collect(as_($this->admin)->getJson('/api/v1/admin/roles')->json('data'))->pluck('name'))->not->toContain('developer')
        ->and(as_($this->admin)->getJson('/api/v1/lookups')->json('data.roles'))->not->toContain('developer');

    as_($this->admin)->putJson("/api/v1/admin/users/{$dev->id}/password", ['password' => 'Takeover-2026x'])->assertNotFound();
    as_($this->admin)->putJson("/api/v1/admin/users/{$dev->id}", ['name' => 'x', 'branch_id' => branch()->id, 'role' => 'cashier'])->assertNotFound();
    as_($this->admin)->putJson('/api/v1/admin/roles/developer', ['permissions' => []])->assertNotFound();
    as_($this->admin)->putJson('/api/v1/admin/roles/cashier', ['permissions' => ['made.up']])->assertStatus(422);
    as_($this->admin)->postJson('/api/v1/admin/users', [
        'username' => 'sneaky', 'name' => 'x', 'password' => 'Sneaky-2026x', 'branch_id' => branch()->id, 'role' => 'developer',
    ])->assertStatus(422)->assertJsonValidationErrors('role');
});

it('stops user managers from resetting a super admin password', function () {
    \Spatie\Permission\Models\Role::findByName('head_office')->givePermissionTo('users.manage');

    as_(userWithRole('head_office'))->putJson("/api/v1/admin/users/{$this->admin->id}/password", ['password' => 'Takeover-2026x'])
        ->assertStatus(422)->assertJsonValidationErrors('role');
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

it('gives the developer every page, also when the role was seeded with less', function () {
    \Spatie\Permission\Models\Role::findByName('developer')->syncPermissions(['pawn.create']);
    $this->seed(RolesAndPermissionsSeeder::class);
    $dev = $this->developer->fresh();

    foreach (['/api/v1/admin/users', '/api/v1/admin/roles', '/api/v1/customers'] as $url) {
        as_($dev)->getJson($url)->assertOk();
    }
    // Super admin accounts stay under super admins' control.
    as_($dev)->putJson("/api/v1/admin/users/{$this->admin->id}/password", ['password' => 'Takeover-2026x'])->assertStatus(422);
});
