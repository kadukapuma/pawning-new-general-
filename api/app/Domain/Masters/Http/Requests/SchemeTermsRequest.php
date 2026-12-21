<?php

namespace App\Domain\Masters\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

/** Validation for a set of scheme terms (new scheme or new version). */
class SchemeTermsRequest extends FormRequest
{
    public function authorize(): bool
    {
        return $this->user()->can('schemes.manage');
    }

    public static function termRules(): array
    {
        $money = ['required', 'numeric', 'min:0', 'max:9999999999.99'];
        $days = ['required', 'integer', 'min:0', 'max:3650'];

        return [
            'effective_from' => ['nullable', 'date'],
            'min_amount' => $money,
            'max_amount' => ['nullable', 'numeric', 'min:0', 'max:9999999999.99'],
            'max_term_months' => ['required', 'integer', 'min:1', 'max:60'],
            'max_loan_percent' => ['required', 'numeric', 'min:1', 'max:100'],
            'rate3' => ['required', 'numeric', 'gt:0', 'max:100'],   // monthly rate
            'amount_rates' => ['nullable', 'array', 'list'],
            'amount_rates.*' => ['array:from,rate,early_rates'],
            'amount_rates.*.from' => ['required', 'numeric', 'decimal:0,2', 'gt:0', 'max:9999999999.99'],
            'amount_rates.*.rate' => ['required', 'numeric', 'decimal:0,4', 'gt:0', 'max:100'],
            // Early rates of this loan type. Left out: it shares the scheme's early rates.
            'amount_rates.*.early_rates' => ['nullable', 'array', 'list', 'max:60'],
            'amount_rates.*.early_rates.*' => ['array:month,days,rate'],
            'amount_rates.*.early_rates.*.month' => ['required', 'integer', 'between:1,60'], // repeats: SchemeVersionService
            'amount_rates.*.early_rates.*.days' => ['required', 'integer', 'between:1,27'],
            'amount_rates.*.early_rates.*.rate' => ['required', 'numeric', 'between:0,100'],
            'early_rates' => ['nullable', 'array', 'list', 'max:60'],
            'early_rates.*' => ['array:month,days,rate'],
            'early_rates.*.month' => ['required', 'integer', 'between:1,60', 'distinct'],
            'early_rates.*.days' => ['required', 'integer', 'between:1,27'],
            'early_rates.*.rate' => ['required', 'numeric', 'between:0,100'],
            'early_days' => ['nullable', 'integer', 'between:0,27'],
            'early_months' => ['nullable', 'integer', 'between:0,60'],
            'early_rate' => ['nullable', 'numeric', 'between:0,100'],
            'service_charge' => $money,
            'stamp_duty' => $money,
            'postage_charge' => $money,
            'letter_2_days' => $days,
            'letter_3_days' => $days,
            'forfeit_reminder_days' => $days,
            'min_capital_after_part_payment' => $money,
        ];
    }

    public function rules(): array
    {
        return self::termRules();
    }
}
