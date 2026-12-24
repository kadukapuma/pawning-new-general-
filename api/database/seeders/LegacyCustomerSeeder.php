<?php

namespace Database\Seeders;

use App\Domain\Core\Services\SequenceService;
use App\Domain\Customers\Models\Customer;
use App\Domain\Customers\Services\SriLankanNic;
use Illuminate\Database\Seeder;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use RuntimeException;

/**
 * Brings customers over from the old system (data/legacy_customers.json, taken
 * from the old `customers` table). Not part of DatabaseSeeder: run it on purpose.
 *
 *   LEGACY_CUSTOMER_BRANCH=001 php artisan db:seed --class=LegacyCustomerSeeder --force
 *
 * Without LEGACY_CUSTOMER_BRANCH it asks which branch to register them at.
 * Safe to run again: customers whose NIC is already in the system are skipped.
 *
 * - One customer per NIC: when the old system has several rows with the same
 *   NIC, the most recently updated one is kept.
 * - An NIC that is not a valid Sri Lankan NIC is stored as OLD-<old id>, with a
 *   note, so staff can find and correct it.
 */
class LegacyCustomerSeeder extends Seeder
{
    public string $dataPath = __DIR__.'/data/legacy_customers.json';

    /** Branch code to register customers at; null = LEGACY_CUSTOMER_BRANCH or ask. */
    public ?string $branchCode = null;

    private const TITLES = ['mr' => 'Mr', 'mrs' => 'Mrs', 'miss' => 'Miss', 'ms' => 'Ms', 'rev' => 'Rev', 'dr' => 'Dr'];

    public function run(SequenceService $sequences): void
    {
        $branch = $this->branch();
        $rows = json_decode(file_get_contents($this->dataPath), true, flags: JSON_THROW_ON_ERROR);

        $customers = [];
        $duplicates = 0;
        foreach ($rows as $row) {
            $customer = $this->map($row);
            $nic = $customer['nic'];
            if (isset($customers[$nic])) {
                $duplicates++;
                // Keep the newest row (latest update, then highest old id).
                $kept = $customers[$nic];
                if ([$customer['_updated'], $customer['_old_id']] <= [$kept['_updated'], $kept['_old_id']]) {
                    continue;
                }
            }
            $customers[$nic] = $customer;
        }

        $existing = DB::table('customers')->whereIn('nic', array_keys($customers))->pluck('nic')->flip();
        $inserted = 0;
        $placeholders = [];

        DB::transaction(function () use ($customers, $existing, $branch, $sequences, &$inserted, &$placeholders) {
            foreach ($customers as $nic => $c) {
                if (isset($existing[$nic])) {
                    continue;
                }
                $oldId = $c['_old_id'];
                unset($c['_updated'], $c['_old_id']);

                DB::table('customers')->insert($c + [
                    'branch_id' => $branch->id,
                    'code' => $sequences->next('customer', $branch->id),
                    'status' => Customer::STATUS_ACTIVE,
                ]);
                $inserted++;

                if (str_starts_with($nic, 'OLD-')) {
                    $placeholders[] = [$nic, trim($c['first_name'].' '.$c['last_name']), $c['phone1']];
                }
            }
        });

        $this->command?->info(sprintf(
            'Branch %s (%s): %d old rows, %d duplicate NIC rows merged, %d already in the system, %d customers added.',
            $branch->code, $branch->name, count($rows), $duplicates, count($customers) - $inserted, $inserted,
        ));
        if ($placeholders !== []) {
            $this->command?->warn(count($placeholders).' customers had no valid NIC and were given a placeholder. Correct them on the Customers page:');
            $this->command?->table(['NIC', 'Name', 'Phone'], $placeholders);
        }
    }

    private function branch(): object
    {
        $code = $this->branchCode ?? (env('LEGACY_CUSTOMER_BRANCH') ?: null);
        if ($code === null) {
            $branches = DB::table('branches')->orderBy('code')->pluck('name', 'code');
            if ($this->command === null || $branches->isEmpty()) {
                throw new RuntimeException('Set LEGACY_CUSTOMER_BRANCH to the branch code the customers belong to.');
            }
            $label = $this->command->choice(
                'Register the old customers at which branch?',
                $branches->map(fn ($name, $code) => "{$code} - {$name}")->values()->all(),
            );
            $code = Str::before($label, ' - ');
        }

        return DB::table('branches')->where('code', $code)->first(['id', 'code', 'name'])
            ?? throw new RuntimeException("No branch with code [{$code}].");
    }

    /** One old row → a row for the new customers table (plus _old_id and _updated for merging). */
    private function map(array $r): array
    {
        $notes = ["Imported from old system (old code {$r['Code']}, id {$r['id']})."];

        $nic = strtoupper(str_replace(' ', '', trim((string) $r['NIC'])));
        $fromNic = SriLankanNic::decode($nic);
        if ($fromNic === null) {
            $notes[] = 'Old system NIC "'.trim((string) $r['NIC']).'" is not valid. Please check and correct it.';
            $nic = 'OLD-'.$r['id'];
        }

        $phone1 = $this->phone($r['Contact_1']);
        if ($phone1 === null || preg_match('/\A0+\z/', $phone1)) {
            $notes[] = 'No phone number in old system.';
        }

        $gender = Str::lower((string) $r['Gender']);
        $first = $this->text($r['First_name'], 80) ?? $this->text($r['Last_name'], 80) ?? 'Unknown';
        $email = $this->text($r['Email'], 150);

        return [
            'title' => self::TITLES[Str::lower(rtrim(trim((string) $r['Title']), '.'))] ?? null,
            'first_name' => $first,
            'middle_name' => $this->text($r['Middle_name'], 80),
            'last_name' => $this->text($r['Last_name'], 80),
            'gender' => $fromNic['gender'] ?? (in_array($gender, ['male', 'female'], true) ? $gender : null),
            'nic' => $nic,
            'date_of_birth' => $fromNic['date_of_birth'] ?? null,
            'address_line1' => $this->text($r['Address_1'], 150) ?? '-',
            'address_line2' => $this->text($r['Address_2'], 150),
            'city' => $this->text($r['City_1'], 60) ?? $this->text($r['City_2'], 60),
            'phone1' => $phone1 ?? '0000000000',
            'phone2' => $this->phone($r['Contact_2']),
            'email' => $email !== null && filter_var($email, FILTER_VALIDATE_EMAIL) ? $email : null,
            'notes' => implode("\n", $notes),
            'created_at' => $r['created_at'] ?? now(),
            'updated_at' => $r['updated_at'] ?? now(),
            '_old_id' => (int) $r['id'],
            '_updated' => (string) ($r['updated_at'] ?? ''),
        ];
    }

    private function text(mixed $value, int $max): ?string
    {
        $value = preg_replace('/\s+/', ' ', trim((string) $value));

        return $value === '' ? null : Str::limit($value, $max, '');
    }

    private function phone(mixed $value): ?string
    {
        $number = preg_replace('/[\s()-]+/', '', (string) $value);
        if (preg_match('/\A\+94[1-9][0-9]{8}\z/', $number)) {
            $number = '0'.substr($number, 3);
        }

        return $number === '' ? null : substr($number, 0, 20);
    }
}
