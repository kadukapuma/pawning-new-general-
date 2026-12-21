<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/** The "new" loan process runs beside the classic one; each ticket keeps the process it was issued under. */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('pawn_scheme_versions', function (Blueprint $table) {
            // New process: maximum loan as a percentage of market value.
            $table->decimal('max_loan_percent', 7, 4)->default(100)->after('max_term_months');
        });

        Schema::table('pawn_tickets', function (Blueprint $table) {
            $table->string('loan_process', 10)->default('classic')->after('scheme_version_id'); // classic | new
            $table->unsignedSmallInteger('interest_months_paid')->default(0)->after('interest_paid_cycle');
            $table->money('letter_charges_paid')->after('interest_months_paid');
            $table->foreignId('renewed_from_id')->nullable()->after('loan_process')->constrained('pawn_tickets')->restrictOnDelete();
        });

        Schema::table('pawn_transactions', function (Blueprint $table) {
            $table->json('before_snapshot')->nullable()->after('remarks');  // state to restore on reversal
        });

        Schema::table('users', function (Blueprint $table) {
            $table->decimal('loan_limit', 15, 2)->nullable()->after('is_active'); // null = no personal limit
        });

        Schema::create('day_openings', function (Blueprint $table) {
            $table->id();
            $table->branchRef();
            $table->date('business_date');
            $table->userRef('opened_by');
            $table->dateTime('opened_at');
            $table->timestamps();

            $table->unique(['branch_id', 'business_date']);
        });

        // Loans above the scheme maximum or the staff member's limit. Maker-checker, valid for one day.
        Schema::create('loan_approvals', function (Blueprint $table) {
            $table->id();
            $table->branchRef();
            $table->string('type', 10);                         // loan | renewal
            $table->foreignId('customer_id')->constrained()->restrictOnDelete();
            $table->foreignId('pawn_ticket_id')->nullable()->constrained()->restrictOnDelete();        // loan being renewed
            $table->foreignId('result_ticket_id')->nullable()->constrained('pawn_tickets')->restrictOnDelete();
            $table->date('business_date');
            $table->money('amount');
            $table->money('max_loan');
            $table->json('reasons');
            $table->json('payload');
            $table->status('status', 'pending');                // pending | approved | rejected | completed
            $table->userRef('requested_by');
            $table->userRef('approved_by');
            $table->dateTime('approved_at')->nullable();
            $table->string('rejection_reason', 500)->nullable();
            $table->timestamps();

            $table->index(['branch_id', 'business_date', 'status']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('loan_approvals');
        Schema::dropIfExists('day_openings');
        Schema::table('users', fn (Blueprint $t) => $t->dropColumn('loan_limit'));
        Schema::table('pawn_transactions', fn (Blueprint $t) => $t->dropColumn('before_snapshot'));
        Schema::table('pawn_tickets', function (Blueprint $t) {
            $t->dropConstrainedForeignId('renewed_from_id');
            $t->dropColumn(['loan_process', 'interest_months_paid', 'letter_charges_paid']);
        });
        Schema::table('pawn_scheme_versions', fn (Blueprint $t) => $t->dropColumn('max_loan_percent'));
    }
};
