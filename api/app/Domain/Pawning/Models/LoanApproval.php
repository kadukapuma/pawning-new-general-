<?php

namespace App\Domain\Pawning\Models;

use App\Domain\Core\Concerns\BelongsToBranch;
use App\Domain\Customers\Models\Customer;
use App\Models\User;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** Request to issue a loan (or renewal) above a limit. Holds the inputs; no money moves until completed. */
class LoanApproval extends Model
{
    use BelongsToBranch;

    public const LOAN = 'loan';

    public const RENEWAL = 'renewal';

    public const PENDING = 'pending';

    public const APPROVED = 'approved';

    public const REJECTED = 'rejected';

    public const COMPLETED = 'completed';

    protected $guarded = ['id'];

    protected $attributes = ['status' => self::PENDING];

    protected function casts(): array
    {
        return [
            'business_date' => 'date', 'approved_at' => 'datetime', 'reasons' => 'array', 'payload' => 'array',
            'amount' => 'decimal:2', 'max_loan' => 'decimal:2',
        ];
    }

    public function customer(): BelongsTo
    {
        return $this->belongsTo(Customer::class);
    }

    public function ticket(): BelongsTo
    {
        return $this->belongsTo(PawnTicket::class, 'pawn_ticket_id');
    }

    public function resultTicket(): BelongsTo
    {
        return $this->belongsTo(PawnTicket::class, 'result_ticket_id');
    }

    public function requester(): BelongsTo
    {
        return $this->belongsTo(User::class, 'requested_by');
    }

    public function approver(): BelongsTo
    {
        return $this->belongsTo(User::class, 'approved_by');
    }

    /** Gold rates change daily, so a request is only good on the day it was made. */
    public function isExpired(): bool
    {
        return in_array($this->status, [self::PENDING, self::APPROVED], true) && ! $this->business_date->isToday();
    }
}
