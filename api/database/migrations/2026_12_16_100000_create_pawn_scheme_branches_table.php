<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /** Branches that may use a New Ticket scheme. Same Ticket schemes are company-wide and have no rows. */
    public function up(): void
    {
        Schema::create('pawn_scheme_branches', function (Blueprint $table) {
            $table->foreignId('scheme_id')->constrained('pawn_schemes')->cascadeOnDelete();
            $table->branchRef();
            $table->primary(['scheme_id', 'branch_id']);
        });

        // Schemes made before this table existed were usable in every branch.
        $branches = DB::table('branches')->pluck('id');
        foreach (DB::table('pawn_schemes')->where('interest_method', 'started_month')->pluck('id') as $scheme) {
            DB::table('pawn_scheme_branches')->insert(
                $branches->map(fn ($b) => ['scheme_id' => $scheme, 'branch_id' => $b])->all()
            );
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('pawn_scheme_branches');
    }
};
