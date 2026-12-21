<?php

namespace App\Domain\Pawning\Calculation;

use App\Domain\Core\Support\Money;
use Carbon\CarbonImmutable;
use Carbon\CarbonInterface;

/**
 * What a ticket owes on a date.
 *
 *   interest        = full started months not yet paid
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
    ) {}

    /**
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
    ): self {
        $asOf = CarbonImmutable::parse($asOf)->startOfDay();
        $elapsed = StartedMonthInterest::monthsElapsed($start, $asOf);
        $due = max(0, $elapsed - $monthsPaid);
        $interest = StartedMonthInterest::interest($principal, $monthlyRate, $due);

        $letters = [1 => '0.00', 2 => '0.00', 3 => '0.00'];
        foreach ($letterCharges as $no => $amount) {
            $letters[(int) $no] = Money::of($amount);
        }
        $letterTotal = Money::max(Money::sub(Money::add(...array_values($letters)), $letterChargesPaid), 0);
        $service = Money::of($serviceCharge);
        $arrears = Money::add($interest, $service, $letterTotal);

        return new self(
            calculationDate: $asOf->toDateString(),
            days: StartedMonthInterest::days($start, $asOf),
            principal: Money::of($principal),
            interest: $interest,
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
