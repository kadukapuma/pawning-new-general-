<?php

namespace App\Domain\Core\Http\Controllers;

use App\Domain\Core\Models\AuditLog;
use App\Http\Controllers\Controller;
use App\Http\Controllers\ListsTables;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

class AuditLogController extends Controller
{
    use ListsTables;

    public function index(Request $request): JsonResource
    {
        $this->authorize('audit.view');
        $f = $request->validate([
            'type' => ['nullable', 'string', 'max:60'],
            'id' => ['nullable', 'integer'],
            'event' => ['nullable', 'string', 'max:30'],
            'user_id' => ['nullable', 'integer'],
            'branch_id' => ['nullable', 'integer'],
            'from' => ['nullable', 'date'],
            'to' => ['nullable', 'date'],
            'q' => ['nullable', 'string', 'max:60'],
        ]);

        $logs = AuditLog::query()
            ->with('user:id,username,name')
            ->when($f['type'] ?? null, fn ($q, $v) => $q->where('auditable_type', $v))
            ->when($f['q'] ?? null, fn ($q, $v) => $q->whereHas('user', fn ($u) => $u->where(fn ($w) => $w->where('name', 'like', "%{$v}%")->orWhere('username', 'like', "%{$v}%"))))
            ->when($f['id'] ?? null, fn ($q, $v) => $q->where('auditable_id', $v))
            ->when($f['event'] ?? null, fn ($q, $v) => $q->where('event', $v))
            ->when($f['user_id'] ?? null, fn ($q, $v) => $q->where('user_id', $v))
            ->when($f['branch_id'] ?? null, fn ($q, $v) => $q->where('branch_id', $v))
            ->when($f['from'] ?? null, fn ($q, $v) => $q->where('created_at', '>=', $v))
            ->when($f['to'] ?? null, fn ($q, $v) => $q->where('created_at', '<', now()->parse($v)->addDay()));

        return JsonResource::collection($this->paginateTable($logs, ['created_at' => 'created_at', 'event' => 'event', 'ip_address' => 'ip_address']));
    }
}
