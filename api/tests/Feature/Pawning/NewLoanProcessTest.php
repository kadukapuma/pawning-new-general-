<?php

use App\Domain\Customers\Models\Customer;
use App\Domain\Masters\Models\Karat;
use App\Domain\Masters\Models\KaratRate;
use App\Domain\Pawning\Models\PawnTicket;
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
    expect($t->loan_process)->toBe('new')
        ->and($t->maturity_date->toDateString())->toBe('2027-07-10')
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

    api_('POST', "/loans/{$t->id}/payment", ['amount' => 3999])->assertStatus(422)->assertJsonValidationErrors('amount');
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

it('gives both loan types side by side and an emergency stop only stops new New Ticket loans', function () {
    $new = loan();
    $both = pawn(60000, 6);
    expect($both['loan_process'])->toBe('classic')->and($both['scheme']['code'])->toBe('B');

    setNewProcess(false);
    api_('GET', '/auth/me')->assertJsonPath('data.loan_types', ['classic'])->assertJsonPath('data.has_new_loans', true);
    api_('POST', '/loans', loanBody())->assertStatus(422)->assertJsonValidationErrors('loan_process');
    $classic = pawn(100000, 6);
    expect($classic['loan_process'])->toBe('classic')->and($classic['scheme']['code'])->toBe('C');

    Carbon::setTestNow('2027-02-15 10:00:00');
    // Day 37 at 1.89%: 1,890 + 7 days = 2,331, and 30 service charge. No open day needed.
    expect(api_('GET', "/pawn-tickets/{$classic['id']}")->json('data.statement.redemption_total'))->toBe('102361.00');
    api_('POST', "/loans/{$classic['id']}/payment", ['amount' => 5000])->assertStatus(422);
    api_('POST', "/pawn-tickets/{$classic['id']}/redemption")->assertCreated();

    api_('POST', "/pawn-tickets/{$new->id}/redemption")->assertStatus(422)->assertJsonValidationErrors('ticket');
    api_('POST', "/pawn-tickets/{$new->id}/cancel", ['reason' => 'x'])->assertStatus(422);
    openDay();                        // stopped: open loans still finish, with the day opened
    api_('POST', "/loans/{$new->id}/redemption")->assertCreated()->assertJsonPath('data.cash_received', '104000.00');
    assertLedgerBalanced();
});

it('checks the chosen scheme', function () {
    $classicId = DB::table('pawn_schemes')->where('code', 'C')->value('id');
    $silver = newScheme([], 'NS', 'silver');
    $small = newScheme(['max_amount' => 50000], 'NSM');

    foreach ([$classicId, $silver->id, $small->id] as $id) {
        api_('POST', '/loans', loanBody(['scheme_id' => $id]))->assertStatus(422)->assertJsonValidationErrors('scheme_id');
    }
});

it('creates New Ticket schemes that may overlap but need branches, a rate and a maximum', function () {
    $terms = collect(\App\Domain\Masters\Models\PawnSchemeVersion::TERMS)->mapWithKeys(fn ($k) => [$k => 0])->all();
    $body = ['code' => 'FM', 'name' => 'Full months', 'metal' => 'gold', 'interest_method' => 'started_month',
        'max_term_months' => 12, 'max_amount' => null, 'max_loan_percent' => 75, 'rate3' => 2] + $terms;
    $admin = userWithRole('super_admin');

    api_('POST', '/schemes', $body, $admin)->assertStatus(422)->assertJsonValidationErrors('branch_ids');
    $body['branch_ids'] = [branch('001')->id];
    api_('POST', '/schemes', ['interest_method' => 'silver', 'metal' => 'silver'] + $body, $admin)->assertStatus(422)->assertJsonValidationErrors('branch_ids');
    api_('POST', '/schemes', ['rate3' => 0] + $body, $admin)->assertStatus(422)->assertJsonValidationErrors('rate3');
    api_('POST', '/schemes', collect($body)->except('max_loan_percent')->all(), $admin)->assertStatus(422)->assertJsonValidationErrors('max_loan_percent');
    api_('POST', '/schemes', $body, $admin)->assertSuccessful()->assertJsonPath('data.current_version.max_loan_percent', '75.0000')
        ->assertJsonPath('data.branches.0.code', '001');
});

it('makes the New Ticket type available from its schemes and branches alone', function () {
    $second = userWithRole('branch_manager', '002');
    $types = fn ($user = null) => api_('GET', '/auth/me', [], $user)->json('data.loan_types');
    expect($types())->toBe(['classic', 'new'])->and($types($second))->toBe(['classic', 'new']);

    $admin = userWithRole('super_admin');
    $url = "/schemes/{$this->scheme->id}";
    api_('PUT', $url, ['branch_ids' => []], $admin)->assertStatus(422)->assertJsonValidationErrors('branch_ids');
    api_('PUT', $url, ['branch_ids' => [branch('001')->id]], $admin)->assertOk()->assertJsonPath('data.branches.0.code', '001');
    expect(DB::table('audit_logs')->where('event', 'branches_changed')->count())->toBe(1);

    expect($types())->toBe(['classic', 'new'])->and($types($second))->toBe(['classic']);
    api_('POST', '/day-opening', [], $second)->assertOk();
    api_('POST', '/loans', loanBody(), $second)->assertStatus(422)->assertJsonValidationErrors('scheme_id');

    api_('PUT', $url, ['is_active' => false], $admin)->assertOk();
    expect($types())->toBe(['classic']);
    DB::table('pawn_schemes')->where('interest_method', '!=', 'started_month')->update(['is_active' => false]);
    api_('PUT', $url, ['is_active' => true], $admin)->assertOk();
    expect($types())->toBe(['new']);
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

it('refuses to turn a Same Ticket scheme on again when its amounts overlap another', function () {
    $admin = userWithRole('super_admin');
    $c = DB::table('pawn_schemes')->where('code', 'C')->value('id');
    api_('PUT', "/schemes/{$c}", ['branch_ids' => [branch()->id]], $admin)->assertStatus(422)->assertJsonValidationErrors('branch_ids');
    api_('PUT', "/schemes/{$c}", ['is_active' => false], $admin)->assertOk();
    api_('PUT', "/schemes/{$c}", ['is_active' => true], $admin)->assertOk();

    api_('PUT', "/schemes/{$c}", ['is_active' => false], $admin)->assertOk();
    $b = DB::table('pawn_schemes')->where('code', 'B')->value('id');
    DB::table('pawn_scheme_versions')->where('scheme_id', $b)->update(['max_amount' => null]);
    api_('PUT', "/schemes/{$c}", ['is_active' => true], $admin)->assertStatus(422);
    expect((bool) DB::table('pawn_schemes')->where('id', $c)->value('is_active'))->toBeFalse();
});

it('previews a New Ticket loan month by month', function () {
    $p = api_('POST', '/loans/quote', ['items' => [item()], 'scheme_id' => $this->scheme->id, 'amount' => 100000, 'months' => 3])->assertOk()->json('data.preview');
    expect($p['rates'])->toHaveCount(1)->and($p['rates'][0]['amount'])->toBe('2000.00')
        ->and($p['due_date'])->toBe('2027-04-10')
        ->and(array_column($p['schedule'], 'date'))->toBe(['2027-02-10', '2027-03-10', '2027-04-10'])
        ->and(array_column($p['schedule'], 'total'))->toBe(['102000.00', '104000.00', '106000.00']);
});
