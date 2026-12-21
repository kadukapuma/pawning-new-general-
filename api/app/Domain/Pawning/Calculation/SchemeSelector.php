<?php

namespace App\Domain\Pawning\Calculation;

use App\Domain\Masters\Models\PawnSchemeVersion;
use Carbon\CarbonImmutable;
use Carbon\CarbonInterface;
use Illuminate\Validation\ValidationException;

/** Checks the scheme staff chose and finds the version in force on a date (latest effective, newest id). */
class SchemeSelector
{
    /**
     * The scheme staff chose, checked against the loan and branch.
     * $ownSchemeId: a renewal may stay on the loan's own scheme after it was turned off or
     * removed from the branch, so an open loan can always be renewed.
     */
    public function chosen(int $schemeId, string|int|float $amount, bool $silver, int $branchId, ?int $ownSchemeId = null): PawnSchemeVersion
    {
        $version = $this->versionOn($schemeId, today())?->load('scheme');
        $scheme = $version?->scheme;
        $own = $schemeId === $ownSchemeId;

        $error = match (true) {
            ! $scheme || (! $scheme->is_active && ! $own) => 'Choose an active scheme.',
            ! $own && ! $scheme->branches()->whereKey($branchId)->exists() => "Scheme {$scheme->code} is not used in this branch.",
            ($scheme->metal === 'silver') !== $silver => $silver ? 'Choose a silver scheme for silver articles.' : 'Choose a gold scheme for gold articles.',
            Dec::cmp($amount, $version->min_amount) < 0
                || ($version->max_amount !== null && Dec::cmp($amount, $version->max_amount) > 0) => "Scheme {$scheme->code} does not cover a loan of Rs. ".number_format((float) $amount, 2).'.',
            default => null,
        };
        if ($error) {
            throw ValidationException::withMessages(['scheme_id' => $error]);
        }

        return $version;
    }

    /** Version of a given scheme in force on a date (for service charge / postage). */
    public function versionOn(int $schemeId, CarbonInterface|string $date): ?PawnSchemeVersion
    {
        return PawnSchemeVersion::query()
            ->where('scheme_id', $schemeId)
            ->effectiveOn(CarbonImmutable::parse($date)->toDateString())
            ->first();
    }
}
