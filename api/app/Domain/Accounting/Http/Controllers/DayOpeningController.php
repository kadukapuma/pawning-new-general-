<?php

namespace App\Domain\Accounting\Http\Controllers;

use App\Domain\Accounting\Models\DayOpening;
use App\Domain\Accounting\Services\DayOpeningService;
use App\Http\Controllers\Controller;
use Illuminate\Http\JsonResponse;

/** Open the day (new loan process). Gold rates are changed through KaratController::updateRates. */
class DayOpeningController extends Controller
{
    public function show(DayOpeningService $s): JsonResponse
    {
        $this->authorize('pawn.view');

        return $this->respond($s->today());
    }

    public function store(DayOpeningService $s): JsonResponse
    {
        $this->authorize('day_opening.open');

        return $this->respond($s->open());
    }

    private function respond(?DayOpening $d): JsonResponse
    {
        return response()->json(['data' => [
            'business_date' => today()->toDateString(),
            'is_open' => $d !== null,
            'opened_at' => $d?->opened_at->toIso8601String(),
            'opened_by' => $d?->opener?->name,
        ]]);
    }
}
