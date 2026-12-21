<?php

namespace App\Domain\Pawning\Calculation;

use Carbon\CarbonImmutable;
use Carbon\CarbonInterface;

/** Due date of a loan: start date + term months (31 January + 1 month = 28 February). */
final class CycleDates
{
    public static function maturity(CarbonInterface|string $from, int $months): CarbonImmutable
    {
        return CarbonImmutable::parse($from)->startOfDay()->addMonthsNoOverflow(max(1, $months));
    }
}
