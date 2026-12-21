<?php

use App\Domain\Customers\Models\Customer;

/** The sort, page size and tab counts behind the web app's data tables. */
beforeEach(function () {
    $this->admin = userWithRole('super_admin');
    $make = fn (string $name, string $nic, string $status) => Customer::create([
        'branch_id' => branch()->id, 'code' => 'T'.$nic, 'first_name' => $name, 'nic' => $nic, 'address_line1' => 'x', 'phone1' => '0771234567', 'status' => $status,
    ]);
    $make('Bandara', '900000001V', 'active');
    $make('Amal', '900000002V', 'active');
    $make('Chathura', '900000003V', 'blacklisted');
});

it('sorts by a listed column in either direction and lists newest first by default', function () {
    $names = fn (string $query) => collect(api_('GET', "/customers{$query}", [], $this->admin)->assertOk()->json('data'))->pluck('first_name')->all();

    expect($names(''))->toBe(['Chathura', 'Amal', 'Bandara'])
        ->and($names('?sort=name'))->toBe(['Amal', 'Bandara', 'Chathura'])
        ->and($names('?sort=name&dir=desc'))->toBe(['Chathura', 'Bandara', 'Amal']);
});

it('rejects unknown sort columns and oversized pages', function () {
    api_('GET', '/customers?sort=notes', [], $this->admin)->assertStatus(422)->assertJsonValidationErrors('sort');
    api_('GET', '/customers?sort=name&dir=sideways', [], $this->admin)->assertStatus(422);
    api_('GET', '/customers?per_page=1000', [], $this->admin)->assertStatus(422);
    api_('GET', '/customers?per_page=5', [], $this->admin)->assertOk()->assertJsonPath('meta.per_page', 5);
});

it('counts every tab while the list shows only the chosen one', function () {
    api_('GET', '/customers?status=active', [], $this->admin)->assertOk()
        ->assertJsonPath('meta.total', 2)
        ->assertJsonPath('meta.counts', ['active' => 2, 'blacklisted' => 1]);
    // Counts follow the search.
    api_('GET', '/customers?q=Amal', [], $this->admin)->assertOk()->assertJsonPath('meta.counts', ['active' => 1]);
});

it('accepts every sort the tables offer', function (string $url, array $sorts) {
    foreach ($sorts as $sort) {
        api_('GET', "{$url}?sort={$sort}&dir=desc&per_page=10", [], $this->admin)->assertOk()->assertJsonPath('meta.per_page', 10);
    }
})->with([
    ['/customers', ['code', 'name', 'nic', 'phone', 'city', 'status', 'created_at']],
    ['/pawn-tickets', ['receipt_no', 'stock_no', 'customer', 'pawn_date', 'maturity_date', 'principal', 'status']],
    ['/inventory', ['item_code', 'net_weight', 'cost_price', 'sale_price', 'received_at']],
    ['/sales', ['invoice_no', 'invoice_date', 'customer', 'items', 'net_amount']],
    ['/sms/messages', ['created_at', 'phone', 'type', 'segments']],
    ['/admin/audit-logs', ['created_at', 'event', 'ip_address']],
    ['/banking/cheques', ['cheque_no', 'cheque_date', 'party_name', 'amount', 'status']],
    ['/accounting/journals', ['entry_no', 'entry_date', 'narration']],
    ['/accounting/vouchers', ['voucher_no', 'voucher_date', 'party_name', 'amount']],
]);
