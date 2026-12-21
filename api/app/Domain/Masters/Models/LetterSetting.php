<?php

namespace App\Domain\Masters\Models;

use App\Domain\Core\Concerns\Auditable;
use Illuminate\Database\Eloquent\Model;

class LetterSetting extends Model
{
    use Auditable;

    public const METALS = ['gold', 'silver'];

    public const DEFAULTS = [
        'postage_charge' => '0.00',
        'letter_2_days' => 14,
        'letter_3_days' => 14,
        'forfeit_reminder_days' => 14,
    ];

    protected $fillable = ['metal', 'postage_charge', 'letter_2_days', 'letter_3_days', 'forfeit_reminder_days'];

    protected function casts(): array
    {
        return [
            'postage_charge' => 'decimal:2',
            'letter_2_days' => 'integer',
            'letter_3_days' => 'integer',
            'forfeit_reminder_days' => 'integer',
        ];
    }
}
