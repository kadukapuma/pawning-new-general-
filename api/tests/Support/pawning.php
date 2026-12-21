<?php

/* Shared helpers for pawning feature tests (expects $this->cashier and $this->customer). */

use App\Domain\Core\Models\Branch;
use App\Domain\Masters\Models\ArticleCategory;
use App\Domain\Masters\Models\Karat;
use App\Domain\Masters\Models\PawnScheme;
use App\Domain\Masters\Models\PawnSchemeVersion;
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

/** Opens the day, gives a loan and returns the ticket. Uses the test's gold scheme, or newScheme() when it has none. */
function pawn(int $amount = 40000, int $months = 3, array $items = []): array
{
    openDay();
    $id = api_('POST', '/loans', [
        'customer_id' => test()->customer->id, 'items' => $items ?: [item()], 'scheme_id' => anyScheme()->id,
        'amount' => $amount, 'months' => $months,
    ])->assertCreated()->json('data.id');

    return api_('GET', "/pawn-tickets/{$id}")->assertOk()->json('data');
}

/** The first gold scheme, created when there is none. No schemes are seeded. */
function anyScheme(): PawnScheme
{
    return PawnScheme::where('metal', 'gold')->orderBy('id')->first() ?? newScheme();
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

/** A scheme at 2% a month, 75% of market value, no service charge. Used in every branch unless $branches is given. */
function newScheme(array $terms = [], string $code = 'N2', string $metal = 'gold', ?array $branches = null): PawnScheme
{
    $scheme = PawnScheme::create(['code' => $code, 'name' => "New {$code}", 'metal' => $metal, 'is_active' => true]);
    PawnSchemeVersion::create($terms + [
        'scheme_id' => $scheme->id, 'effective_from' => '2026-01-01', 'min_amount' => 0, 'max_amount' => null,
        'max_term_months' => 12, 'max_loan_percent' => 75, 'rate3' => 2, 'postage_charge' => 150,
        'letter_2_days' => 14, 'letter_3_days' => 14, 'forfeit_reminder_days' => 14, 'min_capital_after_part_payment' => 1000,
    ]);
    $branches ??= Branch::pluck('code')->all();
    $scheme->branches()->sync(array_map(fn ($c) => branch($c)->id, $branches));

    return $scheme;
}

/** Opens today for the working branch. Does nothing when it is already open. */
function openDay(): void
{
    api_('POST', '/day-opening')->assertOk()->assertJsonPath('data.is_open', true);
}

function earlyScheme(): PawnScheme
{
    return newScheme(['rate3' => 4, 'early_rate' => 1, 'early_days' => 7, 'early_months' => 2], 'EARLY');
}
