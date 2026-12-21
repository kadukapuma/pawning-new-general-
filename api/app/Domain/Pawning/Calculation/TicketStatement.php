<?php

namespace App\Domain\Pawning\Calculation;

use App\Domain\Core\Support\Money;
use Carbon\CarbonImmutable;
use Carbon\CarbonInterface;

/**
 * What a ticket owes on a date.
 *
 *   interest        = unpaid started months, with optional early rate on the last,
 *                     less what was already paid towards those months
 *   arrears_total   = interest + service charge + unpaid letter postage   (no capital)
 *   redemption_total= capital + arrears_total
 *
 * The monthly rate is the ticket's frozen rate. The service charge and letter
 * postage are passed in already resolved (service charge from the scheme version
 * in force on the date; postage from the letters actually issued).
 */
final class TicketStatement
{
    /**
     * @param  array<int, string>  $letterCharges  letter_no => postage charged
     */
    public function __construct(
        public readonly string $calculationDate,
        public readonly int $days,
        public readonly string $principal,
        public readonly string $interest,
        public readonly string $serviceCharge,
        public readonly array $letterCharges,
        public readonly string $letterCharge,
        public readonly string $arrearsTotal,
        public readonly string $redemptionTotal,
        public readonly int $monthsDue,
        public readonly int $monthsElapsed,
        public readonly string $interestCoversTo,
        public readonly bool $earlyApplied = false,
        public readonly ?string $earlyUntil = null,
        public readonly ?string $earlyRate = null,
        public readonly string $interestPartPaid = '0.00',
    ) {}

    /**
     * @param  array<int, array{days: int, rate: string, month: int}>|null  $earlyRatesByMonth
     * @param  array<int, string|int|float>  $letterCharges
     */
    public static function startedMonths(
        string|int|float $principal,
        CarbonInterface|string $start,
        CarbonInterface|string $asOf,
        string $monthlyRate,
        int $monthsPaid,
        string|int|float $serviceCharge = 0,
        array $letterCharges = [],
        string|int|float $letterChargesPaid = 0,
        int $earlyDays = 0,
        int $earlyMonths = 0,
        string $earlyRate = '0',
        ?array $earlyRatesByMonth = null,
        string|int|float $interestPartPaid = 0,
    ): self {
        $asOf = CarbonImmutable::parse($asOf)->startOfDay();
        $elapsed = StartedMonthInterest::monthsElapsed($start, $asOf);
        $due = max(0, $elapsed - $monthsPaid);
        if ($earlyRatesByMonth !== null) {
            $row = $earlyRatesByMonth[$elapsed] ?? null;
            $earlyDays = $row['days'] ?? 0;
            $earlyRate = $row['rate'] ?? '0';
            $earlyMonths = $elapsed;
        }
        $early = $due > 0 && StartedMonthInterest::isEarly($start, $asOf, $earlyDays, $earlyMonths, $elapsed);
        $interest = $early
            ? Dec::money(Dec::pct($principal, Dec::add(Dec::mul($monthlyRate, $due - 1), $earlyRate)))
            : StartedMonthInterest::interest($principal, $monthlyRate, $due);
        $interest = Money::max(Money::sub($interest, $interestPartPaid), 0);

        $letters = [1 => '0.00', 2 => '0.00', 3 => '0.00'];
        foreach ($letterCharges as $no => $amount) {
            $letters[(int) $no] = Money::of($amount);
        }
        $letterTotal = Money::max(Money::sub(Money::add(...array_values($letters)), $letterChargesPaid), 0);
        $service = Money::of($serviceCharge);
        $arrears = Money::add($interest, $service, $letterTotal);

        return new self(
            calculationDate: $asOf->toDateString(),
            earlyApplied: $early,
            earlyRate: $early ? $earlyRate : null,
            earlyUntil: $early ? StartedMonthInterest::earlyUntil($start, $elapsed, $earlyDays, $earlyMonths)->toDateString() : null,
            days: StartedMonthInterest::days($start, $asOf),
            principal: Money::of($principal),
            interest: $interest,
            interestPartPaid: Money::of($interestPartPaid),
            serviceCharge: $service,
            letterCharges: $letters,
            letterCharge: $letterTotal,
            arrearsTotal: $arrears,
            redemptionTotal: Money::add($principal, $arrears),
            monthsDue: $due,
            monthsElapsed: $elapsed,
            interestCoversTo: StartedMonthInterest::periodEnd($start, max($elapsed, $monthsPaid))->toDateString(),
        );
    }

    public function toArray(): array
    {
        return [
            'calculation_date' => $this->calculationDate,
            'days' => $this->days,
            'principal' => $this->principal,
            'interest' => $this->interest,
            'interest_part_paid' => $this->interestPartPaid,
            'early_rate' => $this->earlyRate,
            'early_applied' => $this->earlyApplied,
            'early_until' => $this->earlyUntil,
            'service_charge' => $this->serviceCharge,
            'letter_charges' => $this->letterCharges,
            'letter_charge' => $this->letterCharge,
            'arrears_total' => $this->arrearsTotal,
            'redemption_total' => $this->redemptionTotal,
            'months_due' => $this->monthsDue,
            'interest_covers_to' => $this->interestCoversTo,
        ];
    }
}
