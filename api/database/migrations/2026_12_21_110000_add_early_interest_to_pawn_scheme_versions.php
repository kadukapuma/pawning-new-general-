<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('pawn_scheme_versions', function (Blueprint $table) {
            $table->unsignedSmallInteger('early_days')->default(0);
            $table->unsignedSmallInteger('early_months')->default(0);
            $table->rate('early_rate');
        });
    }

    public function down(): void
    {
        Schema::table('pawn_scheme_versions', function (Blueprint $table) {
            $table->dropColumn(['early_days', 'early_months', 'early_rate']);
        });
    }
};
