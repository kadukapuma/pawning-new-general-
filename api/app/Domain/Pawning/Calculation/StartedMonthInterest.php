<?php

namespace App\Domain\Pawning\Calculation;

use Carbon\CarbonImmutable;
use Carbon\CarbonInterface;

/**
 * Loan interest: calendar months measured from the original start.
 *
 * Pawned 10 January: up to and including 10 February = 1 month, 11 February
 * to 10 March = 2 months. The first month is always due. Months are counted
 * from the original start date, so 31 January does not drift to the 28th.
 */
final class StartedMonthInterest
{
    /** Days are inclusive: the start date is day 1. A date before it is 0 days. */
    public static function days(CarbonInterface|string $start, CarbonInterface|string $asOf): int
    {
        $start = CarbonImmutable::parse($start)->startOfDay();
        $end = CarbonImmutable::parse($asOf)->startOfDay();

        return max(0, (int) $start->diffInDays($end, false) + 1);
    }

    public static function monthsElapsed(CarbonInterface|string $start, CarbonInterface|string $asOf): int
    {
        $start = CarbonImmutable::parse($start)->startOfDay();
        $asOf = CarbonImmutable::parse($asOf)->startOfDay();
        if ($asOf->lessThan($start)) {
            return 0;
        }

        $months = 1;
        while (self::periodEnd($start, $months)->lessThan($asOf)) {
            $months++;
        }

        return $months;
    }

    /** Last day covered by $months months. */
    public static function periodEnd(CarbonInterface|string $start, int $months): CarbonImmutable
    {
        return CarbonImmutable::parse($start)->startOfDay()->addMonthsNoOverflow($months);
    }

    public static function earlyUntil(CarbonInterface|string $start, int $month, int $earlyDays, int $earlyMonths): ?CarbonImmutable
    {
        if ($earlyDays <= 0 || $month < 1 || $month > $earlyMonths) {
            return null;
        }

        return self::periodEnd($start, $month - 1)->addDays($earlyDays);
    }

    public static function isEarly(
        CarbonInterface|string $start,
        CarbonInterface|string $asOf,
        int $earlyDays,
        int $earlyMonths,
        ?int $monthsElapsed = null,
    ): bool {
        if ($earlyDays <= 0) {
            return false;
        }

        $until = self::earlyUntil($start, $monthsElapsed ?? self::monthsElapsed($start, $asOf), $earlyDays, $earlyMonths);

        return $until && CarbonImmutable::parse($asOf)->startOfDay()->lessThanOrEqualTo($until);
    }

    /** @return string money (2 dp) */
    public static function interest(string|int|float $principal, string|int|float $monthlyRate, int $months): string
    {
        return Dec::money(Dec::mul(Dec::pct($principal, $monthlyRate), max(0, $months)));
    }
}
