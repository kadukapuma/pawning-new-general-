<?php

namespace App\Domain\Pawning\Services;

use App\Domain\Core\Support\Money;
use App\Domain\Masters\Models\PawnSchemeVersion;
use App\Domain\Masters\Services\LetterSettings;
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
    public function __construct(private LetterSettings $settings) {}

    /** Null until there is an amount and a term. */
    public function make(PawnSchemeVersion $version, ?string $amount, ?int $months): ?array
    {
        if ($amount === null || ! Money::isPositive($amount) || ! $months) {
            return null;
        }
        $amount = Money::of($amount);
        $range = $version->rateRange($amount);
        if (! $range) {
            return null;
        }
        $letters = $this->settings->resolve($version->scheme->metal, $version);
        $start = CarbonImmutable::today();
        $rates = $version->earlyRatesFor($amount);
        $due = CycleDates::maturity($start, $months);

        return [
            'scheme' => ['code' => $version->scheme->code, 'name' => $version->scheme->name, 'since' => $version->effective_from->toDateString()],
            'amount' => $amount,
            'start_date' => $start->toDateString(),
            'due_date' => $due->toDateString(),
            'rate_range' => $range,
            'monthly_rate' => $range['rate'],
            'early_rates' => array_map(fn ($row) => $row + [
                'interest' => StartedMonthInterest::interest($amount, $row['rate'], 1),
            ], array_values($rates)),
            'early_days' => $version->early_days,
            'early_months' => $version->early_months,
            'early_rate' => (string) $version->early_rate,
            'early_interest' => StartedMonthInterest::interest($amount, (string) $version->early_rate, 1),
            'monthly_interest' => StartedMonthInterest::interest($amount, $range['rate'], 1),
            'service_charge' => Money::of($version->service_charge),
            'stamp_duty' => Money::of($version->stamp_duty),
            'postage_charge' => Money::of($letters->postage_charge),
            'min_capital_after_part_payment' => Money::of($version->min_capital_after_part_payment),
            'letters' => [$letters->letter_2_days, $letters->letter_3_days, $letters->forfeit_reminder_days],
            'schedule' => $this->schedule($version, $amount, $start, $months, $rates, $range['rate']),
        ];
    }

    /** What redeeming costs at each early cutoff and month end of the term. */
    private function schedule(PawnSchemeVersion $v, string $amount, CarbonImmutable $start, int $months, array $rates, string $monthlyRate): array
    {
        $dates = [];
        for ($n = 1; $n <= $months; $n++) {
            $until = StartedMonthInterest::earlyUntil($start, $n, $rates[$n]['days'] ?? 0, $n);
            if ($until) {
                $dates[] = $until;
            }
            $dates[] = StartedMonthInterest::periodEnd($start, $n);
        }

        return array_map(function (CarbonImmutable $date) use ($v, $amount, $start, $months, $rates, $monthlyRate) {
            $s = TicketStatement::startedMonths(
                $amount, $start, $date, $monthlyRate, 0, (string) $v->service_charge,
                earlyRatesByMonth: $rates,
            );
            $totals = RedemptionCalculator::totals($s, (string) $v->stamp_duty);

            return [
                'date' => $s->calculationDate,
                'months' => $s->monthsDue,
                'early_rate' => $s->earlyRate,
                'early_applied' => $s->earlyApplied,
                'is_due_date' => $s->monthsDue === $months && ! $s->earlyApplied,
                'interest' => $s->interest,
                'charges' => Money::add($s->serviceCharge, $totals['stamp_duty']),
                'total' => $totals['payable'],
            ];
        }, $dates);
    }
}
