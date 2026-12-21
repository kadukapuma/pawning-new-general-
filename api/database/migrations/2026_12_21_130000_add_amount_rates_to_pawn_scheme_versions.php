<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('pawn_scheme_versions', function (Blueprint $table) {
            $table->json('amount_rates')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('pawn_scheme_versions', function (Blueprint $table) {
            $table->dropColumn('amount_rates');
        });
    }
};
