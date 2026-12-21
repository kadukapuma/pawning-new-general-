<?php

namespace Database\Seeders;

use App\Models\User;
use Illuminate\Database\Seeder;
use Illuminate\Support\Facades\DB;
use RuntimeException;
use Spatie\Permission\Models\Role;

/**
 * Creates the developer account (Feature Control). Skipped when
 * SEED_DEVELOPER_PASSWORD is empty. An existing account keeps its password and
 * roles; it only gets the developer role when it has no role at all.
 */
class DeveloperUserSeeder extends Seeder
{
    public function run(): void
    {
        $username = strtolower((string) (env('SEED_DEVELOPER_USERNAME') ?: 'developer'));
        $password = (string) env('SEED_DEVELOPER_PASSWORD', '');

        if ($password === '') {
            $this->command?->warn('Skipping developer user (set SEED_DEVELOPER_PASSWORD to create it).');

            return;
        }
        if (strlen($password) < 12) {
            throw new RuntimeException('SEED_DEVELOPER_PASSWORD must be at least 12 characters.');
        }

        // The role must exist before the user, or the account would be left without access.
        if (! Role::where('name', 'developer')->where('guard_name', 'web')->exists()) {
            $this->call(RolesAndPermissionsSeeder::class);
        }

        $existing = User::withTrashed()->where('username', $username)->first();
        if ($existing) {
            if (! $existing->trashed() && $existing->roles()->doesntExist()) {
                $existing->assignRole('developer');
                $this->command?->info("User [{$username}] had no role; developer role added.");
            } else {
                $this->command?->warn("User [{$username}] already exists; not changed.");
            }

            return;
        }

        User::create([
            'branch_id' => DB::table('branches')->orderBy('code')->value('id'),
            'username' => $username,
            'name' => 'Developer',
            'password' => $password,
            'is_active' => true,
        ])->assignRole('developer');
    }
}
