<?php

namespace App\Domain\Pawning\Calculation;

/**
 * Article valuation and the maximum loan.
 *
 * Karat rates are per 8 g (one sovereign), so an article is worth
 * (rate ÷ 8) × net weight. Ported from pawnReceipt.blade.php and
 * RepawningCalculator (sampath-old).
 */
final class Valuation
{
    public const GRAMS_PER_RATE_UNIT = 8;

    /** Value of one article (money string). */
    public static function articleValue(string|int|float $ratePer8g, string|int|float $netWeight): string
    {
        return Dec::money(Dec::mul(Dec::div($ratePer8g, self::GRAMS_PER_RATE_UNIT), $netWeight));
    }

    /** Maximum loan as a percentage of market value. */
    public static function maxLoan(string|int|float $marketValue, string|int|float $percent): string
    {
        return Dec::money(Dec::pct($marketValue, $percent));
    }
}
