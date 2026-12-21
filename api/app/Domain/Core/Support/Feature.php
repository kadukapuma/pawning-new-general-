<?php

namespace App\Domain\Core\Support;

/** Features a developer can turn on per branch (Feature Control page). Off unless turned on. */
enum Feature: string
{
    case NewLoanProcess = 'new_loan_process';

    public function label(): string
    {
        return match ($this) {
            self::NewLoanProcess => 'New Ticket loans',
        };
    }

    public function description(): string
    {
        return match ($this) {
            self::NewLoanProcess => 'Off by default. While it is off in every branch, New Ticket schemes are hidden from the Pawn Schemes page. '
                .'Turn it on for a branch to let its staff give this type of loan. After it is turned off, open loans can still be paid, renewed and redeemed.',
        };
    }
}
