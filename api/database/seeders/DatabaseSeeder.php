<?php

namespace Database\Seeders;

use Illuminate\Database\Console\Seeds\WithoutModelEvents;
use Illuminate\Database\Seeder;

class DatabaseSeeder extends Seeder
{
    use WithoutModelEvents;

    /**
     * Reference data only — no customers, tickets or pawn schemes. Add the schemes
     * on the Pawn Schemes page before giving loans.
     */
    public function run(): void
    {
        $this->call([
            RolesAndPermissionsSeeder::class,
            CompanyAndBranchSeeder::class,
            AdminUserSeeder::class,
            DeveloperUserSeeder::class,        // only when SEED_DEVELOPER_PASSWORD is set
            MasterDataSeeder::class,
            ChartOfAccountsSeeder::class,
            DocumentSequenceSeeder::class,
            SmsSeeder::class,                  // everything switched off
            DemoUsersSeeder::class,            // local only
        ]);
    }
}
