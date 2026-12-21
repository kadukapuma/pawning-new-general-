<?php

namespace App\Domain\Masters\Models;

use App\Domain\Core\Support\Money;
use App\Models\User;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * Immutable terms of a scheme for a date range. Never update the terms of a
 * saved version — use SchemeVersionService to close it and add a new one.
 */
class PawnSchemeVersion extends Model
{
    public const UPDATED_AT = null;

    /** Editable terms (everything except keys and audit columns). */
    public const TERMS = [
        'min_amount', 'max_amount', 'max_term_months', 'max_loan_percent',
        'rate3', 'amount_rates', 'early_days', 'early_months', 'early_rate', 'early_rates',
        'service_charge', 'stamp_duty', 'postage_charge',
        'letter_2_days', 'letter_3_days', 'forfeit_reminder_days',
        'min_capital_after_part_payment',
    ];

    protected $fillable = ['scheme_id', 'effective_from', 'effective_to', 'created_by', ...self::TERMS];

    protected function casts(): array
    {
        return [
            'effective_from' => 'date',
            'effective_to' => 'date',
            'min_amount' => 'decimal:2',
            'max_amount' => 'decimal:2',
            'max_loan_percent' => 'decimal:4',
            'rate3' => 'decimal:4',
            'amount_rates' => 'array',
            'early_days' => 'integer',
            'early_months' => 'integer',
            'early_rate' => 'decimal:4',
            'early_rates' => 'array',
            'service_charge' => 'decimal:2',
            'stamp_duty' => 'decimal:2',
            'postage_charge' => 'decimal:2',
            'min_capital_after_part_payment' => 'decimal:2',
            'max_term_months' => 'integer',
            'letter_2_days' => 'integer',
            'letter_3_days' => 'integer',
            'forfeit_reminder_days' => 'integer',
        ];
    }

    /**
     * Each threshold starts a new inclusive range. Its rate applies to the whole loan.
     * @return array{from: string, to: ?string, rate: string}|null
     */
    public function rateRange(string $amount): ?array
    {
        $from = $this->min_amount;
        $to = $this->max_amount;
        if (Money::compare($amount, $from) < 0 || ($to !== null && Money::compare($amount, $to) > 0)) {
            return null;
        }

        $rate = $this->rate3;
        foreach ($this->amount_rates ?? [] as $row) {
            if (Money::compare($amount, $row['from']) < 0) {
                $to = Money::sub($row['from'], '0.01');
                break;
            }
            $from = $row['from'];
            $rate = $row['rate'];
        }

        return compact('from', 'to', 'rate');
    }

    public function hasEarlyRate(string $amount): bool
    {
        return $this->earlyRatesFor($amount) !== [];
    }

    /**
     * Early rates of the loan type that covers the original loan amount. A type saved
     * without its own list shares the scheme's early terms; an empty list means none.
     *
     * @return array<int, array{month: int, days: int, rate: string}> Indexed by loan month.
     */
    public function earlyRatesFor(string $amount): array
    {
        $own = null;
        foreach ($this->amount_rates ?? [] as $row) {
            if (Money::compare($amount, $row['from']) >= 0) {
                $own = $row['early_rates'] ?? null;
            }
        }
        $list = $own ?? $this->early_rates;
        if ($list !== null) {
            return array_column($list, null, 'month');
        }

        // Versions issued before per-month settings retain their uniform window.
        $rates = [];
        for ($month = 1; $this->early_days > 0 && $month <= $this->early_months; $month++) {
            $rates[$month] = ['month' => $month, 'days' => $this->early_days, 'rate' => $this->early_rate];
        }

        return $rates;
    }

    public function scheme(): BelongsTo
    {
        return $this->belongsTo(PawnScheme::class, 'scheme_id');
    }

    public function creator(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by');
    }

    /** Versions in force on a date (latest first). */
    public function scopeEffectiveOn(Builder $query, string $date): Builder
    {
        return $query->where('effective_from', '<=', $date)
            ->where(fn ($q) => $q->whereNull('effective_to')->orWhere('effective_to', '>=', $date))
            ->orderByDesc('effective_from')->orderByDesc('id');
    }
}
