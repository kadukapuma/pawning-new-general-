<?php

/* Shared helpers for pawning feature tests (expects $this->cashier and $this->customer). */

use App\Domain\Masters\Models\ArticleCategory;
use App\Domain\Masters\Models\Karat;
use Illuminate\Support\Facades\DB;

function item(array $o = []): array
{
    return $o + [
        'category_id' => ArticleCategory::where('name', 'Chain')->value('id'),
        'karat_id' => Karat::where('code', 'B4')->value('id'),
        'gross_weight' => '8.500',
        'net_weight' => '8.000',
        'quantity' => 1,
    ];
}

function api_(string $method, string $url, array $body = [], $user = null)
{
    return test()->actingAs($user ?? test()->cashier)->withHeaders(spaHeaders())->json($method, "/api/v1{$url}", $body);
}

function pawn(int $amount = 40000, int $months = 3, array $items = []): array
{
    return api_('POST', '/pawn-tickets', [
        'customer_id' => test()->customer->id, 'items' => $items ?: [item()], 'amount' => $amount, 'months' => $months,
    ])->assertCreated()->json('data');
}

/** Every journal balances, and the ledger as a whole balances. */
function assertLedgerBalanced(): void
{
    $bad = DB::table('journal_lines')->selectRaw('journal_entry_id, SUM(debit) d, SUM(credit) c')
        ->groupBy('journal_entry_id')->havingRaw('SUM(debit) <> SUM(credit)')->count();
    expect($bad)->toBe(0);
}

/** Balance of a system account for one ticket (debit − credit). */
function ticketBalance(int $ticketId, string $systemKey): string
{
    return (string) DB::table('journal_lines as l')->join('accounts as a', 'a.id', '=', 'l.account_id')
        ->where('a.system_key', $systemKey)->where('l.pawn_ticket_id', $ticketId)
        ->selectRaw('COALESCE(SUM(l.debit) - SUM(l.credit), 0) AS b')->value('b');
}

/** A New Ticket scheme: 2% a month, 75% of market value, no charges. Used (and turned on in Feature Control) in every branch unless $branches is given. */
function newScheme(array $terms = [], string $code = 'N2', string $metal = 'gold', ?array $branches = null): App\Domain\Masters\Models\PawnScheme
{
    $scheme = App\Domain\Masters\Models\PawnScheme::create([
        'code' => $code, 'name' => "New {$code}", 'metal' => $metal, 'interest_method' => 'started_month', 'is_active' => true,
    ]);
    App\Domain\Masters\Models\PawnSchemeVersion::create($terms + [
        'scheme_id' => $scheme->id, 'effective_from' => '2026-01-01', 'min_amount' => 0, 'max_amount' => null,
        'max_term_months' => 12, 'max_loan_percent' => 75, 'rate3' => 2, 'postage_charge' => 150,
        'letter_2_days' => 14, 'letter_3_days' => 14, 'forfeit_reminder_days' => 14, 'min_capital_after_part_payment' => 1000,
    ]);

    $branches ??= App\Domain\Core\Models\Branch::pluck('code')->all();
    $scheme->branches()->sync(array_map(fn ($c) => branch($c)->id, $branches));
    foreach ($branches as $code) {
        setNewProcess(true, $code);
    }

    return $scheme;
}

/** Turns New Ticket loans on or off in a branch (Feature Control). */
function setNewProcess(bool $on, string $branch = '001'): void
{
    App\Domain\Core\Models\BranchFeature::updateOrCreate(
        ['branch_id' => branch($branch)->id, 'feature' => 'new_loan_process'], ['enabled' => $on]);
}

function openDay(): void
{
    api_('POST', '/day-opening')->assertOk()->assertJsonPath('data.is_open', true);
}
