<?php

use App\Domain\Customers\Models\Customer;
use App\Domain\Masters\Models\Karat;
use App\Domain\Masters\Models\KaratRate;
use App\Domain\Pawning\Models\PawnTicket;
use App\Domain\Pawning\Models\PawnTransaction;
use Carbon\Carbon;
use Illuminate\Support\Facades\DB;

/*
 * The agreed example: a gold chain pawned on 10 January for Rs. 100,000 at 2%
 * a month. On 15 February 2 months are due.
 */

beforeEach(function () {
    Carbon::setTestNow('2027-01-10 10:00:00');
    $this->cashier = userWithRole('branch_manager');
    $this->approver = userWithRole('branch_manager');
    $this->customer = Customer::create([
        'branch_id' => branch()->id, 'code' => 'C001TEST', 'first_name' => 'Nimal', 'last_name' => 'Perera',
        'nic' => '901234567V', 'address_line1' => 'No 5', 'phone1' => '0771234567',
    ]);
    marketRate(200000);               // 8 g = Rs. 200,000 market, so the maximum is 150,000
    $this->scheme = newScheme();
    openDay();
});

afterEach(fn () => Carbon::setTestNow());

function marketRate(int $rate): void
{
    $karat = Karat::where('code', 'B4')->first();
    KaratRate::create(['karat_id' => $karat->id, 'effective_from' => now(), 'pawn_rate_per_8g' => 340000,
        'assess_rate_per_8g' => 340000, 'market_rate_per_8g' => $rate, 'sale_rate_per_8g' => $rate]);
}

function loanBody(array $o = []): array
{
    return $o + ['customer_id' => test()->customer->id, 'items' => [item()], 'scheme_id' => test()->scheme->id, 'amount' => 100000, 'months' => 6];
}

function loan(array $o = []): PawnTicket
{
    return PawnTicket::findOrFail(api_('POST', '/loans', loanBody($o))->assertCreated()->json('data.id'));
}

function moveTo(string $date): void
{
    Carbon::setTestNow("{$date} 10:00:00");
    openDay();
}

/** Ticket columns a reversal has to restore. */
function state(PawnTicket $t): array
{
    return collect($t->fresh()->getAttributes())->except(['updated_at', 'updated_by'])->all() + ['items' => $t->items()->pluck('status')->all()];
}

it('issues a loan on the chosen scheme', function () {
    $q = api_('POST', '/loans/quote', ['items' => [item()], 'scheme_id' => $this->scheme->id, 'amount' => 160000])->assertOk()->json('data');
    expect($q['max_loan'])->toBe('150000.00')->and($q['approval_reasons'])->toHaveCount(1);

    $t = loan();
    expect($t->maturity_date->toDateString())->toBe('2027-07-10')
        ->and(ticketBalance($t->id, 'cash'))->toBe('-100000.00');
    assertLedgerBalanced();
});

it('redeems the example for 104,000', function () {
    $t = loan();
    moveTo('2027-02-15');

    $q = api_('GET', "/loans/{$t->id}/redemption/quote")->assertOk()->json('data');
    expect($q['totals']['interest'])->toBe('4000.00')->and($q['totals']['payable'])->toBe('104000.00')
        ->and($q['statement']['months_due'])->toBe(2);

    api_('POST', "/loans/{$t->id}/redemption")->assertCreated()->assertJsonMissingPath('data.before_snapshot');
    expect($t->fresh()->status)->toBe('redeemed')
        ->and((string) $t->fresh()->principal_current)->toBe('0.00')
        ->and($t->items()->pluck('status')->all())->toBe(['redeemed'])
        ->and(ticketBalance($t->id, 'pawn_loans_receivable'))->toBe('0.00');
    assertLedgerBalanced();
});

it('renews the example: collects 24,000 and opens a linked 80,000 loan paid to 10 March', function () {
    $old = loan();
    moveTo('2027-02-15');
    $body = ['scheme_id' => $this->scheme->id, 'principal_payment' => 20000, 'months' => 6];

    expect(api_('GET', "/loans/{$old->id}/renewal/quote?".http_build_query($body))->assertOk()->json('data.to_collect'))->toBe('24000.00');
    api_('POST', "/loans/{$old->id}/renewal", $body)->assertCreated()->assertJsonPath('data.cash_received', '24000.00');

    $new = PawnTicket::where('renewed_from_id', $old->id)->firstOrFail();
    expect($old->fresh()->status)->toBe('renewed')
        ->and((string) $old->fresh()->principal_current)->toBe('0.00')
        ->and($new->receipt_no)->not->toBe($old->receipt_no)
        ->and((string) $new->principal_current)->toBe('80000.00')
        ->and($new->maturity_date->toDateString())->toBe('2027-08-15')
        ->and(ticketBalance($old->id, 'pawn_loans_receivable'))->toBe('0.00')
        ->and(ticketBalance($new->id, 'pawn_loans_receivable'))->toBe('80000.00')
        ->and(ticketBalance($old->id, 'cash'))->toBe('-76000.00');
    assertLedgerBalanced();

    $owed = fn (string $d) => api_('GET', "/pawn-tickets/{$new->id}/statement?date={$d}")->json('data.interest');
    expect($owed('2027-03-10'))->toBe('0.00')->and($owed('2027-03-11'))->toBe('1600.00');

    api_('GET', "/pawn-tickets/{$old->id}")->assertJsonPath('data.renewed_to.receipt_no', $new->receipt_no);
    api_('GET', "/pawn-tickets/{$new->id}")->assertJsonPath('data.renewed_from.receipt_no', $old->receipt_no);
});

it('takes a payment without changing the receipt or due date', function () {
    $t = loan();
    moveTo('2027-02-15');

    api_('POST', "/loans/{$t->id}/payment", ['amount' => 104000])->assertStatus(422)->assertJsonValidationErrors('amount');
    api_('POST', "/loans/{$t->id}/payment", ['amount' => 4000])->assertCreated();
    expect((string) $t->fresh()->principal_current)->toBe('100000.00');

    // Same month again: no interest, all of it repays the loan.
    api_('POST', "/loans/{$t->id}/payment", ['amount' => 10000])->assertCreated();
    $f = $t->fresh();
    expect((string) $f->principal_current)->toBe('90000.00')
        ->and($f->receipt_no)->toBe($t->receipt_no)
        ->and($f->maturity_date->toDateString())->toBe('2027-07-10')
        ->and(ticketBalance($t->id, 'interest_income'))->toBe('-4000.00');
    assertLedgerBalanced();
});

it('sends loans above the maximum for approval by someone else before any money moves', function () {
    $id = api_('POST', '/loans', loanBody(['amount' => 160000]))->assertStatus(202)->json('data.approval.id');
    expect(PawnTicket::count())->toBe(0)->and(DB::table('journal_entries')->count())->toBe(0);

    api_('POST', "/loan-approvals/{$id}/complete")->assertStatus(422);
    api_('POST', "/loan-approvals/{$id}/approve")->assertStatus(422)->assertJsonPath('errors.approval.0', 'You cannot approve a loan you requested.');
    api_('POST', "/loan-approvals/{$id}/approve", [], userWithRole('cashier'))->assertForbidden();
    api_('POST', "/loan-approvals/{$id}/approve", [], $this->approver)->assertOk();

    $ticketId = api_('POST', "/loan-approvals/{$id}/complete")->assertCreated()->json('data.ticket_id');
    expect((string) PawnTicket::find($ticketId)->principal_current)->toBe('160000.00');
    api_('POST', "/loan-approvals/{$id}/complete")->assertStatus(422);
    api_('GET', '/loan-approvals')->assertOk()->assertJsonPath('data.0.status', 'completed');
    assertLedgerBalanced();
});

it('applies personal limits, expires requests overnight and stops when rates drop', function () {
    $this->cashier->update(['loan_limit' => 50000]);
    $first = api_('POST', '/loans', loanBody())->assertStatus(202)->json('data.approval.id');
    api_('POST', "/loan-approvals/{$first}/approve", [], $this->approver)->assertOk();

    marketRate(150000);
    api_('POST', "/loan-approvals/{$first}/complete")->assertStatus(422)->assertJsonValidationErrors('approval');

    $second = api_('POST', '/loans', loanBody())->assertStatus(202)->json('data.approval.id');
    moveTo('2027-01-11');
    api_('POST', "/loan-approvals/{$second}/approve", [], $this->approver)->assertStatus(422);
    api_('GET', '/loan-approvals')->assertJsonPath('data.0.status', 'expired');
});

it('needs approval to renew when the gold price has fallen', function () {
    $t = loan();
    moveTo('2027-02-15');
    marketRate(100000);               // maximum now 75,000
    $body = ['scheme_id' => $this->scheme->id, 'principal_payment' => 20000, 'months' => 6];

    $id = api_('POST', "/loans/{$t->id}/renewal", $body)->assertStatus(202)->json('data.approval.id');
    expect($t->fresh()->status)->toBe('active');
    api_('POST', "/loan-approvals/{$id}/approve", [], $this->approver)->assertOk();
    $new = api_('POST', "/loan-approvals/{$id}/complete")->assertCreated()->json('data.ticket_id');
    expect(PawnTicket::find($new)->renewed_from_id)->toBe($t->id);
    assertLedgerBalanced();
});

it('needs an open day', function () {
    $t = loan();
    Carbon::setTestNow('2027-02-15 10:00:00');

    foreach ([['/loans', loanBody()], ["/loans/{$t->id}/payment", ['amount' => 4000]], ["/loans/{$t->id}/redemption", []],
        ["/loans/{$t->id}/reverse", ['reason' => 'x']]] as [$url, $body]) {
        api_('POST', $url, $body)->assertStatus(422)->assertJsonValidationErrors('day');
    }
    api_('POST', '/day-opening', [], userWithRole('cashier'))->assertForbidden();
});

it('reverses each kind of transaction back to the exact earlier state', function () {
    $t = loan();
    moveTo('2027-02-15');
    $start = state($t);
    $undo = fn (int $id) => api_('POST', "/loans/{$id}/reverse", ['reason' => 'Mistake'])->assertOk();

    api_('POST', "/loans/{$t->id}/payment", ['amount' => 14000])->assertCreated();
    $undo($t->id);
    expect(state($t))->toBe($start);

    api_('POST', "/loans/{$t->id}/redemption", ['cash_received' => 104002])->assertCreated();   // with Rs. 2 rounding
    $undo($t->id);
    expect(state($t))->toBe($start);

    api_('POST', "/loans/{$t->id}/renewal", ['scheme_id' => $this->scheme->id, 'principal_payment' => 20000, 'months' => 6])->assertCreated();
    $new = PawnTicket::where('renewed_from_id', $t->id)->firstOrFail();
    $undo($new->id);
    expect(state($t))->toBe($start)->and($new->fresh()->status)->toBe('cancelled')
        ->and(ticketBalance($new->id, 'pawn_loans_receivable'))->toBe('0.00');

    // A renewal can be done again after it was reversed.
    api_('POST', "/loans/{$t->id}/renewal", ['scheme_id' => $this->scheme->id, 'months' => 6])->assertCreated();
    $undo($t->id);

    $undo($t->id);                    // and finally the loan itself
    expect($t->fresh()->status)->toBe('cancelled')->and(ticketBalance($t->id, 'cash'))->toBe('0.00');
    api_('POST', "/loans/{$t->id}/reverse", ['reason' => 'x'])->assertStatus(422);
    assertLedgerBalanced();

    // Both entries stay in the history, but reports leave them out.
    expect(DB::table('pawn_transactions')->where('pawn_ticket_id', $t->id)->where('type', 'reversal')->count())->toBe(6);
    api_('GET', '/reports/redemptions?from=2027-01-01&to=2027-12-31')->assertOk()->assertJsonCount(0, 'data.rows');
    api_('POST', "/loans/{$t->id}/reverse", ['reason' => 'x'], userWithRole('cashier'))->assertForbidden();
});

it('takes interest and charges first and the rest off the loan when renewing', function () {
    $scheme = newScheme(['rate3' => 5, 'service_charge' => 40, 'stamp_duty' => 10], 'SPLIT');
    $t = loan(['scheme_id' => $scheme->id, 'amount' => 10000]);
    $body = fn ($more) => $more + ['scheme_id' => $scheme->id, 'months' => 3];
    $quote = fn ($more) => api_('GET', "/loans/{$t->id}/renewal/quote?".http_build_query($body($more)))->assertOk()->json('data');
    $split = fn ($q) => [$q['due'], $q['principal_payment'], $q['to_collect'], $q['new_principal']];
    $url = "/loans/{$t->id}/renewal";

    // 5% of 10,000 = 500 interest, plus 50 charges.
    expect($split($quote([])))->toBe(['550.00', '0.00', '550.00', '10000.00'])
        ->and($split($quote(['amount' => 550])))->toBe(['550.00', '0.00', '550.00', '10000.00'])
        ->and($split($quote(['amount' => 3000.50])))->toBe(['550.00', '2450.50', '3000.50', '7549.50'])
        ->and($split($quote(['amount' => 3000, 'discount' => 100])))->toBe(['450.00', '2550.00', '3000.00', '7450.00']);

    api_('POST', $url, $body(['amount' => 549.99]))->assertUnprocessable()->assertJsonValidationErrors('amount');
    api_('POST', $url, $body(['amount' => 10550]))->assertUnprocessable()->assertJsonValidationErrors('amount');
    api_('POST', $url, $body(['amount' => 9600]))->assertUnprocessable()->assertJsonValidationErrors('amount'); // leaves under the minimum
    api_('POST', $url, $body(['amount' => 3000, 'principal_payment' => 1000]))->assertUnprocessable()->assertJsonValidationErrors('amount');

    api_('POST', $url, $body(['amount' => 3000]))->assertCreated()
        ->assertJsonPath('data.cash_received', '3000.00')->assertJsonPath('data.interest_paid', '500.00')
        ->assertJsonPath('data.principal_paid', '2450.00')->assertJsonPath('data.principal_after', '7550.00');
    assertLedgerBalanced();
    expect(PawnTicket::where('renewed_from_id', $t->id)->firstOrFail()->principal_original)->toBe('7550.00');
});

it('keeps the split of an approved renewal', function () {
    $t = loan(['amount' => 100000]);
    moveTo('2027-02-15');
    marketRate(100000);               // maximum now 75,000; 4,000 interest is due
    $res = api_('POST', "/loans/{$t->id}/renewal", ['scheme_id' => $this->scheme->id, 'amount' => 24000, 'months' => 3])->assertStatus(202);
    $id = $res->json('data.approval.id');
    api_('POST', "/loan-approvals/{$id}/approve", [], $this->approver)->assertOk();
    api_('POST', "/loan-approvals/{$id}/complete")->assertCreated();
    expect(PawnTicket::where('renewed_from_id', $t->id)->firstOrFail()->principal_original)->toBe('80000.00');
    assertLedgerBalanced();
});

it('lists every receipt of a renewed loan, without reversed renewals', function () {
    $history = fn ($t) => api_('GET', "/pawn-tickets/{$t->id}")->assertOk()->json('data.renewals');
    $child = fn ($t) => PawnTicket::where('renewed_from_id', $t->id)->firstOrFail();
    $renew = fn ($t, $paid) => api_('POST', "/loans/{$t->id}/renewal", ['scheme_id' => $this->scheme->id, 'principal_payment' => $paid, 'months' => 6])->assertCreated();

    $first = loan(['amount' => 100000]);
    expect($history($first))->toBe([]);
    $renew($first, 20000);
    $second = $child($first);
    moveTo('2027-02-20');
    $renew($second, 5000);
    $third = $child($second);

    $rows = $history($second);
    expect(array_column($rows, 'id'))->toBe([$first->id, $second->id, $third->id])
        ->and(array_column($rows, 'principal'))->toBe(['100000.00', '80000.00', '75000.00'])
        ->and(array_column($rows, 'status'))->toBe(['renewed', 'renewed', 'active'])
        ->and($rows[0]['renewal']['principal_paid'])->toBe('20000.00')
        ->and($rows[1]['renewal']['date'])->toBe('2027-02-20')
        ->and($rows[1]['renewal']['cash_received'])->toBe(PawnTransaction::where('pawn_ticket_id', $second->id)->where('type', 'renewal')->value('cash_received'))
        ->and($rows[2]['renewal'])->toBeNull()
        ->and($history($first))->toBe($rows)
        ->and($history($third))->toBe($rows);

    api_('POST', "/loans/{$third->id}/reverse", ['reason' => 'Mistake'])->assertOk();
    $rows = $history($second);
    expect(array_column($rows, 'id'))->toBe([$first->id, $second->id])
        ->and($rows[1]['renewal'])->toBeNull()
        ->and($history($third))->toBe($rows);
});

it('refuses to reverse a renewal once the new loan has moved on', function () {
    $t = loan();
    moveTo('2027-02-15');
    api_('POST', "/loans/{$t->id}/renewal", ['scheme_id' => $this->scheme->id, 'months' => 1])->assertCreated();
    $new = PawnTicket::where('renewed_from_id', $t->id)->firstOrFail();
    api_('POST', "/loans/{$new->id}/payment", ['amount' => 5000])->assertCreated();

    api_('POST', "/loans/{$t->id}/reverse", ['reason' => 'x'])->assertStatus(422)->assertJsonValidationErrors('ticket');
});

it('charges letter postage once and refuses to reverse past a letter', function () {
    $t = loan(['months' => 1]);
    moveTo('2027-02-15');
    api_('POST', '/arrears/letters/issue', ['letter_no' => 1, 'ticket_ids' => [$t->id]])->assertSuccessful();
    expect(api_('GET', "/pawn-tickets/{$t->id}")->json('data.statement.letter_charge'))->toBe('150.00');
    api_('POST', "/loans/{$t->id}/reverse", ['reason' => 'x'])->assertStatus(422);

    api_('POST', "/loans/{$t->id}/payment", ['amount' => 4150])->assertCreated();
    expect(api_('GET', "/pawn-tickets/{$t->id}")->json('data.statement.redemption_total'))->toBe('100000.00');
});

it('checks the chosen scheme', function () {
    $silver = newScheme([], 'NS', 'silver');
    $small = newScheme(['max_amount' => 50000], 'NSM');

    foreach ([$silver->id, $small->id] as $id) {
        api_('POST', '/loans', loanBody(['scheme_id' => $id]))->assertStatus(422)->assertJsonValidationErrors('scheme_id');
    }
});

it('creates schemes that may overlap but need branches, a rate and a maximum', function () {
    $terms = collect(\App\Domain\Masters\Models\PawnSchemeVersion::TERMS)->mapWithKeys(fn ($k) => [$k => 0])->all();
    $body = ['amount_rates' => [], 'early_rates' => [], 'code' => 'FM', 'name' => 'Full months', 'metal' => 'gold',
        'max_term_months' => 12, 'max_amount' => null, 'max_loan_percent' => 75, 'rate3' => 2] + $terms;
    $admin = userWithRole('super_admin');

    api_('POST', '/schemes', $body, $admin)->assertStatus(422)->assertJsonValidationErrors('branch_ids');
    $body['branch_ids'] = [branch('001')->id];
    api_('POST', '/schemes', ['rate3' => 0] + $body, $admin)->assertStatus(422)->assertJsonValidationErrors('rate3');
    api_('POST', '/schemes', collect($body)->except('max_loan_percent')->all(), $admin)->assertStatus(422)->assertJsonValidationErrors('max_loan_percent');
    api_('POST', '/schemes', $body, $admin)->assertSuccessful()->assertJsonPath('data.current_version.max_loan_percent', '75.0000')
        ->assertJsonPath('data.branches.0.code', '001');
});

it('only gives loans on schemes used in the branch, and logs branch changes', function () {
    $second = userWithRole('branch_manager', '002');
    $admin = userWithRole('super_admin');
    $url = "/schemes/{$this->scheme->id}";

    api_('PUT', $url, ['branch_ids' => []], $admin)->assertStatus(422)->assertJsonValidationErrors('branch_ids');
    api_('PUT', $url, ['branch_ids' => [branch('001')->id]], $admin)->assertOk()->assertJsonPath('data.branches.0.code', '001');
    expect(DB::table('audit_logs')->where('event', 'branches_changed')->count())->toBe(1);

    api_('POST', '/day-opening', [], $second)->assertOk();
    api_('POST', '/loans', loanBody(), $second)->assertStatus(422)->assertJsonValidationErrors('scheme_id');
});

it('always lets an open loan renew on its own scheme, but not on another unavailable one', function () {
    $t = loan();
    $other = newScheme([], 'N3', 'gold', ['002']);
    $this->scheme->update(['is_active' => false]);
    $this->scheme->branches()->detach();

    moveTo('2027-02-15');
    api_('GET', "/pawn-tickets/{$t->id}")->assertJsonPath('data.scheme.current_version.max_loan_percent', '75.0000');
    $body = ['months' => 6, 'principal_payment' => 20000];
    api_('POST', "/loans/{$t->id}/renewal", ['scheme_id' => $other->id] + $body)->assertStatus(422)->assertJsonValidationErrors('scheme_id');
    api_('POST', '/loans', loanBody())->assertStatus(422)->assertJsonValidationErrors('scheme_id');
    api_('POST', "/loans/{$t->id}/renewal", ['scheme_id' => $this->scheme->id] + $body)->assertCreated()->assertJsonPath('data.cash_received', '24000.00');
    assertLedgerBalanced();
});

it('previews a loan month by month', function () {
    $p = api_('POST', '/loans/quote', ['items' => [item()], 'scheme_id' => $this->scheme->id, 'amount' => 100000, 'months' => 3])->assertOk()->json('data.preview');
    expect($p['monthly_interest'])->toBe('2000.00')->and($p['monthly_rate'])->toBe('2.0000')
        ->and($p['due_date'])->toBe('2027-04-10')
        ->and(array_column($p['schedule'], 'date'))->toBe(['2027-02-10', '2027-03-10', '2027-04-10'])
        ->and(array_column($p['schedule'], 'total'))->toBe(['102000.00', '104000.00', '106000.00']);
});

it('redeems at the frozen early or full rate', function (string $date, string $interest, string $cash) {
    $scheme = earlyScheme();
    $t = loan(['scheme_id' => $scheme->id, 'amount' => 10000]);
    assertLedgerBalanced();
    $terms = $this->scheme->currentVersion->only(\App\Domain\Masters\Models\PawnSchemeVersion::TERMS);
    api_('POST', "/schemes/{$scheme->id}/versions", ['rate3' => 6] + $terms, userWithRole('head_office'))->assertCreated();
    moveTo($date);
    api_('GET', "/loans/{$t->id}/redemption/quote")->assertOk()
        ->assertJsonPath('data.statement.interest', $interest)
        ->assertJsonPath('data.statement.early_applied', $date === '2027-01-17')
        ->assertJsonPath('data.statement.early_until', $date === '2027-01-17' ? $date : null);
    api_('POST', "/loans/{$t->id}/redemption")->assertCreated()->assertJsonPath('data.cash_received', $cash);
    assertLedgerBalanced();
})->with([
    ['2027-01-17', '100.00', '10100.00'],
    ['2027-01-18', '400.00', '10400.00'],
    ['2027-03-11', '1200.00', '11200.00'],
]);

it('restarts the early window after a partial renewal', function (string $date, string $cash, string $last, string $next) {
    $scheme = earlyScheme();
    $old = loan(['scheme_id' => $scheme->id, 'amount' => 10000]);
    assertLedgerBalanced();
    moveTo($date);
    $body = ['scheme_id' => $scheme->id, 'principal_payment' => 2000, 'months' => 6];
    api_('GET', "/loans/{$old->id}/renewal/quote?".http_build_query($body))->assertOk()
        ->assertJsonPath('data.interest_restarts', true)->assertJsonPath('data.to_collect', $cash);
    api_('POST', "/loans/{$old->id}/renewal", $body)->assertCreated()->assertJsonPath('data.cash_received', $cash);
    assertLedgerBalanced();
    $new = PawnTicket::where('renewed_from_id', $old->id)->firstOrFail();
    expect($new->cycle_start_date->toDateString())->toBe($date)
        ->and($new->interest_months_paid)->toBe(0)
        ->and((string) $new->principal_current)->toBe('8000.00');
    $owed = fn (string $day) => api_('GET', "/pawn-tickets/{$new->id}/statement?date={$day}")->assertOk()->json('data.interest');
    expect($owed($last))->toBe('80.00')->and($owed($next))->toBe('320.00');
    if ($date === '2027-01-15') {
        expect($owed('2027-02-15'))->toBe('320.00')->and($owed('2027-02-22'))->toBe('400.00');
    }
    api_('POST', "/loans/{$new->id}/redemption")->assertCreated()->assertJsonPath('data.cash_received', '8080.00');
    assertLedgerBalanced();
})->with([
    ['2027-01-15', '2100.00', '2027-01-22', '2027-01-23'],
    ['2027-01-25', '2400.00', '2027-02-01', '2027-02-02'],
]);

it('uses the old terms when switching schemes and restores them on reversal', function (bool $fromEarly) {
    $early = earlyScheme();
    $old = loan(['scheme_id' => $fromEarly ? $early->id : $this->scheme->id]);
    assertLedgerBalanced();
    $before = state($old);
    moveTo('2027-01-15');
    $body = ['scheme_id' => $fromEarly ? $this->scheme->id : $early->id, 'months' => 3];
    api_('GET', "/loans/{$old->id}/renewal/quote?".http_build_query($body))->assertOk()
        ->assertJsonPath('data.interest_restarts', $fromEarly);
    api_('POST', "/loans/{$old->id}/renewal", $body)->assertCreated();
    assertLedgerBalanced();
    $new = PawnTicket::where('renewed_from_id', $old->id)->firstOrFail();
    expect($new->cycle_start_date->toDateString())->toBe($fromEarly ? '2027-01-15' : '2027-01-10')
        ->and($new->interest_months_paid)->toBe($fromEarly ? 0 : 1);
    api_('POST', "/loans/{$new->id}/reverse", ['reason' => 'Mistake'])->assertOk();
    expect(state($old))->toBe($before)->and($new->fresh()->status)->toBe('cancelled');
    assertLedgerBalanced();
})->with([true, false]);

it('requires renewal even after the early months and respects blocks', function () {
    $early = loan(['scheme_id' => earlyScheme()->id]);
    $regular = loan();
    assertLedgerBalanced();
    moveTo('2027-03-20');
    foreach ([$early, $regular] as $t) {
        api_('PUT', "/pawn-tickets/{$t->id}/block", ['blocked' => true, 'reason' => 'Check identity'])->assertOk();
    }
    api_('GET', "/loans/{$early->id}/renewal/quote")->assertUnprocessable()->assertJsonValidationErrors('ticket');
    api_('GET', "/loans/{$early->id}/payment/quote?amount=15000")->assertOk()->assertJsonPath('data.renewal_required', true);
    api_('POST', "/loans/{$early->id}/payment", ['amount' => 15000])->assertUnprocessable()->assertSee('Renew');
    api_('POST', "/loans/{$regular->id}/payment", ['amount' => 15000])->assertCreated();
    assertLedgerBalanced();
});

it('previews early cutoffs and only marks the final month end due', function () {
    $p = api_('POST', '/loans/quote', ['items' => [item()], 'scheme_id' => earlyScheme()->id, 'amount' => 10000, 'months' => 3])
        ->assertOk()->json('data.preview');
    expect($p['early_interest'])->toBe('100.00')->and($p['early_rate'])->toBe('1.0000')
        ->and($p['early_days'])->toBe(7)->and($p['early_months'])->toBe(2)
        ->and(array_column($p['schedule'], 'date'))->toBe(['2027-01-17', '2027-02-10', '2027-02-17', '2027-03-10', '2027-04-10'])
        ->and(array_column($p['schedule'], 'interest'))->toBe(['100.00', '400.00', '500.00', '800.00', '1200.00'])
        ->and(array_column($p['schedule'], 'early_applied'))->toBe([true, false, true, false, false])
        ->and(array_column($p['schedule'], 'is_due_date'))->toBe([false, false, false, false, true]);
});

it('quotes configured months independently and restarts with month one after renewal', function () {
    $rates = [
        ['month' => 1, 'days' => 7, 'rate' => '1'],
        ['month' => 2, 'days' => 4, 'rate' => '2'],
        ['month' => 3, 'days' => 9, 'rate' => '1.5'],
    ];
    $terms = $this->scheme->currentVersion->only(\App\Domain\Masters\Models\PawnSchemeVersion::TERMS);
    $admin = userWithRole('head_office');
    $id = api_('POST', '/schemes', [
        'code' => 'PERMONTH', 'name' => 'Per month', 'metal' => 'gold', 'branch_ids' => [branch()->id],
        'rate3' => 4, 'early_rates' => $rates,
    ] + $terms, $admin)->assertSuccessful()->json('data.id');
    $body = ['scheme_id' => $id, 'amount' => 10000, 'months' => 4];
    $p = api_('POST', '/loans/quote', ['items' => [item()]] + $body)->assertOk()->json('data.preview');
    expect(array_column($p['early_rates'], 'interest'))->toBe(['100.00', '200.00', '150.00'])
        ->and(array_column($p['schedule'], 'date'))->toBe([
            '2027-01-17', '2027-02-10', '2027-02-14', '2027-03-10', '2027-03-19', '2027-04-10', '2027-05-10',
        ])
        ->and(array_column($p['schedule'], 'interest'))->toBe(['100.00', '400.00', '600.00', '800.00', '950.00', '1200.00', '1600.00'])
        ->and(array_column($p['schedule'], 'is_due_date'))->toBe([false, false, false, false, false, false, true]);

    $old = loan($body);
    assertLedgerBalanced();
    moveTo('2027-02-14');
    api_('GET', "/loans/{$old->id}/payment/quote?amount=600")->assertOk()->assertJsonPath('data.renewal_required', true);
    api_('GET', "/loans/{$old->id}/redemption/quote")->assertOk()
        ->assertJsonPath('data.statement.early_rate', '2.0000')->assertJsonPath('data.statement.early_until', '2027-02-14');
    api_('POST', "/loans/{$old->id}/renewal", ['scheme_id' => $id, 'months' => 4, 'principal_payment' => 2000])
        ->assertCreated()->assertJsonPath('data.cash_received', '2600.00');
    assertLedgerBalanced();
    $new = PawnTicket::where('renewed_from_id', $old->id)->firstOrFail();
    api_('POST', "/schemes/{$id}/versions", ['early_rates' => []] + $terms, $admin)->assertCreated();
    api_('GET', "/loans/{$new->id}/redemption/quote")->assertOk()
        ->assertJsonPath('data.statement.interest', '80.00')->assertJsonPath('data.statement.early_until', '2027-02-21');
    moveTo('2027-04-23');
    api_('POST', "/loans/{$new->id}/redemption")->assertCreated()->assertJsonPath('data.cash_received', '8760.00');
    assertLedgerBalanced();
});

it('quotes and issues using the whole principal at the matching rate', function (string $amount, string $rate, string $interest) {
    $scheme = newScheme(['rate3' => 4, 'amount_rates' => [['from' => '10000.00', 'rate' => '5.0000']]], 'BANDS');
    $body = ['scheme_id' => $scheme->id, 'amount' => $amount];
    api_('POST', '/loans/quote', loanBody($body))->assertOk()
        ->assertJsonPath('data.monthly_rate', $rate)->assertJsonPath('data.preview.monthly_interest', $interest)
        ->assertJsonPath('data.preview.schedule.0.interest', $interest);
    $ticket = loan($body);
    expect($ticket->monthly_interest_rate)->toBe($rate);
    api_('GET', "/loans/{$ticket->id}/redemption/quote")->assertJsonPath('data.statement.interest', $interest);
    assertLedgerBalanced();
})->with([
    ['9999.99', '4.0000', '400.00'],
    ['10000.00', '5.0000', '500.00'],
    ['10000.01', '5.0000', '500.00'],
    ['15000.00', '5.0000', '750.00'],
]);

it('applies shared early rates and resolves the new range on renewal and reversal', function () {
    $terms = $this->scheme->currentVersion->only(\App\Domain\Masters\Models\PawnSchemeVersion::TERMS);
    $admin = userWithRole('head_office');
    $id = api_('POST', '/schemes', [
        'code' => 'RANGES', 'name' => 'Ranges', 'metal' => 'gold', 'branch_ids' => [branch()->id],
        'rate3' => 4, 'amount_rates' => [['from' => '10000', 'rate' => '5']],
        'early_rates' => [['month' => 1, 'days' => 7, 'rate' => 1], ['month' => 2, 'days' => 5, 'rate' => 2]],
    ] + $terms, $admin)->assertSuccessful()->json('data.id');
    $old = loan(['scheme_id' => $id, 'amount' => 15000]);
    assertLedgerBalanced();
    moveTo('2027-02-15');
    $before = state($old);
    $body = ['scheme_id' => $id, 'principal_payment' => 7000, 'months' => 3];
    api_('GET', "/loans/{$old->id}/renewal/quote?".http_build_query($body))->assertOk()
        ->assertJsonPath('data.statement.interest', '1050.00')->assertJsonPath('data.new_rate_range.rate', '4.0000')
        ->assertJsonPath('data.new_rate_range.to', '9999.99');
    api_('POST', "/loans/{$old->id}/renewal", $body)->assertCreated()->assertJsonPath('data.cash_received', '8050.00');
    assertLedgerBalanced();
    $new = PawnTicket::where('renewed_from_id', $old->id)->firstOrFail();
    expect($new->monthly_interest_rate)->toBe('4.0000');
    api_('GET', "/loans/{$new->id}/redemption/quote")->assertJsonPath('data.statement.interest', '80.00');
    api_('GET', "/pawn-tickets/{$new->id}/statement?date=2027-02-23")->assertJsonPath('data.interest', '320.00');
    api_('POST', "/loans/{$new->id}/reverse", ['reason' => 'Mistake'])->assertOk();
    expect(state($old))->toBe($before);
    assertLedgerBalanced();
});

it('gives each loan type its own early rate and picks the type again on renewal', function () {
    $scheme = newScheme([
        'rate3' => 4, 'early_rates' => [['month' => 1, 'days' => 7, 'rate' => '1.0000'], ['month' => 2, 'days' => 7, 'rate' => '1.0000']],
        'amount_rates' => [['from' => '10000.00', 'rate' => '5.0000', 'early_rates' => [['month' => 1, 'days' => 5, 'rate' => '2.0000']]]],
    ], 'TYPES');
    $quote = fn ($amount) => api_('POST', '/loans/quote', ['items' => [item()], 'scheme_id' => $scheme->id, 'amount' => $amount, 'months' => 2])
        ->assertOk()->json('data.preview.schedule');
    expect(array_column($quote('9999.99'), 'interest'))->toBe(['100.00', '400.00', '500.00', '800.00'])
        ->and(array_column($quote('10000'), 'interest'))->toBe(['200.00', '500.00', '1000.00'])
        ->and(array_column($quote('10000'), 'date'))->toBe(['2027-01-15', '2027-02-10', '2027-03-10']);

    $old = loan(['scheme_id' => $scheme->id, 'amount' => 15000]);
    moveTo('2027-01-15');
    api_('POST', "/loans/{$old->id}/renewal", ['scheme_id' => $scheme->id, 'principal_payment' => 7000, 'months' => 3])
        ->assertCreated()->assertJsonPath('data.cash_received', '7300.00');
    assertLedgerBalanced();
    $new = PawnTicket::where('renewed_from_id', $old->id)->firstOrFail();
    expect($new->monthly_interest_rate)->toBe('4.0000');
    api_('GET', "/pawn-tickets/{$new->id}/statement?date=2027-01-22")->assertJsonPath('data.interest', '80.00');
    api_('GET', "/pawn-tickets/{$new->id}/statement?date=2027-01-23")->assertJsonPath('data.interest', '320.00');
});

it('keeps a loan in its type after a part payment when only smaller loans have an early rate', function () {
    $scheme = newScheme([
        'rate3' => 4, 'early_rates' => [['month' => 1, 'days' => 7, 'rate' => '1.0000'], ['month' => 2, 'days' => 7, 'rate' => '1.0000']],
        'amount_rates' => [['from' => '10000.00', 'rate' => '5.0000', 'early_rates' => []]],
    ], 'TYPES');
    $small = loan(['scheme_id' => $scheme->id, 'amount' => 9000]);
    $large = loan(['scheme_id' => $scheme->id, 'amount' => 15000]);
    api_('POST', "/loans/{$small->id}/payment", ['amount' => 1000])->assertUnprocessable()->assertSee('Renew');
    api_('POST', "/loans/{$large->id}/payment", ['amount' => 7750])->assertCreated();
    assertLedgerBalanced();
    moveTo('2027-02-12');
    expect($large->fresh()->principal_current)->toBe('8000.00');
    api_('GET', "/loans/{$large->id}/redemption/quote")
        ->assertJsonPath('data.statement.interest', '400.00')->assertJsonPath('data.statement.early_applied', false);
    api_('GET', "/loans/{$large->id}/payment/quote?amount=1000")->assertOk();
    api_('GET', "/loans/{$large->id}/renewal/quote?scheme_id={$scheme->id}&months=1")->assertOk()->assertJsonPath('data.interest_restarts', false);
    api_('GET', "/loans/{$small->id}/renewal/quote?scheme_id={$scheme->id}&months=1")->assertOk()->assertJsonPath('data.interest_restarts', true);
});

it('keeps the issue rate after a part payment and a later scheme change', function () {
    $scheme = newScheme(['rate3' => 4, 'amount_rates' => [['from' => '10000.00', 'rate' => '5.0000']]], 'BANDS');
    $t = loan(['scheme_id' => $scheme->id, 'amount' => 15000]);
    assertLedgerBalanced();
    api_('POST', "/loans/{$t->id}/payment", ['amount' => 7750])->assertCreated();
    assertLedgerBalanced();
    $terms = $this->scheme->currentVersion->only(\App\Domain\Masters\Models\PawnSchemeVersion::TERMS);
    api_('POST', "/schemes/{$scheme->id}/versions", $terms, userWithRole('head_office'))->assertCreated();
    moveTo('2027-02-11');
    api_('GET', "/loans/{$t->id}/redemption/quote")->assertJsonPath('data.statement.interest', '400.00');
    expect($t->fresh()->principal_current)->toBe('8000.00')->and($t->fresh()->monthly_interest_rate)->toBe('5.0000');
});

it('stores the selected rate for opening tickets and loans completed after approval', function () {
    $scheme = newScheme(['rate3' => 4, 'amount_rates' => [['from' => '10000.00', 'rate' => '5.0000']]], 'BANDS');
    $opening = api_('POST', '/pawn-tickets/opening', [
        'customer_id' => $this->customer->id, 'items' => [item()], 'principal' => 12000, 'scheme_id' => $scheme->id,
        'pawn_date' => '2026-12-15', 'months' => 6, 'legacy_receipt_no' => 'RANGE-01',
    ])->assertCreated()->json('data.id');
    expect(PawnTicket::findOrFail($opening)->monthly_interest_rate)->toBe('5.0000');
    assertLedgerBalanced();

    $id = api_('POST', '/loans', loanBody(['scheme_id' => $scheme->id, 'amount' => 160000]))
        ->assertStatus(202)->json('data.approval.id');
    api_('POST', "/loan-approvals/{$id}/approve", [], $this->approver)->assertOk();
    $issued = api_('POST', "/loan-approvals/{$id}/complete")->assertCreated()->json('data.ticket_id');
    expect(PawnTicket::findOrFail($issued)->monthly_interest_rate)->toBe('5.0000');
    assertLedgerBalanced();
});

it('saves less than the interest as a part payment towards it', function () {
    $t = loan();
    moveTo('2027-02-15');                 // 4,000 due
    $start = state($t);
    $pay = fn (array $body) => api_('POST', "/loans/{$t->id}/payment", $body);

    $pay(['amount' => 3000, 'discount' => 100])->assertUnprocessable()->assertJsonValidationErrors('discount');
    api_('GET', "/loans/{$t->id}/payment/quote?amount=3000")->assertOk()->assertJsonPath('data.is_part', true)
        ->assertJsonPath('data.interest_left', '1000.00')->assertJsonPath('data.new_principal', '100000.00');
    $pay(['amount' => 3000])->assertCreated()->assertJsonPath('data.interest_due', '4000.00')
        ->assertJsonPath('data.interest_paid', '3000.00')->assertJsonPath('data.principal_paid', '0.00');
    $f = $t->fresh();
    expect($f->status)->toBe('active')->and($f->receipt_no)->toBe($t->receipt_no)
        ->and($f->maturity_date->toDateString())->toBe('2027-07-10')
        ->and($f->principal_current)->toBe('100000.00')->and($f->interest_months_paid)->toBe(0)
        ->and(PawnTicket::count())->toBe(1);
    api_('GET', '/reports/part_payments?from=2027-01-01&to=2027-12-31')->assertOk()->assertJsonPath('data.rows.0.interest_paid', '3000.00');

    api_('POST', "/loans/{$t->id}/reverse", ['reason' => 'Mistake'])->assertOk();
    expect(state($t))->toBe($start);

    $pay(['amount' => 3000])->assertCreated();
    $pay(['amount' => 1000])->assertCreated();
    expect($t->fresh()->interest_months_paid)->toBe(2)->and($t->fresh()->interest_part_paid)->toBe('0.00')
        ->and(ticketBalance($t->id, 'interest_income'))->toBe('-4000.00');
    moveTo('2027-03-11');
    expect(api_('GET', "/pawn-tickets/{$t->id}")->json('data.statement.interest'))->toBe('2000.00');
    assertLedgerBalanced();
});

it('does not renew an early-rate loan on a part payment and collects the rest later', function (string $action) {
    $scheme = earlyScheme();
    $t = loan(['scheme_id' => $scheme->id, 'amount' => 10000]);
    moveTo('2027-01-15');                 // 100 due at the early rate
    api_('POST', "/loans/{$t->id}/payment", ['amount' => 100])->assertUnprocessable()->assertSee('Renew');
    api_('POST', "/loans/{$t->id}/payment", ['amount' => 50])->assertCreated();
    expect($t->fresh()->status)->toBe('active')->and(PawnTicket::count())->toBe(1);

    moveTo('2027-01-20');                 // full rate now: 400 less 50
    if ($action === 'redeem') {
        api_('POST', "/loans/{$t->id}/redemption")->assertCreated()->assertJsonPath('data.cash_received', '10350.00');
    } else {
        api_('POST', "/loans/{$t->id}/renewal", ['scheme_id' => $scheme->id, 'months' => 3])->assertCreated()->assertJsonPath('data.cash_received', '350.00');
        $new = PawnTicket::where('renewed_from_id', $t->id)->firstOrFail();
        expect($new->interest_part_paid)->toBe('0.00')->and($new->principal_current)->toBe('10000.00');
    }
    expect(ticketBalance($t->id, 'interest_income'))->toBe('-400.00');
    assertLedgerBalanced();
})->with(['redeem', 'renew']);

it('takes postage before interest and keeps a queued loan in the forfeit queue', function () {
    $t = loan(['months' => 1]);
    moveTo('2027-02-15');
    api_('POST', '/arrears/letters/issue', ['letter_no' => 1, 'ticket_ids' => [$t->id]])->assertSuccessful();
    $t->update(['forfeit_queued_at' => now(), 'arrears_stage' => 'forfeit_queued']);
    $promise = \App\Domain\Forfeit\Models\ForfeitPromise::create(['pawn_ticket_id' => $t->id, 'cycle_no' => 1,
        'promise_date' => '2027-02-20', 'status' => 'pending', 'created_by' => $this->cashier->id, 'updated_by' => $this->cashier->id]);

    api_('POST', "/loans/{$t->id}/payment", ['amount' => 100])->assertCreated()
        ->assertJsonPath('data.postage_charge', '100.00')->assertJsonPath('data.interest_paid', '0.00');
    api_('POST', "/loans/{$t->id}/payment", ['amount' => 1050])->assertCreated()
        ->assertJsonPath('data.postage_charge', '50.00')->assertJsonPath('data.interest_paid', '1000.00');
    expect($t->fresh()->forfeit_queued_at)->not->toBeNull()->and($t->fresh()->arrears_stage)->toBe('forfeit_queued')
        ->and($promise->fresh()->status)->toBe('pending');

    api_('POST', "/loans/{$t->id}/payment", ['amount' => 3000])->assertCreated();
    expect($t->fresh()->forfeit_queued_at)->toBeNull()->and($promise->fresh()->status)->toBe('kept');
    assertLedgerBalanced();
});
