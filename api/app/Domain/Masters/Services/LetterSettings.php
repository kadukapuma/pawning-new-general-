<?php

namespace App\Domain\Masters\Services;

use App\Domain\Masters\Models\LetterSetting;
use App\Domain\Masters\Models\PawnSchemeVersion;

class LetterSettings
{
    // Load both metals once for an entire arrears run. Until saved, keep each ticket's terms.
    public function resolve(string $metal, PawnSchemeVersion $fallback): LetterSetting|PawnSchemeVersion
    {
        $attributes = request()->attributes;
        if (! $attributes->has(self::class)) {
            $attributes->set(self::class, LetterSetting::all()->keyBy('metal'));
        }

        return $attributes->get(self::class)->get($metal, $fallback);
    }
}
