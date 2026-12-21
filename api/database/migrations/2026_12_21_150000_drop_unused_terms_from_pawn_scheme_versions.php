<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/** Terms copied from the old system that no calculation ever used. */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('pawn_scheme_versions', function (Blueprint $table) {
            $table->dropColumn([
                'service_charge_below_threshold', 'service_charge_above_percent', 'service_charge_threshold',
                'document_charge', 'letter_1_days',
            ]);
        });
    }

    public function down(): void
    {
        Schema::table('pawn_scheme_versions', function (Blueprint $table) {
            $table->money('service_charge_below_threshold');
            $table->rate('service_charge_above_percent');
            $table->decimal('service_charge_threshold', 15, 2)->default(25000);
            $table->money('document_charge');
            $table->unsignedSmallInteger('letter_1_days')->default(0);
        });
    }
};
