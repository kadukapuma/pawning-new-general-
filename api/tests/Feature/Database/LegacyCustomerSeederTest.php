<?php

use Database\Seeders\LegacyCustomerSeeder;
use Illuminate\Support\Facades\DB;

function oldCustomer(array $overrides): array
{
    return $overrides + [
        'Code' => 1, 'Title' => 'Mrs.', 'Gender' => 'Male', 'First_name' => ' S.H.A  Kumari ', 'Middle_name' => null,
        'Last_name' => 'Manel', 'Address_1' => '167 Wewalgana  Ganemulla', 'City_1' => null, 'Address_2' => null,
        'City_2' => null, 'Contact_1' => '0719322302', 'Contact_2' => null, 'Email' => null,
        'NIC' => '197279503388', 'BC' => '0001', 'created_at' => '2026-05-20 08:39:25', 'updated_at' => '2026-05-20 08:39:25',
    ];
}

function runLegacySeeder(array $rows): void
{
    $path = tempnam(sys_get_temp_dir(), 'legacy').'.json';
    file_put_contents($path, json_encode($rows));

    $seeder = app(LegacyCustomerSeeder::class);
    $seeder->dataPath = $path;
    app()->call([$seeder, 'run']);
}

it('imports old customers, merging duplicate NICs into the newest row', function () {
    runLegacySeeder([
        oldCustomer(['id' => 1, 'Code' => 2]),
        oldCustomer(['id' => 2, 'Code' => 18, 'Address_1' => '167/A/2 Wewallagara', 'updated_at' => '2026-06-01 10:00:00']),
        oldCustomer(['id' => 3, 'Code' => 30, 'NIC' => '637860593v', 'First_name' => 'D.L', 'Last_name' => 'Kanthi']),
    ]);

    expect(DB::table('customers')->count())->toBe(2);

    $c = DB::table('customers')->where('nic', '197279503388')->first();
    expect($c->address_line1)->toBe('167/A/2 Wewallagara')
        ->and($c->first_name)->toBe('S.H.A Kumari')
        ->and($c->title)->toBe('Mrs')
        ->and($c->gender)->toBe('female')          // from the NIC, not the old "Male"
        ->and($c->date_of_birth)->toBe('1972-10-21')
        ->and($c->branch_id)->toBe(branch('003')->id)
        ->and($c->code)->toStartWith('C003')
        ->and($c->notes)->toContain('old code 18');

    expect(DB::table('customers')->where('nic', '637860593V')->exists())->toBeTrue();
});

it('gives customers with an invalid NIC a placeholder and a note', function () {
    runLegacySeeder([
        oldCustomer(['id' => 36169, 'NIC' => '1999', 'Contact_1' => '0000000000']),
        oldCustomer(['id' => 36203, 'NIC' => '000000000']),
    ]);

    $c = DB::table('customers')->where('nic', 'OLD-36169')->first();
    expect($c)->not->toBeNull()
        ->and($c->gender)->toBe('male')
        ->and($c->notes)->toContain('"1999" is not valid')
        ->and($c->notes)->toContain('No phone number');
    expect(DB::table('customers')->where('nic', 'OLD-36203')->exists())->toBeTrue();
});

it('adds nothing when run a second time', function () {
    $rows = [oldCustomer(['id' => 1]), oldCustomer(['id' => 2, 'NIC' => '1999'])];
    runLegacySeeder($rows);
    runLegacySeeder($rows);

    expect(DB::table('customers')->count())->toBe(2);
});

it('ships a data file the seeder can read', function () {
    $rows = json_decode(file_get_contents(database_path('seeders/data/legacy_customers.json')), true);
    expect($rows)->toHaveCount(450)
        ->and($rows[0])->toHaveKeys(['id', 'Code', 'First_name', 'NIC', 'Contact_1', 'Address_1']);
});

it('creates the old branch as new branch 003 once, with its document counters', function () {
    expect(DB::table('branches')->where('code', '003')->exists())->toBeFalse();

    // The old system's one row without a branch code belongs to its only branch.
    runLegacySeeder([oldCustomer(['id' => 1]), oldCustomer(['id' => 2, 'NIC' => '637860593v', 'BC' => null])]);
    runLegacySeeder([oldCustomer(['id' => 3, 'NIC' => '196032301244'])]);

    $branch = branch('003');
    expect($branch->name)->toBe('Pushpa Jewellers')
        ->and(DB::table('branches')->where('code', '003')->count())->toBe(1)
        ->and(DB::table('customers')->where('branch_id', '!=', $branch->id)->count())->toBe(0)
        ->and(DB::table('document_sequences')->where('branch_id', $branch->id)->count())
        ->toBe(count(Database\Seeders\DocumentSequenceSeeder::TYPES))
        ->and(DB::table('document_sequences')->where(['branch_id' => $branch->id, 'doc_type' => 'customer'])->value('next_number'))
        ->toBe(4);
});

it('refuses an old branch code it has no mapping for', function () {
    runLegacySeeder([oldCustomer(['id' => 1, 'BC' => '0099'])]);
})->throws(RuntimeException::class, 'Old branch code [0099]');

it('ships every old customer with a branch the seeder knows', function () {
    $rows = json_decode(file_get_contents(database_path('seeders/data/legacy_customers.json')), true);
    $codes = collect($rows)->map(fn ($r) => $r['BC'] ?? '0001')->unique()->values()->all();

    expect(array_diff($codes, array_keys(LegacyCustomerSeeder::BRANCHES)))->toBe([]);
});
