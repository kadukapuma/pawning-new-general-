<?php

use App\Domain\Pawning\Calculation\CycleDates;
use App\Domain\Pawning\Calculation\RedemptionCalculator;
use App\Domain\Pawning\Calculation\TicketStatement;
use App\Domain\Pawning\Calculation\Valuation;
use Illuminate\Validation\ValidationException;

/* ---------------------------------------------------------- Valuation & term */

it('values articles at rate ÷ 8 × weight', function () {
    expect(Valuation::articleValue(38800, 8))->toBe('38800.00')
        ->and(Valuation::articleValue(340000, '7.500'))->toBe('318750.00')
        ->and(Valuation::articleValue(2950, '10.25'))->toBe('3779.69');
});

it('sets maturity by calendar months without overflowing', function () {
    expect(CycleDates::maturity('2026-01-31', 1)->toDateString())->toBe('2026-02-28')
        ->and(CycleDates::maturity('2026-03-15', 3)->toDateString())->toBe('2026-06-15');
});

/* ---------------------------------------------------------- Redemption */

it('totals a redemption with discount', function () {
    $s = TicketStatement::startedMonths(10000, '2026-01-01', '2026-01-10', '2.5', 0, 60, [1 => 125]);
    $t = RedemptionCalculator::totals($s, 0, 25);

    expect($s->arrearsTotal)->toBe('435.00')                     // 250 + 60 + 125
        ->and($t['payable'])->toBe('10410.00');                  // 10000 + 435 − 25
    expect(fn () => RedemptionCalculator::totals($s, 0, 436))->toThrow(ValidationException::class);
});

it('allows cash rounding under Rs. 5 only', function () {
    expect(RedemptionCalculator::roundingAdjustment('10258.33', '10260.00'))->toBe('1.67')
        ->and(RedemptionCalculator::roundingAdjustment('10258.33', '10255.00'))->toBe('-3.33')
        ->and(RedemptionCalculator::roundingAdjustment('10258.33', '10258.33'))->toBeNull();

    expect(fn () => RedemptionCalculator::roundingAdjustment('10258.33', '10263.33'))->toThrow(ValidationException::class);
});
