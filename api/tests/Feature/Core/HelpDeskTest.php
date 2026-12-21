<?php

use Illuminate\Http\Client\Request as UpstreamRequest;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Http;

beforeEach(function () {
    config(['services.task_manager.url' => 'https://tasks.test/api', 'services.task_manager.key' => 'test-key']);
    Http::preventStrayRequests();
});

it('allows auditors to read site tickets and rejects submissions', function () {
    Http::fake(['https://tasks.test/api/integration/requests' => Http::response(['data' => [['id' => 8]]])]);
    $reader = userWithRole('auditor');
    api_('GET', '/help-desk/requests', [], $reader)->assertOk()->assertJsonPath('data.0.id', 8);
    api_('POST', '/help-desk/requests', [], $reader)->assertForbidden();
    Http::assertSentCount(1);
});

it('submits attachments and authenticated identity and refreshes the shared list', function () {
    $creator = userWithRole('cashier');
    $sequence = Http::sequence()->push(['data' => []])->push(['data' => ['id' => 12]], 201)
        ->push(['data' => [['id' => 12]]]);
    Http::fake(['https://tasks.test/api/integration/requests' => function (UpstreamRequest $request) use ($creator, $sequence) {
        if ($request->method() === 'POST') {
            expect($request->hasHeader('X-Api-Key', 'test-key'))->toBeTrue()
                ->and($request->isMultipart())->toBeTrue()
                ->and($request->body())->toContain('name="files[]"; filename="receipt.pdf"', '%PDF-1.4', $creator->name.' (001)')
                ->not->toContain('spoof');
        }

        return $sequence($request);
    }]);
    api_('GET', '/help-desk/requests', [], $creator)->assertOk();
    $this->actingAs($creator)->withHeaders(spaHeaders())->post('/api/v1/help-desk/requests', [
        'title' => 'Printing', 'description' => 'Receipt is blank', 'task_type' => 'bug',
        'requester_name' => 'spoof', 'requester_email' => 'spoof@example.test',
        'files' => [UploadedFile::fake()->createWithContent('receipt.pdf', "%PDF-1.4\nsample\n%%EOF")],
    ])->assertCreated()->assertJsonPath('data.id', 12);
    api_('GET', '/help-desk/requests', [], $creator)->assertOk()->assertJsonPath('data.0.id', 12);
});

it('returns local and vendor field errors to the ticket form', function () {
    $creator = userWithRole('cashier');
    api_('POST', '/help-desk/requests', [], $creator)->assertUnprocessable()->assertJsonValidationErrors('title');
    Http::assertNothingSent();
    Http::fake(['*' => Http::response(['errors' => ['task_type' => ['Unknown type']]], 422)]);
    api_('POST', '/help-desk/requests', ['title' => 'Printing', 'description' => 'Blank', 'task_type' => 'old'], $creator)
        ->assertUnprocessable()->assertJsonPath('errors.task_type.0', 'Unknown type');
});

it('applies independent announcement receipts after reading the shared feed', function () {
    Http::fake(['*' => Http::response(['data' => ['site_id' => 2, 'items' => [['id' => 17]]]])]);
    $first = userWithRole('auditor');
    $second = userWithRole('cashier');
    api_('POST', '/help-desk/announcements/18/read', [], $first)->assertNotFound();
    api_('POST', '/help-desk/announcements/17/read', [], $first)->assertOk();
    api_('POST', '/help-desk/announcements/17/read', [], $first)->assertOk();
    api_('GET', '/help-desk/announcements', [], $first)->assertJsonPath('data.items.0.is_read', true);
    api_('GET', '/help-desk/announcements', [], $second)->assertJsonPath('data.items.0.is_read', false);
    $this->assertDatabaseCount('helpdesk_reads', 1);
    Http::assertSentCount(1);
});

it('returns friendly errors when configuration or upstream access is missing', function () {
    $reader = userWithRole('auditor');
    config(['services.task_manager.key' => null]);
    api_('GET', '/help-desk/meta', [], $reader)->assertStatus(503);
    Http::assertNothingSent();
    config(['services.task_manager.key' => 'test-key']);
    Http::fake(['*' => Http::sequence()->push([], 401)->push([], 404)]);
    api_('GET', '/help-desk/meta', [], $reader)->assertStatus(502);
    api_('GET', '/help-desk/requests/2', [], $reader)->assertNotFound();
});
