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

it('prices both ends of each interest window', function (string $first, string $last, string $interest, ?string $until) {
    foreach ([$first, $last] as $date) {
        $s = TicketStatement::startedMonths('10000', '2027-01-10', $date, '4', 0, earlyDays: 7, earlyMonths: 2, earlyRate: '1');
        expect($s->interest)->toBe($interest)
            ->and($s->earlyApplied)->toBe($until !== null)
            ->and($s->earlyUntil)->toBe($until)
            ->and(StartedMonthInterest::isEarly('2027-01-10', $date, 7, 2))->toBe($until !== null);
    }
})->with([
    ['2027-01-10', '2027-01-17', '100.00', '2027-01-17'],
    ['2027-01-18', '2027-02-10', '400.00', null],
    ['2027-02-11', '2027-02-17', '500.00', '2027-02-17'],
    ['2027-02-18', '2027-03-10', '800.00', null],
    ['2027-03-11', '2027-04-10', '1200.00', null],
]);

it('uses original anniversaries and only discounts an unpaid eligible month', function () {
    $at = fn (string $date, int $paid = 0, int $months = 2, int $days = 5) => TicketStatement::startedMonths(
        '1000', '2027-01-31', $date, '3', $paid, earlyDays: $days, earlyMonths: $months, earlyRate: '0.5');

    expect($at('2027-01-30')->earlyApplied)->toBeFalse()
        ->and($at('2027-02-05', 0, 1)->interest)->toBe('5.00')
        ->and($at('2027-02-28')->interest)->toBe('30.00')
        ->and($at('2027-03-01', 0, 1)->interest)->toBe('60.00')
        ->and($at('2027-03-05')->interest)->toBe('35.00')
        ->and($at('2027-03-05', 1)->interest)->toBe('5.00')
        ->and($at('2027-03-05', 2)->interest)->toBe('0.00')
        ->and($at('2027-03-05', 2)->earlyUntil)->toBeNull()
        ->and($at('2027-03-05', 0, 2, 0)->interest)->toBe('60.00')
        ->and($at('2027-03-06')->interest)->toBe('60.00')
        ->and($at('2027-04-01', 0, 3)->earlyUntil)->toBe('2027-04-05');
});

it('rounds the combined interest once', function () {
    $s = TicketStatement::startedMonths('100.12', '2027-01-10', '2027-02-11', '4', 0, earlyDays: 3, earlyMonths: 2, earlyRate: '1');
    expect($s->interest)->toBe('5.01');
});

it('selects by elapsed month even with gaps and prior payments', function () {
    $rates = [1 => ['month' => 1, 'days' => 7, 'rate' => '1'], 3 => ['month' => 3, 'days' => 3, 'rate' => '1.5']];
    $at = fn ($date, $paid = 0) => TicketStatement::startedMonths('10000', '2027-01-31', $date, '4', $paid, earlyRatesByMonth: $rates);
    expect($at('2027-03-01')->interest)->toBe('800.00')
        ->and($at('2027-04-01')->interest)->toBe('950.00')
        ->and($at('2027-04-03', 1)->interest)->toBe('550.00')
        ->and($at('2027-04-03', 2)->interest)->toBe('150.00')
        ->and($at('2027-04-03', 3)->interest)->toBe('0.00')
        ->and($at('2027-04-04')->interest)->toBe('1200.00');
});

it('takes part paid interest off what is due, never below zero', function () {
    $at = fn (string $date, $part) => TicketStatement::startedMonths('10000', '2027-01-10', $date, '4', 0,
        earlyDays: 7, earlyMonths: 2, earlyRate: '1', interestPartPaid: $part);
    expect($at('2027-01-17', 50)->interest)->toBe('50.00')
        ->and($at('2027-01-18', 50)->interest)->toBe('350.00')
        ->and($at('2027-01-18', 50)->redemptionTotal)->toBe('10350.00')
        ->and($at('2027-01-17', 150)->interest)->toBe('0.00');
});
