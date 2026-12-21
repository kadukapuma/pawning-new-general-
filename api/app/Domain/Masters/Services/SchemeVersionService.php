<?php

namespace App\Domain\Masters\Services;

use App\Domain\Core\Support\Money;
use App\Domain\Masters\Models\PawnScheme;
use App\Domain\Masters\Models\PawnSchemeVersion;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/**
 * Scheme terms are versioned: an edit closes the open version and inserts a
 * new one. Issued tickets keep pointing at the version they were issued under.
 */
class SchemeVersionService
{
    /**
     * @param  array<string, mixed>  $terms  keys from PawnSchemeVersion::TERMS
     */
    public function createVersion(PawnScheme $scheme, array $terms, ?string $effectiveFrom = null): PawnSchemeVersion
    {
        $from = CarbonImmutable::parse($effectiveFrom ?? today())->startOfDay();

        if ($from->greaterThan(today())) {
            throw ValidationException::withMessages([
                'effective_from' => 'Future-dated scheme changes are not allowed. Make the change on the day it applies.',
            ]);
        }

        return DB::transaction(function () use ($scheme, $terms, $from) {
            $current = PawnSchemeVersion::query()
                ->where('scheme_id', $scheme->id)
                ->whereNull('effective_to')
                ->lockForUpdate()
                ->orderByDesc('effective_from')->orderByDesc('id')
                ->first();

            if ($current && $from->lessThan($current->effective_from)) {
                throw ValidationException::withMessages([
                    'effective_from' => 'Effective date cannot be before the current version ('.$current->effective_from->toDateString().').',
                ]);
            }

            $terms = array_intersect_key($terms, array_flip(PawnSchemeVersion::TERMS));
            $terms['amount_rates'] = $this->amountRates($terms);
            // The scheme's own early rates cover the first loan type and any type without its own list.
            $shared = array_filter($terms['amount_rates'], fn ($row) => ! isset($row['early_rates']));
            $lowest = min([$terms['rate3'], ...array_column($shared, 'rate')]);
            if ($terms['amount_rates'] && round((float) $terms['rate3'], 4) <= 0) {
                throw ValidationException::withMessages(['rate3' => 'Enter a positive monthly rate with up to four decimal places.']);
            }
            if (isset($terms['early_rates'])) {
                $terms['early_rates'] = $this->monthlyRates($terms['early_rates'], $lowest, 'early_rates');
                $terms['early_days'] = 0;
            }
            $terms['early_days'] = (int) ($terms['early_days'] ?? 0);
            $terms['early_months'] = $terms['early_days'] ? (int) ($terms['early_months'] ?? 0) : 0;
            $terms['early_rate'] = $terms['early_days'] ? ($terms['early_rate'] ?? 0) : 0;
            $this->assertTermsAreSane($terms, $lowest);

            if ($current) {
                // Same-day edits: the newer row wins (resolution orders by id desc).
                $closeOn = $from->subDay()->lessThan($current->effective_from) ? $current->effective_from : $from->subDay();
                $current->forceFill(['effective_to' => $closeOn->toDateString()])->save();
            }

            return PawnSchemeVersion::create($terms + [
                'scheme_id' => $scheme->id,
                'effective_from' => $from->toDateString(),
                'effective_to' => null,
                'created_by' => auth()->id(),
            ]);
        });
    }

    /** Version that applies to a date (latest effective, newest id first). */
    public function versionOn(PawnScheme $scheme, string $date): ?PawnSchemeVersion
    {
        return PawnSchemeVersion::query()->where('scheme_id', $scheme->id)->effectiveOn($date)->first();
    }

    /** Only lower bounds are entered, so adjacent ranges can never overlap or leave a gap. */
    private function amountRates(array $terms): array
    {
        $previous = Money::of($terms['min_amount'] ?? 0);
        $maximum = $terms['max_amount'] ?? null;
        $rates = [];
        foreach ($terms['amount_rates'] ?? [] as $index => $row) {
            $from = Money::of($row['from']);
            if (Money::compare($from, $previous) <= 0) {
                throw ValidationException::withMessages(["amount_rates.$index.from" => 'Start this range above Rs. '.$previous.'.']);
            }
            if ($maximum !== null && Money::compare($from, $maximum) > 0) {
                throw ValidationException::withMessages(["amount_rates.$index.from" => 'The start amount exceeds the largest loan.']);
            }
            $rate = bcadd((string) $row['rate'], '0', 4);
            $rates[] = ['from' => $from, 'rate' => $rate] + (isset($row['early_rates'])
                ? ['early_rates' => $this->monthlyRates($row['early_rates'], $rate, "amount_rates.$index.early_rates")]
                : []);
            $previous = $from;
        }

        return $rates;
    }

    /** @param  string  $field  where the rows sit in the request, for error messages */
    private function monthlyRates(array $rows, string $monthlyRate, string $field): array
    {
        $rates = [];
        $errors = [];
        foreach ($rows as $index => $row) {
            $month = (int) $row['month'];
            $rate = number_format((float) $row['rate'], 4, '.', '');
            if ($rate <= 0 || $rate >= round((float) $monthlyRate, 4)) {
                $errors["$field.$index.rate"] = "Month {$month} needs a rate above zero and below the monthly rate.";
            }
            if (isset($rates[$month])) {
                $errors["$field.$index.month"] = "Month {$month} is entered twice.";
            }
            $rates[$month] = ['month' => $month, 'days' => (int) $row['days'], 'rate' => $rate];
        }
        if ($errors) {
            throw ValidationException::withMessages($errors);
        }
        ksort($rates);

        return array_values($rates);
    }

    private function assertTermsAreSane(array $t, string $lowest): void
    {
        if ($t['early_days'] > 0) {
            $errors = [];
            // Compare at the precision stored on the version.
            $early = round((float) $t['early_rate'], 4);
            if ($early <= 0 || $early >= round((float) $lowest, 4)) {
                $errors['early_rate'] = 'Enter an early rate above zero and below the monthly rate.';
            }
            if ($t['early_months'] < 1) {
                $errors['early_months'] = 'Choose at least one month with the early rate.';
            }
            if ($errors) {
                throw ValidationException::withMessages($errors);
            }
        }

        if (isset($t['max_amount']) && $t['max_amount'] !== null && (float) $t['max_amount'] < (float) ($t['min_amount'] ?? 0)) {
            throw ValidationException::withMessages(['max_amount' => 'Maximum amount must be greater than the minimum amount.']);
        }
    }
}
