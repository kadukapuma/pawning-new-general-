<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * There is one kind of loan now: renewing closes the ticket and opens a new one.
 * Removes the columns only Same Ticket ("classic") loans and schemes used.
 */
return new class extends Migration
{
    public function up(): void
    {
        // Without their columns these loans could no longer be calculated. MySQL cannot roll back
        // schema changes, so check before the first one.
        $tickets = DB::table('pawn_tickets')->where('loan_process', 'classic')->count();
        $schemes = DB::table('pawn_schemes')->where('interest_method', '!=', 'started_month')->count();
        if ($tickets > 0 || $schemes > 0) {
            throw new RuntimeException('Database '.DB::connection()->getDatabaseName()." still has {$tickets} Same Ticket loans and {$schemes} Same Ticket schemes. "
                .'This version cannot use it. Nothing was changed. Set DB_DATABASE to a new, empty database.');
        }

        Schema::table('pawn_tickets', fn (Blueprint $t) => $t->dropColumn(['loan_process', 'interest_carried', 'interest_paid_cycle']));
        Schema::table('pawn_transactions', fn (Blueprint $t) => $t->dropColumn('interest_capitalised'));
        Schema::table('pawn_schemes', fn (Blueprint $t) => $t->dropColumn('interest_method'));
        Schema::table('pawn_scheme_versions', fn (Blueprint $t) => $t->dropColumn([
            'valid_days', 'period1_days', 'rate1', 'period2_days', 'rate2', 'period3_days', 'penalty_rate_monthly',
        ]));
        Schema::dropIfExists('branch_features');
    }

    public function down(): void
    {
        Schema::create('branch_features', function (Blueprint $table) {
            $table->id();
            $table->branchRef();
            $table->string('feature', 50);
            $table->boolean('enabled')->default(false);
            $table->userRef('updated_by');
            $table->timestamps();
            $table->unique(['branch_id', 'feature']);
        });
        Schema::table('pawn_scheme_versions', function (Blueprint $table) {
            $table->unsignedSmallInteger('valid_days')->default(0);
            $table->unsignedSmallInteger('period1_days')->default(0);
            $table->rate('rate1');
            $table->unsignedSmallInteger('period2_days')->default(0);
            $table->rate('rate2');
            $table->unsignedSmallInteger('period3_days')->default(30);
            $table->rate('penalty_rate_monthly');
        });
        // Every remaining scheme and loan is of the New Ticket kind.
        Schema::table('pawn_schemes', fn (Blueprint $t) => $t->status('interest_method', 'started_month'));
        Schema::table('pawn_transactions', fn (Blueprint $t) => $t->money('interest_capitalised'));
        Schema::table('pawn_tickets', function (Blueprint $table) {
            $table->string('loan_process', 10)->default('new');
            $table->money('interest_carried');
            $table->money('interest_paid_cycle');
        });
    }
};
