<?php

namespace App\Domain\Pawning\Calculation;

use App\Domain\Masters\Models\PawnScheme;
use App\Domain\Masters\Models\PawnSchemeVersion;
use App\Domain\Pawning\Models\PawnTicket;
use Carbon\CarbonImmutable;
use Carbon\CarbonInterface;
use Illuminate\Validation\ValidationException;

/**
 * Picks the scheme version for a loan (old ReceiptTypeResolver):
 * - any Silver article → the Silver scheme;
 * - otherwise the active gold scheme whose amount band contains the loan.
 * Version = the one in force on the date (latest effective, newest id).
 */
class SchemeSelector
{
    public function forLoan(string|int|float $amount, bool $silver, CarbonInterface|string|null $date = null): PawnSchemeVersion
    {
        $date = CarbonImmutable::parse($date ?? today())->toDateString();

        $query = PawnSchemeVersion::query()
            ->with('scheme')
            ->join('pawn_schemes as s', 's.id', '=', 'pawn_scheme_versions.scheme_id')
            ->where('s.is_active', true)
            ->select('pawn_scheme_versions.*')
            ->effectiveOn($date);

        if ($silver) {
            $query->where('s.interest_method', PawnScheme::METHOD_SILVER);
        } else {
            $query->whereNotIn('s.interest_method', [PawnScheme::METHOD_SILVER, PawnScheme::METHOD_STARTED_MONTH])
                ->where('pawn_scheme_versions.min_amount', '<=', $amount)
                ->where(fn ($q) => $q->whereNull('pawn_scheme_versions.max_amount')
                    ->orWhere('pawn_scheme_versions.max_amount', '>=', $amount));
        }

        return $query->first() ?? throw ValidationException::withMessages([
            'amount' => $silver
                ? 'No active Silver scheme is configured.'
                : 'No active gold scheme covers a loan of Rs. '.number_format((float) $amount, 2).'.',
        ]);
    }

    /**
     * Loan types a branch can issue now, from its active schemes.
     *
     * @return list<string>  PawnTicket::PROCESS_CLASSIC (Same Ticket) and / or PROCESS_NEW (New Ticket)
     */
    public function loanTypes(int $branchId, bool $newAllowed): array
    {
        $usable = fn () => PawnScheme::active()->whereHas('versions', fn ($q) => $q->effectiveOn(today()->toDateString()));

        return array_keys(array_filter([
            PawnTicket::PROCESS_CLASSIC => $usable()->where('interest_method', '!=', PawnScheme::METHOD_STARTED_MONTH)->exists(),
            PawnTicket::PROCESS_NEW => $newAllowed && $usable()->where('interest_method', PawnScheme::METHOD_STARTED_MONTH)
                ->whereHas('branches', fn ($q) => $q->whereKey($branchId))->exists(),
        ]));
    }

    /**
     * New Ticket loans: the scheme staff chose, checked against the loan and branch.
     * $ownSchemeId: a renewal may stay on the loan's own scheme after it was turned off or
     * removed from the branch, so an open loan can always be renewed.
     */
    public function chosen(int $schemeId, string|int|float $amount, bool $silver, int $branchId, ?int $ownSchemeId = null): PawnSchemeVersion
    {
        $version = $this->versionOn($schemeId, today())?->load('scheme');
        $scheme = $version?->scheme;
        $own = $schemeId === $ownSchemeId;

        $error = match (true) {
            ! $scheme || ! $scheme->isNewTicket() || (! $scheme->is_active && ! $own) => 'Choose an active New Ticket scheme.',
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
