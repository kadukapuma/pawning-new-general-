<?php

namespace App\Domain\Pawning\Calculation;

use Carbon\CarbonImmutable;
use Carbon\CarbonInterface;

/**
 * Loan interest: every started calendar month in full.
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

    /** @return string money (2 dp) */
    public static function interest(string|int|float $principal, string|int|float $monthlyRate, int $months): string
    {
        return Dec::money(Dec::mul(Dec::pct($principal, $monthlyRate), max(0, $months)));
    }
}
