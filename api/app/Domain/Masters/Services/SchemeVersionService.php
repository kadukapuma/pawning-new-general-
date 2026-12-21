<?php

namespace App\Domain\Masters\Services;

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
            $this->assertTermsAreSane($terms);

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

    private function assertTermsAreSane(array $t): void
    {
        if (isset($t['max_amount']) && $t['max_amount'] !== null && (float) $t['max_amount'] < (float) ($t['min_amount'] ?? 0)) {
            throw ValidationException::withMessages(['max_amount' => 'Maximum amount must be greater than the minimum amount.']);
        }
    }
}
