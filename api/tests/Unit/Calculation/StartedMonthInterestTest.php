<?php

use App\Domain\Pawning\Calculation\StartedMonthInterest;
use App\Domain\Pawning\Calculation\TicketStatement;
use App\Domain\Pawning\Calculation\Valuation;

it('counts every started calendar month', function (string $start, string $asOf, int $months) {
    expect(StartedMonthInterest::monthsElapsed($start, $asOf))->toBe($months);
})->with([
    'same day' => ['2027-01-10', '2027-01-10', 1],
    'last day of month 1' => ['2027-01-10', '2027-02-10', 1],
    'first day of month 2' => ['2027-01-10', '2027-02-11', 2],
    '1 month and 5 days' => ['2027-01-10', '2027-02-15', 2],
    'last day of month 2' => ['2027-01-10', '2027-03-10', 2],
    'month end clamps' => ['2027-01-31', '2027-02-28', 1],
    'month end does not drift' => ['2027-01-31', '2027-03-31', 2],
    'before start' => ['2027-01-10', '2027-01-09', 0],
]);

it('charges only months not yet paid, and letter postage once', function () {
    $at = fn (string $date, int $paid, string $postagePaid = '0') => TicketStatement::startedMonths(
        '80000', '2027-01-10', $date, '2', $paid, 0, [1 => 150], $postagePaid);

    expect($at('2027-02-15', 0)->interest)->toBe('3200.00')
        ->and($at('2027-03-10', 2)->interest)->toBe('0.00')
        ->and($at('2027-03-11', 2)->interest)->toBe('1600.00')
        ->and($at('2027-03-11', 2)->interestCoversTo)->toBe('2027-04-10')
        ->and($at('2027-03-10', 2)->letterCharge)->toBe('150.00')
        ->and($at('2027-03-10', 2, '150')->redemptionTotal)->toBe('80000.00');
});

it('limits the loan to a percentage of market value', function () {
    expect(Valuation::maxLoan('133333.33', '75'))->toBe('100000.00');
});

it('counts days inclusively from the start', function () {
    expect(StartedMonthInterest::days('2026-09-01', '2026-09-13'))->toBe(13)
        ->and(StartedMonthInterest::days('2026-09-05', '2026-09-05'))->toBe(1)
        ->and(StartedMonthInterest::days('2026-09-14', '2026-09-13'))->toBe(0);
});
