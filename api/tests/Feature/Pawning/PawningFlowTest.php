<?php

use App\Domain\Customers\Models\Customer;
use App\Domain\Masters\Models\Karat;
use App\Domain\Pawning\Models\PawnTicket;
use Carbon\Carbon;

/*
 * Pawning through the API at 2% a month plus a Rs. 60 service charge.
 * Karat B4 is assessed at Rs. 340,000 per 8 g, so 8 g net is worth exactly that.
 */

beforeEach(function () {
    Carbon::setTestNow('2026-11-01 10:00:00');
    $this->cashier = userWithRole('branch_manager');   // has pawn.* incl. discount, block, reverse
    $this->customer = Customer::create([
        'branch_id' => branch()->id, 'code' => 'C001TEST', 'first_name' => 'Nimal', 'last_name' => 'Perera',
        'nic' => '901234567V', 'address_line1' => 'No 5', 'phone1' => '0771234567',
    ]);
    $this->scheme = newScheme(['service_charge' => 60]);
    openDay();
});

afterEach(fn () => Carbon::setTestNow());

function opening(array $o = []): array
{
    return $o + [
        'customer_id' => test()->customer->id, 'items' => [item()], 'principal' => 25000, 'scheme_id' => test()->scheme->id,
        'pawn_date' => '2026-08-15', 'months' => 6, 'legacy_receipt_no' => 'OLD-7828',
    ];
}

it('creates a pawn: numbers, maturity, cash journal', function () {
    $t = pawn(40000, 3);

    expect($t['receipt_no'])->toBe('000001')
        ->and($t['stock_no'])->toBe('000001')
        ->and($t['scheme']['code'])->toBe('N2')
        ->and($t['maturity_date'])->toBe('2027-02-01')
        ->and($t['principal_current'])->toBe('40000.00')
        ->and($t['statement']['interest'])->toBe('800.00')      // the first month is due from day 1
        ->and($t['items'])->toHaveCount(1);

    expect(ticketBalance($t['id'], 'pawn_loans_receivable'))->toBe('40000.00')
        ->and(ticketBalance($t['id'], 'cash'))->toBe('-40000.00');
    assertLedgerBalanced();
});

it('saves the optional density meter reading per item without changing the value', function () {
    $t = pawn(40000, 3, [item(['density_reading' => '17.85']), item()]);

    expect($t['items'][0]['density_reading'])->toBe('17.850')
        ->and($t['items'][1]['density_reading'])->toBeNull()
        ->and($t['assessed_value'])->toBe('680000.00');   // 2 × 340,000: the reading does not affect value

    api_('POST', '/loans', ['customer_id' => $this->customer->id, 'items' => [item(['density_reading' => -1])], 'scheme_id' => $this->scheme->id, 'amount' => 40000, 'months' => 3])
        ->assertStatus(422)->assertJsonValidationErrors('items.0.density_reading');
});

it('rejects too-long terms, customers over their limit and silver on a gold scheme', function () {
    $body = ['customer_id' => $this->customer->id, 'items' => [item()], 'scheme_id' => $this->scheme->id, 'amount' => 40000];
    api_('POST', '/loans', ['months' => 13] + $body)
        ->assertStatus(422)->assertJsonPath('errors.months.0', 'Term must be 1 to 12 months.');

    $silver = item(['karat_id' => Karat::where('code', 'SILVER')->value('id'), 'gross_weight' => 10, 'net_weight' => 10]);
    api_('POST', '/loans', ['months' => 1, 'items' => [$silver], 'amount' => 1000] + $body)
        ->assertStatus(422)->assertJsonValidationErrors('scheme_id');

    $this->customer->update(['pawn_amount_limit' => 30000]);
    api_('POST', '/loans', ['months' => 1] + $body)->assertStatus(422)->assertJsonValidationErrors('amount');
    expect(PawnTicket::count())->toBe(0);
});

it('refuses a payment that clears the loan or leaves under Rs. 1,000', function () {
    $t = pawn(40000, 3);

    api_('POST', "/loans/{$t['id']}/payment", ['amount' => 40800])
        ->assertStatus(422)->assertJsonPath('errors.amount.0', 'This pays the whole loan. Use Redeem instead.');
    api_('POST', "/loans/{$t['id']}/payment", ['amount' => 40000])      // would leave 800
        ->assertStatus(422)->assertJsonPath('errors.amount.0', 'At least Rs. 1,000.00 of the loan must remain.');
});

it('redeems with discount and cash rounding, closing the ticket and its loan balance', function () {
    $t = pawn(40000, 3);
    Carbon::setTestNow('2026-11-05 15:00:00');
    openDay();

    $q = api_('GET', "/loans/{$t['id']}/redemption/quote?discount=10")->assertOk()->json('data');
    expect($q['totals']['payable'])->toBe('40850.00');           // 40,000 + 800 + 60 − 10

    api_('POST', "/loans/{$t['id']}/redemption", ['discount' => 10, 'cash_received' => '40848'])->assertCreated();

    $ticket = PawnTicket::find($t['id']);
    expect($ticket->status)->toBe('redeemed')
        ->and($ticket->items()->pluck('status')->unique()->all())->toBe(['redeemed'])
        ->and(ticketBalance($t['id'], 'pawn_loans_receivable'))->toBe('0.00')
        ->and(ticketBalance($t['id'], 'rounding'))->toBe('2.00')
        ->and(ticketBalance($t['id'], 'cash'))->toBe('848.00');  // −40,000 out, +40,848 in
    assertLedgerBalanced();

    api_('POST', "/loans/{$t['id']}/redemption", [])->assertStatus(422);   // already redeemed
});

it('rejects cash more than Rs. 5 away from the payable amount', function () {
    $t = pawn(40000, 3);

    api_('POST', "/loans/{$t['id']}/redemption", ['cash_received' => 40000])
        ->assertStatus(422)->assertJsonValidationErrors('cash_received');
});

it('blocks redeem and renew on a blocked ticket but allows a payment', function () {
    $t = pawn(40000, 3);
    api_('PUT', "/pawn-tickets/{$t['id']}/block", ['blocked' => true], userWithRole('cashier'))->assertForbidden();

    Carbon::setTestNow('2026-11-02 08:00:00');                    // blocking does not wait for the day to open
    api_('PUT', "/pawn-tickets/{$t['id']}/block", ['blocked' => true, 'reason' => 'Police inquiry'])->assertOk();
    openDay();

    api_('POST', "/loans/{$t['id']}/redemption", [])->assertStatus(422)->assertJsonPath('errors.ticket.0', fn ($m) => str_contains($m, 'blocked'));
    api_('POST', "/loans/{$t['id']}/renewal", ['scheme_id' => $this->scheme->id, 'months' => 1])->assertStatus(422)->assertJsonValidationErrors('ticket');
    api_('POST', "/loans/{$t['id']}/payment", ['amount' => 5000])->assertCreated();
});

it('needs the discount permission to give a discount', function () {
    $t = pawn(40000, 3);

    api_('POST', "/loans/{$t['id']}/redemption", ['discount' => 10], userWithRole('cashier'))
        ->assertStatus(422)->assertJsonValidationErrors('discount');
});

it('keeps tickets inside their branch', function () {
    $t = pawn(40000, 3);
    $other = userWithRole('cashier', '002');

    api_('GET', "/pawn-tickets/{$t['id']}", [], $other)->assertNotFound();
    foreach (['payment' => ['amount' => 5000], 'redemption' => [], 'renewal' => ['scheme_id' => $this->scheme->id, 'months' => 1]] as $action => $body) {
        api_('POST', "/loans/{$t['id']}/{$action}", $body, $other)->assertNotFound();
    }
    expect(api_('GET', '/pawn-tickets', [], $other)->json('data'))->toBe([]);
});

it('enters an opening ticket with the months of interest already paid, against head office, not cash', function () {
    // Pawned 15 August: the third month started on 16 October.
    api_('POST', '/pawn-tickets/opening', opening(['interest_months_paid' => 4]))->assertStatus(422)->assertJsonValidationErrors('interest_months_paid');
    api_('POST', '/pawn-tickets/opening', collect(opening())->except('scheme_id')->all())->assertStatus(422)->assertJsonValidationErrors('scheme_id');

    $t = api_('POST', '/pawn-tickets/opening', opening(['interest_months_paid' => 2]))->assertCreated()->json('data');
    expect($t['is_opening'])->toBeTrue()
        ->and($t['pawn_date'])->toBe('2026-08-15')
        ->and($t['maturity_date'])->toBe('2027-02-15')
        ->and($t['statement']['interest'])->toBe('500.00')       // one month of 25,000 at 2%
        ->and(ticketBalance($t['id'], 'cash'))->toBe('0.00')
        ->and(ticketBalance($t['id'], 'head_office_current'))->toBe('-25000.00');

    api_('POST', '/pawn-tickets/opening', opening())->assertStatus(422)->assertJsonValidationErrors('legacy_receipt_no');
});

it('charges every started month on an opening ticket when none was paid', function () {
    $t = api_('POST', '/pawn-tickets/opening', opening())->assertCreated()->json('data');
    expect($t['statement']['interest'])->toBe('1500.00');
});

it('reverses a wrong opening ticket so it can be entered again', function () {
    $id = api_('POST', '/pawn-tickets/opening', opening(['principal' => 52000]))->assertCreated()->json('data.id');

    api_('POST', "/loans/{$id}/reverse", ['reason' => 'Wrong amount'])->assertOk();
    expect(PawnTicket::find($id)->status)->toBe('cancelled')
        ->and(ticketBalance($id, 'pawn_loans_receivable'))->toBe('0.00')
        ->and(ticketBalance($id, 'head_office_current'))->toBe('0.00');

    api_('POST', '/pawn-tickets/opening', opening())->assertCreated();
    assertLedgerBalanced();
});

it('needs an open day to enter an opening ticket', function () {
    Carbon::setTestNow('2026-11-02 10:00:00');
    api_('POST', '/pawn-tickets/opening', opening())->assertStatus(422)->assertJsonValidationErrors('day');
});

it('finds tickets by number or customer and lists a customer\'s tickets', function () {
    $t = pawn(40000, 3);

    expect(api_('GET', '/pawn-tickets?q=000001')->json('data.0.id'))->toBe($t['id'])
        ->and(api_('GET', '/pawn-tickets?q=Nimal')->json('data.0.id'))->toBe($t['id'])
        ->and(api_('GET', "/customers/{$this->customer->id}/tickets")->json('data'))->toHaveCount(1);
});

it('previews redemption amounts that match what is later collected', function () {
    $body = ['items' => [item()], 'scheme_id' => $this->scheme->id, 'amount' => 100000];
    expect(api_('POST', '/loans/quote', $body)->assertOk()->json('data.preview'))->toBeNull();

    $p = api_('POST', '/loans/quote', $body + ['months' => 3])->assertOk()->json('data.preview');
    expect(array_column($p['schedule'], 'is_due_date'))->toBe([false, false, true]);

    $t = pawn(100000, 3);
    foreach ($p['schedule'] as $row) {
        Carbon::setTestNow($row['date'].' 10:00:00');
        expect(api_('GET', "/loans/{$t['id']}/redemption/quote")->json('data.totals.payable'))->toBe($row['total']);
    }
});
