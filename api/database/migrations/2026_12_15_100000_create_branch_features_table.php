<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /** Feature Control: which optional features are on, per branch. No row = off (FeatureService). */
    public function up(): void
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
    }

    public function down(): void
    {
        Schema::dropIfExists('branch_features');
    }
};
