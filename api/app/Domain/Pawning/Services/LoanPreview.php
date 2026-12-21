<?php

namespace App\Domain\Pawning\Services;

use App\Domain\Core\Support\Money;
use App\Domain\Masters\Models\PawnScheme;
use App\Domain\Masters\Models\PawnSchemeVersion;
use App\Domain\Pawning\Calculation\CycleDates;
use App\Domain\Pawning\Calculation\Dec;
use App\Domain\Pawning\Calculation\InterestCalculator;
use App\Domain\Pawning\Calculation\InterestTerms;
use App\Domain\Pawning\Calculation\RedemptionCalculator;
use App\Domain\Pawning\Calculation\StartedMonthInterest;
use App\Domain\Pawning\Calculation\TicketStatement;
use Carbon\CarbonImmutable;

/**
 * Everything staff can tell a customer before a loan is given: the scheme's rates
 * in rupees and what redeeming costs on the key dates. Uses the same calculators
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
        $terms = InterestTerms::fromVersion($version, $version->scheme->interest_method);
        $due = CycleDates::maturity($start, $months, $terms->isSilver(), $terms->validDays);

        return [
            'scheme' => ['code' => $version->scheme->code, 'name' => $version->scheme->name, 'since' => $version->effective_from->toDateString()],
            'amount' => $amount,
            'start_date' => $start->toDateString(),
            'due_date' => $due->toDateString(),
            'rates' => $this->rates($terms, $amount),
            'service_charge' => Money::of($version->service_charge),
            'stamp_duty' => Money::of($version->stamp_duty),
            'postage_charge' => Money::of($version->postage_charge),
            'min_capital_after_part_payment' => Money::of($version->min_capital_after_part_payment),
            'letters' => [$version->letter_2_days, $version->letter_3_days, $version->forfeit_reminder_days],
            'schedule' => $version->scheme->isNewTicket()
                ? $this->startedMonths($version, $terms, $amount, $start, $months)
                : $this->days($version, $terms, $amount, $start, $due),
        ];
    }

    /** @return list<array{when: string, rate: string, unit: string, amount: string}> */
    private function rates(InterestTerms $t, string $amount): array
    {
        $row = fn (string $when, string $rate, string $unit) => [
            'when' => $when, 'rate' => $rate, 'unit' => $unit, 'amount' => Dec::money(Dec::pct($amount, $rate)),
        ];
        $month = $t->period3Days;
        $monthly = $t->monthlyRate();
        $daily = $row("Each extra day after day {$month}", Dec::div($monthly, $month), 'per day');

        return match ($t->method) {
            PawnScheme::METHOD_STARTED_MONTH => [$row('Every month that has started', $monthly, 'per month')],
            PawnScheme::METHOD_SILVER => [$row("Every {$month} days", $monthly, 'per month'), $daily],
            PawnScheme::METHOD_MONTHLY_PENALTY => array_values(array_filter([
                $row("Every {$month} days that have started", $t->rate2, 'per month'),
                $t->validDays > 0 ? $row("Extra penalty after day {$t->validDays}", $t->penaltyRateMonthly, 'per month') : null,
            ])),
            default => array_values(array_filter([
                $t->period1Days > 0 ? $row("Day 1 to {$t->period1Days}", $t->rate1, 'once') : null,
                $t->period2Days > $t->period1Days ? $row('Day '.($t->period1Days + 1)." to {$t->period2Days}", $t->rate2, 'once') : null,
                $row(($t->period2Days > 0 ? 'After that, every ' : 'Every ')."{$month} days", $monthly, 'per month'),
                $daily,
            ])),
        };
    }

    private function startedMonths(PawnSchemeVersion $v, InterestTerms $t, string $amount, CarbonImmutable $start, int $months): array
    {
        return array_map(function (int $n) use ($v, $t, $amount, $start, $months) {
            $date = StartedMonthInterest::periodEnd($start, $n);
            $s = TicketStatement::startedMonths($amount, $start, $date, $t->rate3, 0, (string) $v->service_charge);

            return $this->row($s, $v, true, $n === $months);
        }, range(1, $months));
    }

    /** Ends of the tiers, of every interest month and the due date. Day 1 is the pawn date. */
    private function days(PawnSchemeVersion $v, InterestTerms $t, string $amount, CarbonImmutable $start, CarbonImmutable $due): array
    {
        $last = InterestCalculator::days($start, $due);
        $month = $t->period3Days;
        $penalty = $t->method === PawnScheme::METHOD_MONTHLY_PENALTY;
        $days = array_map(fn (int $n) => $n * $month, range(1, max(1, intdiv($last, $month))));
        if ($t->method === PawnScheme::METHOD_TIERED) {
            array_push($days, $t->period1Days, $t->period2Days);
        }
        if ($penalty) {
            $days[] = $t->validDays;
        }
        $days = array_unique(array_filter([...$days, $last], fn ($d) => $d > 0 && $d <= $last));
        sort($days);

        return array_map(function (int $day) use ($v, $t, $amount, $start, $last, $month, $penalty) {
            $s = TicketStatement::calculate($amount, $start, $start->addDays($day - 1), $t, serviceCharge: (string) $v->service_charge);

            // Within the first month (and always for started months) interest does not grow daily.
            return $this->row($s, $v, $penalty || $day <= $month, $day === $last);
        }, $days);
    }

    /** `fixed`: the same amount applies since the previous row; otherwise it grows every day. */
    private function row(TicketStatement $s, PawnSchemeVersion $v, bool $fixed, bool $isDue): array
    {
        $totals = RedemptionCalculator::totals($s, (string) $v->stamp_duty);

        return [
            'date' => $s->calculationDate,
            'days' => $s->days,
            'months' => $s->monthsDue,
            'fixed' => $fixed,
            'is_due_date' => $isDue,
            'interest' => $s->interest,
            'charges' => Money::add($s->serviceCharge, $totals['stamp_duty']),
            'total' => $totals['payable'],
        ];
    }
}
