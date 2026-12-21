<?php

namespace App\Http\Controllers;

use Closure;
use Illuminate\Contracts\Pagination\LengthAwarePaginator;
use Illuminate\Database\Eloquent\Builder;

/** Sorting, page size and tab counts for the web app's data tables. */
trait ListsTables
{
    /**
     * Paginates using the request's `sort`, `dir` and `per_page`. Newest first when no sort is given.
     *
     * @param  array<string, string|Closure>  $sortable  sort key => column, or a closure returning an order-by subquery
     */
    protected function paginateTable(Builder $query, array $sortable, int $perPage = 25): LengthAwarePaginator
    {
        $f = request()->validate([
            'sort' => ['nullable', 'string', 'in:'.implode(',', array_keys($sortable))],
            'dir' => ['nullable', 'in:asc,desc'],
            'per_page' => ['nullable', 'integer', 'min:5', 'max:100'],
        ]);

        if ($f['sort'] ?? null) {
            $by = $sortable[$f['sort']];
            $query->orderBy($by instanceof Closure ? $by() : $by, $f['dir'] ?? 'asc');
        }

        // The id keeps pages stable when many rows share the sorted value.
        return $query->orderByDesc($query->getModel()->getQualifiedKeyName())
            ->paginate((int) ($f['per_page'] ?? $perPage))
            ->withQueryString();
    }

    /** Rows per value of a column, e.g. {"active": 12, "redeemed": 3}. Call before filtering on that column. */
    protected function tableCounts(Builder $query, string $column): object
    {
        return (object) (clone $query)->toBase()
            ->select($column)->selectRaw('COUNT(*) AS aggregate')->groupBy($column)
            ->pluck('aggregate', $column)->map(fn ($n) => (int) $n)->all();
    }
}
