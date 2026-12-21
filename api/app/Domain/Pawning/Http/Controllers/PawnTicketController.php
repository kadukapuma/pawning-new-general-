<?php

namespace App\Domain\Pawning\Http\Controllers;

use App\Domain\Core\Models\Company;
use App\Domain\Customers\Models\Customer;
use App\Domain\Pawning\Http\Resources\PawnTicketResource;
use App\Domain\Pawning\Models\PawnTicket;
use App\Domain\Pawning\Models\PawnTransaction;
use App\Domain\Pawning\Services\PawnService;
use App\Domain\Pawning\Services\RenewalHistory;
use App\Domain\Pawning\Services\TicketAdminService;
use App\Domain\Pawning\Services\TicketCalculator;
use App\Http\Controllers\Controller;
use App\Http\Controllers\ListsTables;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\AnonymousResourceCollection;
use Illuminate\Validation\Rule;

class PawnTicketController extends Controller
{
    use ListsTables;

    private const DETAIL = ['branch', 'customer', 'scheme.currentVersion', 'schemeVersion', 'items.category', 'items.articleType',
        'items.condition', 'items.karat', 'transactions.creator', 'events.user', 'letters', 'creator', 'renewedFrom', 'renewedTo'];

    public function __construct(private TicketCalculator $calculator) {}

    // ------------------------------------------------------------------ queries

    public function index(Request $request): AnonymousResourceCollection
    {
        $this->authorize('pawn.view');
        $f = $request->validate([
            'q' => ['nullable', 'string', 'max:100'],
            'status' => ['nullable', Rule::in(['active', 'redeemed', 'renewed', 'forfeited', 'cancelled'])],
            'blocked' => ['nullable', 'boolean'],
            'overdue' => ['nullable', 'boolean'],
            'scheme_id' => ['nullable', 'integer'],
        ]);
        $q = trim((string) ($f['q'] ?? ''));

        $query = PawnTicket::query()
            ->with(['customer', 'scheme'])
            ->when($q !== '', fn ($query) => $query->where(fn ($w) => $w
                ->whereIn('receipt_no', [$q])->orWhere('ticket_no', $q)->orWhere('stock_no', $q)->orWhere('legacy_receipt_no', $q)
                ->orWhereHas('customer', fn ($c) => $c->search($q))))
            ->when($f['scheme_id'] ?? null, fn ($query, $s) => $query->where('scheme_id', $s))
            ->when(isset($f['blocked']), fn ($query) => $query->where('is_blocked', (bool) $f['blocked']))
            ->when(! empty($f['overdue']), fn ($query) => $query->where('status', 'active')->where('maturity_date', '<', today()));
        $counts = $this->tableCounts($query, 'status');
        $query->when($f['status'] ?? null, fn ($query, $s) => $query->where('status', $s));

        return PawnTicketResource::collection($this->paginateTable($query, [
            'receipt_no' => 'receipt_no', 'stock_no' => 'stock_no', 'pawn_date' => 'pawn_date', 'maturity_date' => 'maturity_date',
            'principal' => 'principal_current', 'status' => 'status',
            'customer' => fn () => Customer::select('full_name')->whereColumn('customers.id', 'pawn_tickets.customer_id'),
        ]))->additional(['meta' => ['counts' => $counts]]);
    }

    public function show(PawnTicket $ticket, RenewalHistory $history): PawnTicketResource
    {
        $this->authorize('pawn.view');
        $ticket->load(self::DETAIL);
        $resource = (new PawnTicketResource($ticket))->withRenewals($history->for($ticket));

        return $ticket->isActive() ? $resource->withStatement($this->calculator->statement($ticket)->toArray()) : $resource;
    }

    /** Statement on any date (e.g. to tell a customer what they will owe next week). */
    public function statement(Request $request, PawnTicket $ticket): JsonResponse
    {
        $this->authorize('pawn.view');
        $date = $request->validate(['date' => ['nullable', 'date']])['date'] ?? null;

        return response()->json(['data' => $this->calculator->statement($ticket, $date)->toArray()]);
    }

    public function forCustomer(Customer $customer): AnonymousResourceCollection
    {
        $this->authorize('pawn.view');

        return PawnTicketResource::collection(
            PawnTicket::withoutBranchScope()->with(['branch', 'scheme'])->where('customer_id', $customer->id)
                ->orderByRaw("status = 'active' DESC")->orderByDesc('id')->limit(200)->get()
        );
    }

    /** Everything needed to print a transaction receipt. */
    public function transaction(int $id): JsonResponse
    {
        $this->authorize('pawn.view');
        $txn = PawnTransaction::with(['creator:id,name'])->findOrFail($id);
        $ticket = PawnTicket::with(self::DETAIL)->findOrFail($txn->pawn_ticket_id);

        return response()->json(['data' => [
            'transaction' => $txn,
            'ticket' => (new PawnTicketResource($ticket))->resolve(),
            'company' => Company::current(),
        ]]);
    }

    // ------------------------------------------------------------------ opening ticket

    public function storeOpening(Request $request, PawnService $service): JsonResponse
    {
        $this->authorize('pawn.create_opening');
        $data = $request->validate($this->itemRules() + [
            'customer_id' => ['required', 'integer', 'exists:customers,id'],
            'principal' => ['required', 'numeric', 'min:1', 'max:99999999'],
            'pawn_date' => ['required', 'date', 'before_or_equal:today'],
            'scheme_id' => ['required', 'integer', 'exists:pawn_schemes,id'],
            'months' => ['required', 'integer', 'min:1', 'max:60'],
            'interest_months_paid' => ['nullable', 'integer', 'min:0', 'max:600'],
            'legacy_receipt_no' => ['required', 'string', 'max:30'],
            'remarks' => ['nullable', 'string', 'max:500'],
        ]);

        return $this->created($service->createOpening($data));
    }

    // ------------------------------------------------------------------ actions

    public function block(Request $request, PawnTicket $ticket, TicketAdminService $s): PawnTicketResource
    {
        $this->authorize('pawn.block');
        $d = $request->validate(['blocked' => ['required', 'boolean'], 'reason' => ['required_if:blocked,true', 'nullable', 'string', 'max:500']]);

        return new PawnTicketResource($s->setBlocked($ticket->id, (bool) $d['blocked'], $d['reason'] ?? null)->load(self::DETAIL));
    }

    // ------------------------------------------------------------------ helpers

    public static function itemRules(): array
    {
        return [
            'items' => ['required', 'array', 'min:1', 'max:30'],
            'items.*.category_id' => ['required', 'integer', 'exists:article_categories,id'],
            'items.*.article_type_id' => ['nullable', 'integer', 'exists:article_types,id'],
            'items.*.condition_id' => ['nullable', 'integer', 'exists:article_conditions,id'],
            'items.*.karat_id' => ['required', 'integer', 'exists:karats,id'],
            'items.*.description' => ['nullable', 'string', 'max:255'],
            'items.*.quantity' => ['nullable', 'integer', 'min:1', 'max:999'],
            'items.*.gross_weight' => ['required', 'numeric', 'gt:0', 'max:99999'],
            'items.*.net_weight' => ['required', 'numeric', 'gt:0', 'max:99999'],
            'items.*.density_reading' => ['nullable', 'numeric', 'min:0', 'max:9999.999'],
        ];
    }

    private function created(PawnTicket $ticket): JsonResponse
    {
        $ticket->load(self::DETAIL);

        return (new PawnTicketResource($ticket))
            ->withStatement($this->calculator->statement($ticket)->toArray())
            ->response()->setStatusCode(201);
    }
}
