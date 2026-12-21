<?php

namespace App\Domain\Pawning\Services;

use App\Domain\Core\Support\Money;
use App\Domain\Masters\Models\PawnSchemeVersion;
use App\Domain\Pawning\Calculation\CycleDates;
use App\Domain\Pawning\Calculation\RedemptionCalculator;
use App\Domain\Pawning\Calculation\StartedMonthInterest;
use App\Domain\Pawning\Calculation\TicketStatement;
use Carbon\CarbonImmutable;

/**
 * Everything staff can tell a customer before a loan is given: the monthly interest
 * in rupees and what redeeming costs each month. Uses the same calculators
 * as redemption, so the amounts are the ones that will be collected (without letters).
 */
class LoanPreview
{
    /** Null until there is an amount and a term. */
    public function make(PawnSchemeVersion $version, ?string $amount, ?int $months): ?array
    {
        if ($amount === null || ! Money::isPositive($amount) || ! $months) {
            return null;
        }
        $amount = Money::of($amount);
        $start = CarbonImmutable::today();
        $due = CycleDates::maturity($start, $months);

        return [
            'scheme' => ['code' => $version->scheme->code, 'name' => $version->scheme->name, 'since' => $version->effective_from->toDateString()],
            'amount' => $amount,
            'start_date' => $start->toDateString(),
            'due_date' => $due->toDateString(),
            'monthly_rate' => (string) $version->rate3,
            'monthly_interest' => StartedMonthInterest::interest($amount, (string) $version->rate3, 1),
            'service_charge' => Money::of($version->service_charge),
            'stamp_duty' => Money::of($version->stamp_duty),
            'postage_charge' => Money::of($version->postage_charge),
            'min_capital_after_part_payment' => Money::of($version->min_capital_after_part_payment),
            'letters' => [$version->letter_2_days, $version->letter_3_days, $version->forfeit_reminder_days],
            'schedule' => $this->schedule($version, $amount, $start, $months),
        ];
    }

    /** What redeeming costs up to the end of every month of the term. */
    private function schedule(PawnSchemeVersion $v, string $amount, CarbonImmutable $start, int $months): array
    {
        return array_map(function (int $n) use ($v, $amount, $start, $months) {
            $s = TicketStatement::startedMonths($amount, $start, StartedMonthInterest::periodEnd($start, $n), (string) $v->rate3, 0, (string) $v->service_charge);
            $totals = RedemptionCalculator::totals($s, (string) $v->stamp_duty);

            return [
                'date' => $s->calculationDate,
                'months' => $s->monthsDue,
                'is_due_date' => $n === $months,
                'interest' => $s->interest,
                'charges' => Money::add($s->serviceCharge, $totals['stamp_duty']),
                'total' => $totals['payable'],
            ];
        }, range(1, $months));
    }
}
