<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('letter_settings', function (Blueprint $table) {
            $table->id();
            $table->string('metal', 10)->unique();
            $table->money('postage_charge');
            $table->unsignedSmallInteger('letter_2_days');
            $table->unsignedSmallInteger('letter_3_days');
            $table->unsignedSmallInteger('forfeit_reminder_days');
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('letter_settings');
    }
};
