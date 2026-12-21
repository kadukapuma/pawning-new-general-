<?php

namespace App\Domain\Core\Models;

use App\Domain\Core\Concerns\Auditable;
use App\Models\User;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** One feature switch of one branch. Change through FeatureService. */
class BranchFeature extends Model
{
    use Auditable;

    protected $fillable = ['branch_id', 'feature', 'enabled', 'updated_by'];

    protected function casts(): array
    {
        return ['enabled' => 'boolean'];
    }

    public function updater(): BelongsTo
    {
        return $this->belongsTo(User::class, 'updated_by');
    }
}
