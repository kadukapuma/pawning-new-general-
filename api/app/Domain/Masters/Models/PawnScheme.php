<?php

namespace App\Domain\Masters\Models;

use App\Domain\Core\Concerns\Auditable;
use App\Domain\Core\Models\Branch;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsToMany;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\Relations\HasOne;

/** What staff choose for a loan: monthly rate, maximum loan and charges. Terms live in versions. */
class PawnScheme extends Model
{
    use Auditable;

    protected $fillable = ['code', 'name', 'metal', 'is_active'];

    protected function casts(): array
    {
        return ['is_active' => 'boolean'];
    }

    public function versions(): HasMany
    {
        return $this->hasMany(PawnSchemeVersion::class, 'scheme_id')
            ->orderByDesc('effective_from')->orderByDesc('id');
    }

    /** The open-ended (latest) version. */
    public function currentVersion(): HasOne
    {
        return $this->hasOne(PawnSchemeVersion::class, 'scheme_id')->ofMany(
            ['effective_from' => 'max', 'id' => 'max'],
            fn (Builder $q) => $q->whereNull('effective_to'),
        );
    }

    /** Branches that may use the scheme. */
    public function branches(): BelongsToMany
    {
        return $this->belongsToMany(Branch::class, 'pawn_scheme_branches', 'scheme_id', 'branch_id')->orderBy('code');
    }

    public function scopeActive(Builder $query): Builder
    {
        return $query->where('is_active', true);
    }
}
