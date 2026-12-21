<?php

namespace App\Domain\Pawning\Http\Controllers;

use App\Domain\Pawning\Http\Resources\PawnTicketResource;
use App\Domain\Pawning\Models\LoanApproval;
use App\Domain\Pawning\Models\PawnTicket;
use App\Domain\Pawning\Services\LoanApprovalService;
use App\Domain\Pawning\Services\LoanPaymentService;
use App\Domain\Pawning\Services\RedemptionService;
use App\Domain\Pawning\Services\LoanRenewalService;
use App\Domain\Pawning\Services\LoanReversalService;
use App\Domain\Pawning\Services\LoanService;
use App\Domain\Sms\Services\SlipNotifier;
use App\Http\Controllers\Controller;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/** Loan actions. Viewing and searching tickets stays in PawnTicketController. */
class LoanController extends Controller
{
    /** Also values the articles of an opening ticket. */
    public function quote(Request $request, LoanService $s): JsonResponse
    {
        abort_unless($request->user()->canAny(['pawn.create', 'pawn.create_opening']), 403);
        $d = $request->validate(PawnTicketController::itemRules() + [
            'scheme_id' => ['nullable', 'integer', 'exists:pawn_schemes,id'],
            'amount' => ['nullable', 'numeric', 'min:0'],
            'months' => ['nullable', 'integer', 'min:1', 'max:60'],
        ]);

        return $this->respond($s->quote($d['items'], $d['scheme_id'] ?? null, isset($d['amount']) ? (string) $d['amount'] : null, isset($d['months']) ? (int) $d['months'] : null));
    }

    /** 201 with the ticket, or 202 with an approval request (nothing paid out). */
    public function store(Request $request, LoanService $s, SlipNotifier $slips): JsonResponse
    {
        $this->authorize('pawn.create');
        $result = $s->create($request->validate(PawnTicketController::itemRules() + [
            'customer_id' => ['required', 'integer', 'exists:customers,id'],
            'scheme_id' => ['required', 'integer', 'exists:pawn_schemes,id'],
            'amount' => ['required', 'numeric', 'min:100', 'max:99999999'],
            'months' => ['required', 'integer', 'min:1', 'max:60'],
            'remarks' => ['nullable', 'string', 'max:500'],
        ]));
        if ($result instanceof LoanApproval) {
            return $this->needsApproval($result);
        }
        $slips->afterTransaction($result->transactions()->first());

        return response()->json(['data' => ['id' => $result->id, 'receipt_no' => $result->receipt_no]], 201);
    }

    public function paymentQuote(Request $request, PawnTicket $ticket, LoanPaymentService $s): JsonResponse
    {
        $this->authorize('pawn.part_payment');
        $d = $request->validate(['amount' => ['nullable', 'numeric', 'min:0'], 'discount' => ['nullable', 'numeric', 'min:0']]);

        return $this->respond($s->quote($ticket, (string) ($d['amount'] ?? 0), (string) ($d['discount'] ?? 0)));
    }

    public function payment(Request $request, PawnTicket $ticket, LoanPaymentService $s, SlipNotifier $slips): JsonResponse
    {
        $this->authorize('pawn.part_payment');
        $d = $request->validate([
            'amount' => ['required', 'numeric', 'gt:0'], 'discount' => ['nullable', 'numeric', 'min:0'],
            'remarks' => ['nullable', 'string', 'max:500'],
        ]);
        $txn = $s->pay($ticket->id, (string) $d['amount'], (string) ($d['discount'] ?? 0), $d['remarks'] ?? null);
        $slips->afterTransaction($txn);

        return response()->json(['data' => $txn], 201);
    }

    public function redemptionQuote(Request $request, PawnTicket $ticket, RedemptionService $s): JsonResponse
    {
        $this->authorize('pawn.redeem');
        $d = $request->validate(['discount' => ['nullable', 'numeric', 'min:0']]);

        return $this->respond($s->quote($ticket, (string) ($d['discount'] ?? 0)));
    }

    public function redeem(Request $request, PawnTicket $ticket, RedemptionService $s, SlipNotifier $slips): JsonResponse
    {
        $this->authorize('pawn.redeem');
        $d = $request->validate([
            'discount' => ['nullable', 'numeric', 'min:0'], 'cash_received' => ['nullable', 'numeric', 'min:0'],
            'remarks' => ['nullable', 'string', 'max:500'],
        ]);
        $txn = $s->redeem($ticket->id, (string) ($d['discount'] ?? 0), isset($d['cash_received']) ? (string) $d['cash_received'] : null, $d['remarks'] ?? null);
        $slips->afterTransaction($txn);

        return response()->json(['data' => $txn], 201);
    }

    public function renewalQuote(Request $request, PawnTicket $ticket, LoanRenewalService $s): JsonResponse
    {
        $this->authorize('pawn.renew');
        $d = $request->validate([
            'scheme_id' => ['nullable', 'integer', 'exists:pawn_schemes,id'], 'months' => ['nullable', 'integer', 'min:1', 'max:60'],
            'amount' => ['nullable', 'numeric', 'min:0', 'prohibits:principal_payment'],
            'principal_payment' => ['nullable', 'numeric', 'min:0'], 'discount' => ['nullable', 'numeric', 'min:0'],
        ]);

        return $this->respond($s->quote($ticket, isset($d['scheme_id']) ? (int) $d['scheme_id'] : null,
            (string) ($d['principal_payment'] ?? 0), (string) ($d['discount'] ?? 0), (int) ($d['months'] ?? 1),
            isset($d['amount']) ? (string) $d['amount'] : null));
    }

    public function renew(Request $request, PawnTicket $ticket, LoanRenewalService $s, SlipNotifier $slips): JsonResponse
    {
        $this->authorize('pawn.renew');
        $result = $s->renew($ticket->id, $request->validate([
            'scheme_id' => ['required', 'integer', 'exists:pawn_schemes,id'], 'months' => ['required', 'integer', 'min:1', 'max:60'],
            'amount' => ['nullable', 'numeric', 'min:0', 'prohibits:principal_payment'],
            'principal_payment' => ['nullable', 'numeric', 'min:0'], 'discount' => ['nullable', 'numeric', 'min:0'],
            'remarks' => ['nullable', 'string', 'max:500'],
        ]));
        if ($result instanceof LoanApproval) {
            return $this->needsApproval($result);
        }
        $slips->afterTransaction($result);

        return response()->json(['data' => $result], 201);
    }

    public function reverse(Request $request, PawnTicket $ticket, LoanReversalService $s): PawnTicketResource
    {
        $this->authorize('pawn.reverse');
        $reason = $request->validate(['reason' => ['required', 'string', 'max:400']])['reason'];

        return new PawnTicketResource($s->reverse($ticket->id, $reason));
    }

    // ------------------------------------------------------------------ approvals

    /** Open requests first, then the latest decided ones. */
    public function approvals(Request $request): JsonResponse
    {
        $this->authorize('pawn.view');
        $rows = LoanApproval::with(['customer', 'ticket', 'resultTicket', 'requester:id,name', 'approver:id,name'])
            ->orderByRaw("status IN ('pending', 'approved') AND business_date = ? DESC", [today()->toDateString()])
            ->orderByDesc('id')->limit(100)->get();

        return response()->json(['data' => $rows->map(fn (LoanApproval $a) => [
            'id' => $a->id,
            'type' => $a->type,
            'status' => $a->isExpired() ? 'expired' : $a->status,
            'customer' => ['id' => $a->customer->id, 'full_name' => $a->customer->full_name, 'nic' => $a->customer->nic],
            'ticket' => $a->ticket ? ['id' => $a->ticket->id, 'receipt_no' => $a->ticket->receipt_no] : null,
            'result' => $a->resultTicket ? ['id' => $a->resultTicket->id, 'receipt_no' => $a->resultTicket->receipt_no] : null,
            'amount' => $a->amount,
            'max_loan' => $a->max_loan,
            'reasons' => $a->reasons,
            'rejection_reason' => $a->rejection_reason,
            'remarks' => $a->payload['remarks'] ?? null,
            'requested_by' => $a->requester?->name,
            'requested_at' => $a->created_at->toIso8601String(),
            'decided_by' => $a->approver?->name,
            'is_own' => $a->requested_by === $request->user()->id,
        ])]);
    }

    public function approve(LoanApproval $approval, LoanApprovalService $s): JsonResponse
    {
        $this->authorize('pawn.approve');

        return response()->json(['data' => ['status' => $s->approve($approval)->status]]);
    }

    public function reject(Request $request, LoanApproval $approval, LoanApprovalService $s): JsonResponse
    {
        $this->authorize('pawn.approve');
        $reason = $request->validate(['reason' => ['required', 'string', 'max:500']])['reason'];

        return response()->json(['data' => ['status' => $s->reject($approval, $reason)->status]]);
    }

    public function complete(LoanApproval $approval, LoanApprovalService $s, SlipNotifier $slips): JsonResponse
    {
        $this->authorize($approval->type === LoanApproval::LOAN ? 'pawn.create' : 'pawn.renew');
        $txn = $s->complete($approval);
        $slips->afterTransaction($txn);

        return response()->json(['data' => ['transaction_id' => $txn->id, 'ticket_id' => $approval->fresh()->result_ticket_id]], 201);
    }

    // ------------------------------------------------------------------ helpers

    private function needsApproval(LoanApproval $a): JsonResponse
    {
        return response()->json(['data' => ['approval' => ['id' => $a->id, 'reasons' => $a->reasons]]], 202);
    }

    /** Drop internal objects (keys starting with "_") from a quote. */
    private function respond(array $quote): JsonResponse
    {
        return response()->json(['data' => array_filter($quote, fn ($k) => ! str_starts_with($k, '_'), ARRAY_FILTER_USE_KEY)]);
    }
}
