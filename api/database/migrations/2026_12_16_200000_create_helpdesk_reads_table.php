<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('helpdesk_reads', function (Blueprint $table) {
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->string('site_id', 100);
            $table->unsignedBigInteger('announcement_id');
            $table->timestamp('read_at');
            $table->primary(['user_id', 'site_id', 'announcement_id']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('helpdesk_reads');
    }
};
