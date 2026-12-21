<?php

namespace App\Domain\Pawning\NewProcess;

use App\Domain\Pawning\Services\RedemptionService;

/** Redemption works the same in both processes; only the interest (TicketCalculator) differs. */
class LoanRedemptionService extends RedemptionService
{
    use NewLoanAction;
}
