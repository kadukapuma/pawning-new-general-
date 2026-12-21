<?php

namespace App\Domain\Masters\Http\Controllers;

use App\Domain\Masters\Models\LetterSetting;
use App\Domain\Masters\Models\PawnScheme;
use App\Http\Controllers\Controller;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

class LetterSettingsController extends Controller
{
    public function index(): JsonResource
    {
        $this->authorize('schemes.manage');
        $saved = LetterSetting::all()->keyBy('metal');

        return new JsonResource(collect(LetterSetting::METALS)->map(function (string $metal) use ($saved) {
            $source = $saved->get($metal)
                ?? PawnScheme::active()->where('metal', $metal)->orderBy('id')->first()?->currentVersion;

            return ['metal' => $metal, 'saved' => $saved->has($metal)]
                + ($source?->only(array_keys(LetterSetting::DEFAULTS)) ?? LetterSetting::DEFAULTS);
        }));
    }

    public function update(Request $request, string $metal): JsonResource
    {
        $this->authorize('schemes.manage');
        $days = ['required', 'integer', 'between:0,3650'];
        $values = $request->validate([
            'postage_charge' => ['required', 'numeric', 'decimal:0,2', 'between:0,9999999999.99'],
            'letter_2_days' => $days,
            'letter_3_days' => $days,
            'forfeit_reminder_days' => $days,
        ]);

        $setting = LetterSetting::updateOrCreate(['metal' => $metal], $values);

        return new JsonResource(['metal' => $metal, 'saved' => true] + $setting->only(array_keys($values)));
    }
}
