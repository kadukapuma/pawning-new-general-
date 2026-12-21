<?php

namespace App\Domain\Accounting\Models;

use App\Domain\Core\Concerns\BelongsToBranch;
use App\Models\User;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** The manager opened the branch for the day and confirmed the gold rates (new loan process). */
class DayOpening extends Model
{
    use BelongsToBranch;

    protected $guarded = ['id'];

    protected function casts(): array
    {
        return ['business_date' => 'date', 'opened_at' => 'datetime'];
    }

    public function opener(): BelongsTo
    {
        return $this->belongsTo(User::class, 'opened_by');
    }
}
