<?php

use App\Domain\Masters\Models\Karat;
use App\Domain\Masters\Models\PawnSchemeVersion;
use Illuminate\Support\Facades\DB;

function schemeTerms(array $overrides = []): array
{
    $v = anyScheme()->currentVersion;

    return array_merge(collect(PawnSchemeVersion::TERMS)->mapWithKeys(fn ($k) => [$k => $v->{$k}])->all(), $overrides);
}

it('returns all dropdown lookups to any signed-in user', function () {
    newScheme();
    $this->actingAs(userWithRole('valuer'))->withHeaders(spaHeaders())->getJson('/api/v1/lookups')
        ->assertOk()
        ->assertJsonCount(2, 'data.branches')
        ->assertJsonCount(16, 'data.karats')
        ->assertJsonCount(1, 'data.schemes')
        ->assertJsonCount(169, 'data.article_types')
        ->assertJsonPath('data.karats.0.current_rate.pawn_rate_per_8g', '340000.00');
});

it('updates only changed karat rates and keeps history', function () {
    $b4 = Karat::where('code', 'B4')->first();
    $a0 = Karat::where('code', 'A0')->with('currentRate')->first();
    $rate = fn ($k, $pawn) => [
        'karat_id' => $k->id, 'pawn_rate_per_8g' => $pawn, 'assess_rate_per_8g' => 340000,
        'market_rate_per_8g' => 325834, 'sale_rate_per_8g' => 370000,
    ];
    $unchanged = ['karat_id' => $a0->id] + collect($a0->currentRate->only([
        'pawn_rate_per_8g', 'assess_rate_per_8g', 'market_rate_per_8g', 'sale_rate_per_8g',
    ]))->all();

    $this->actingAs(userWithRole('head_office'))->withHeaders(spaHeaders())
        ->postJson('/api/v1/karat-rates', ['rates' => [$rate($b4, 345000), $unchanged]])
        ->assertOk()
        ->assertJsonPath('meta.changed', 1);

    expect(DB::table('karat_rates')->where('karat_id', $b4->id)->count())->toBe(2)
        ->and((float) $b4->fresh()->currentRate->pawn_rate_per_8g)->toBe(345000.0)
        ->and(DB::table('karat_rates')->where('karat_id', $a0->id)->count())->toBe(1);
});

it('forbids cashiers from changing karat rates', function () {
    $this->actingAs(userWithRole('cashier'))->withHeaders(spaHeaders())
        ->postJson('/api/v1/karat-rates', ['rates' => []])->assertForbidden();
});

it('versions scheme terms instead of editing them', function () {
    $scheme = anyScheme();
    $oldVersion = $scheme->currentVersion;

    $this->actingAs(userWithRole('head_office'))->withHeaders(spaHeaders())
        ->postJson("/api/v1/schemes/{$scheme->id}/versions", schemeTerms(['postage_charge' => 175]))
        ->assertCreated()
        ->assertJsonPath('data.postage_charge', '175.00');

    $oldVersion->refresh();
    expect((float) $oldVersion->postage_charge)->toBe(150.0)          // old terms untouched
        ->and($oldVersion->effective_to)->not->toBeNull()
        ->and(PawnSchemeVersion::where('scheme_id', $scheme->id)->count())->toBe(2)
        ->and((float) $scheme->fresh()->currentVersion->postage_charge)->toBe(175.0);
});

it('rejects future-dated scheme changes', function () {
    $scheme = anyScheme();

    $this->actingAs(userWithRole('head_office'))->withHeaders(spaHeaders())
        ->postJson("/api/v1/schemes/{$scheme->id}/versions", schemeTerms(['effective_from' => today()->addDay()->toDateString()]))
        ->assertStatus(422)->assertJsonValidationErrors('effective_from');
});

it('checks scheme terms: amounts in order, a rate and a maximum loan', function (array $change, string $field) {
    $scheme = anyScheme();

    $this->actingAs(userWithRole('head_office'))->withHeaders(spaHeaders())
        ->postJson("/api/v1/schemes/{$scheme->id}/versions", schemeTerms($change))
        ->assertStatus(422)->assertJsonValidationErrors($field);
})->with([
    [['min_amount' => 5000, 'max_amount' => 4000], 'max_amount'],
    [['rate3' => 0], 'rate3'],
    [['max_loan_percent' => null], 'max_loan_percent'],
]);

it('manages categories, article types (auto code) and conditions', function () {
    $admin = userWithRole('head_office');
    $cat = $this->actingAs($admin)->withHeaders(spaHeaders())
        ->postJson('/api/v1/article-categories', ['name' => 'Nose Pin', 'metal' => 'gold'])
        ->assertCreated()->json('data.id');

    $this->actingAs($admin)->withHeaders(spaHeaders())
        ->postJson('/api/v1/article-types', ['category_id' => $cat, 'name' => 'Stone Nose Pin'])
        ->assertCreated()->assertJsonPath('data.code', 'ITM-0171');

    $this->actingAs($admin)->withHeaders(spaHeaders())
        ->postJson('/api/v1/article-types', ['category_id' => $cat, 'name' => 'Stone Nose Pin'])
        ->assertStatus(422)->assertJsonValidationErrors('name');

    $this->actingAs($admin)->withHeaders(spaHeaders())
        ->postJson('/api/v1/article-conditions', ['name' => 'Bent'])->assertCreated();

    $this->actingAs(userWithRole('cashier'))->withHeaders(spaHeaders())
        ->postJson('/api/v1/article-conditions', ['name' => 'Scratched'])->assertForbidden();
});

it('manages banks and their branches', function () {
    $admin = userWithRole('head_office');
    $bank = $this->actingAs($admin)->withHeaders(spaHeaders())
        ->postJson('/api/v1/banks', ['code' => '7083', 'name' => 'Hatton National Bank'])
        ->assertCreated()->json('data.id');

    $this->actingAs($admin)->withHeaders(spaHeaders())
        ->postJson("/api/v1/banks/{$bank}/branches", ['code' => '045', 'name' => 'Balangoda'])->assertCreated();

    $this->actingAs($admin)->withHeaders(spaHeaders())->getJson('/api/v1/banks')
        ->assertOk()->assertJsonPath('data.0.branches.0.name', 'Balangoda');
});

it('validates early terms on their own fields', function (array $terms, string $field) {
    $scheme = anyScheme();
    $this->actingAs(userWithRole('head_office'))->withHeaders(spaHeaders())
        ->postJson("/api/v1/schemes/{$scheme->id}/versions", schemeTerms($terms + ['early_days' => 7, 'early_rate' => 1, 'early_months' => 2]))
        ->assertUnprocessable()->assertJsonValidationErrors($field);
})->with([
    [['early_days' => 28], 'early_days'],
    [['early_days' => -1], 'early_days'],
    [['early_days' => 1.5], 'early_days'],
    [['early_months' => 61], 'early_months'],
    [['early_months' => null], 'early_months'],
    [['early_months' => 0], 'early_months'],
    [['early_rate' => null], 'early_rate'],
    [['early_rate' => 0], 'early_rate'],
    [['early_rate' => 2], 'early_rate'],
    [['early_rate' => 3], 'early_rate'],
    [['early_rate' => 1.99999], 'early_rate'],
]);

it('stores optional early terms and clears them when disabled', function () {
    $scheme = anyScheme();
    $this->actingAs(userWithRole('head_office'))->withHeaders(spaHeaders());
    $url = "/api/v1/schemes/{$scheme->id}/versions";
    $terms = ['early_days' => 27, 'early_months' => 60, 'early_rate' => '1.2345'];
    $this->postJson($url, schemeTerms($terms))->assertCreated()->assertJsonFragment($terms);
    foreach ([null, 0] as $days) {
        $this->postJson($url, schemeTerms(['early_days' => $days] + $terms))->assertCreated()
            ->assertJsonFragment(['early_days' => 0, 'early_months' => 0, 'early_rate' => '0.0000']);
    }
});

it('validates each early month separately', function (array $change, string $field) {
    $scheme = anyScheme();
    $rows = [['month' => 1, 'days' => 7, 'rate' => 1], $change + ['month' => 2, 'days' => 5, 'rate' => 1.5]];
    $this->actingAs(userWithRole('head_office'))->withHeaders(spaHeaders())
        ->postJson("/api/v1/schemes/{$scheme->id}/versions", schemeTerms(['early_rates' => $rows]))
        ->assertUnprocessable()->assertJsonValidationErrors("early_rates.1.$field");
})->with([
    [['month' => 1], 'month'],
    [['month' => 61], 'month'],
    [['days' => 0], 'days'],
    [['days' => 28], 'days'],
    [['days' => 1.5], 'days'],
    [['rate' => null], 'rate'],
    [['rate' => 0], 'rate'],
    [['rate' => 2], 'rate'],
    [['rate' => 3], 'rate'],
]);

it('orders monthly rates and can remove all rows on a later version', function () {
    $scheme = anyScheme();
    $this->actingAs(userWithRole('head_office'))->withHeaders(spaHeaders());
    $url = "/api/v1/schemes/{$scheme->id}/versions";
    $rows = [['month' => 3, 'days' => 5, 'rate' => '1.2345'], ['month' => 1, 'days' => 3, 'rate' => 1]];
    $this->postJson($url, schemeTerms(['early_rates' => $rows]))->assertCreated()
        ->assertJsonPath('data.early_rates.0.month', 1)->assertJsonPath('data.early_rates.1.rate', '1.2345');
    $old = $scheme->fresh()->currentVersion;
    $this->postJson($url, schemeTerms(['early_rates' => []]))->assertCreated();
    expect($old->fresh()->hasEarlyRate('5000'))->toBeTrue()->and($scheme->fresh()->currentVersion->hasEarlyRate('5000'))->toBeFalse();
});

it('rejects invalid thresholds and early rates above the lowest monthly rate', function (array $rows, string $field) {
    $scheme = anyScheme();
    $terms = schemeTerms(['rate3' => 5, 'min_amount' => 100, 'max_amount' => 30000, 'amount_rates' => $rows,
        'early_rates' => [['month' => 1, 'days' => 4, 'rate' => 1]]]);
    $this->actingAs(userWithRole('head_office'))->withHeaders(spaHeaders())
        ->postJson("/api/v1/schemes/{$scheme->id}/versions", $terms)
        ->assertUnprocessable()->assertJsonValidationErrors($field);
    expect($scheme->versions()->count())->toBe(1);
})->with([
    [[['from' => 100, 'rate' => 4]], 'amount_rates.0.from'],
    [[['from' => 30001, 'rate' => 4]], 'amount_rates.0.from'],
    [[['from' => '500.001', 'rate' => 4]], 'amount_rates.0.from'],
    [[['from' => 200, 'rate' => 4], ['from' => 200, 'rate' => 3]], 'amount_rates.1.from'],
    [[['from' => 500, 'rate' => 4], ['from' => 400, 'rate' => 3]], 'amount_rates.1.from'],
    [[['from' => 200, 'rate' => 0]], 'amount_rates.0.rate'],
    [[['from' => 200, 'rate' => 101]], 'amount_rates.0.rate'],
    [[['from' => 200, 'rate' => 1]], 'early_rates.0.rate'],
]);

it('versions amount thresholds with exact inclusive bounds and can return to one rate', function () {
    $scheme = anyScheme();
    $this->actingAs(userWithRole('head_office'))->withHeaders(spaHeaders());
    $url = "/api/v1/schemes/{$scheme->id}/versions";
    $this->postJson($url, schemeTerms(['max_amount' => 30000, 'amount_rates' => [
        ['from' => '9999.95', 'rate' => '3.1256'], ['from' => 25000, 'rate' => 4],
    ]]))->assertCreated()->assertJsonPath('data.amount_rates.1.from', '25000.00');
    $v = $scheme->fresh()->currentVersion;
    expect($v->rateRange('9999.94')['rate'])->toBe('2.0000')
        ->and($v->rateRange('9999.95'))->toBe(['from' => '9999.95', 'to' => '24999.99', 'rate' => '3.1256'])
        ->and($v->rateRange('30000')['rate'])->toBe('4.0000')
        ->and($v->rateRange('30000.01'))->toBeNull();
    $this->postJson($url, schemeTerms(['amount_rates' => []]))->assertCreated();
    expect($v->fresh()->rateRange('25000')['rate'])->toBe('4.0000')
        ->and($scheme->fresh()->currentVersion->rateRange('25000')['rate'])->toBe('2.0000');
});

it('checks the early rates of each loan type against its own monthly rate', function (array $first, array $second, ?string $field) {
    $scheme = anyScheme();
    $response = $this->actingAs(userWithRole('head_office'))->withHeaders(spaHeaders())
        ->postJson("/api/v1/schemes/{$scheme->id}/versions", schemeTerms([
            'rate3' => 4, 'early_rates' => $first, 'amount_rates' => [['from' => 10000, 'rate' => 5, 'early_rates' => $second]],
        ]));
    if ($field) {
        $response->assertUnprocessable()->assertJsonValidationErrors($field);

        return;
    }
    $response->assertCreated();
    $v = $scheme->fresh()->currentVersion;
    expect(array_column($v->earlyRatesFor('9999.99'), 'rate'))->toBe(['1.0000'])
        ->and(array_column($v->earlyRatesFor('10000'), 'rate'))->toBe(array_map(fn ($r) => number_format($r['rate'], 4), $second))
        ->and($v->hasEarlyRate('10000'))->toBe($second !== []);
})->with(function () {
    $row = fn ($rate, $month = 1, $days = 7) => ['month' => $month, 'days' => $days, 'rate' => $rate];

    return [
        'above the smaller rate' => [[$row(1)], [$row(4.5)], null],
        'same month in both types' => [[$row(1)], [$row(2)], null],
        'off for one type' => [[$row(1)], [], null],
        'first type too high' => [[$row(4.5)], [$row(1)], 'early_rates.0.rate'],
        'second type too high' => [[$row(1)], [$row(5)], 'amount_rates.0.early_rates.0.rate'],
        'zero rate' => [[$row(1)], [$row(0)], 'amount_rates.0.early_rates.0.rate'],
        'repeated month' => [[$row(1)], [$row(1), $row(2)], 'amount_rates.0.early_rates.1.month'],
        'too many days' => [[$row(1)], [$row(1, 1, 28)], 'amount_rates.0.early_rates.0.days'],
        'month out of range' => [[$row(1)], [$row(1, 61)], 'amount_rates.0.early_rates.0.month'],
    ];
});

it('saves independent letter settings without creating loan terms', function () {
    $admin = userWithRole('head_office');
    $values = ['postage_charge' => '125.50', 'letter_2_days' => 7, 'letter_3_days' => 10, 'forfeit_reminder_days' => 15];
    api_('GET', '/letter-settings', [], $admin)->assertOk()->assertJsonPath('data.0.saved', false);
    api_('PUT', '/letter-settings/gold', $values, $admin)->assertOk();
    api_('GET', '/letter-settings', [], $admin)->assertOk()
        ->assertJsonPath('data.0.postage_charge', '125.50')->assertJsonPath('data.1.saved', false);
    expect(PawnSchemeVersion::count())->toBe(0);

    $gold = newScheme()->currentVersion->load('scheme');
    $silver = newScheme([], 'SILVER', 'silver')->currentVersion->load('scheme');
    api_('PUT', '/letter-settings/silver', ['letter_2_days' => 30, 'postage_charge' => 50] + $values, $admin)->assertOk();
    $preview = app(\App\Domain\Pawning\Services\LoanPreview::class);
    expect($preview->make($gold, '10000', 3)['letters'])->toBe([7, 10, 15])
        ->and($preview->make($silver, '10000', 3)['letters'])->toBe([30, 10, 15])
        ->and($preview->make($silver, '10000', 3)['postage_charge'])->toBe('50.00')
        ->and($silver->fresh()->getAttributes())->toBe($silver->getAttributes())
        ->and(PawnSchemeVersion::count())->toBe(2);
});

it('restricts letter settings and validates days and postage', function () {
    $valuer = userWithRole('valuer');
    api_('GET', '/letter-settings', [], $valuer)->assertForbidden();
    api_('PUT', '/letter-settings/gold', [], $valuer)->assertForbidden();
    api_('PUT', '/letter-settings/gold', [
        'postage_charge' => '1.234', 'letter_2_days' => -1, 'letter_3_days' => 1.5, 'forfeit_reminder_days' => 3651,
    ], userWithRole('head_office'))->assertUnprocessable()
        ->assertJsonValidationErrors(['postage_charge', 'letter_2_days', 'letter_3_days', 'forfeit_reminder_days']);
});
