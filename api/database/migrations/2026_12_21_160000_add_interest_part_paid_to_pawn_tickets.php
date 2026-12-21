<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/** Interest paid towards months that are not fully paid yet. */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('pawn_tickets', fn (Blueprint $t) => $t->money('interest_part_paid')->after('interest_months_paid'));
    }

    public function down(): void
    {
        Schema::table('pawn_tickets', fn (Blueprint $t) => $t->dropColumn('interest_part_paid'));
    }
};
