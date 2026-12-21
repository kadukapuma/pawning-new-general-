<?php

namespace App\Domain\Core\Http\Controllers;

use App\Domain\Core\Support\BranchContext;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Exceptions\HttpResponseException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Validator;

class HelpDeskController
{
    private function fail(int $status, string $message, array $errors = []): never
    {
        throw new HttpResponseException(response()->json([
            'success' => false, 'message' => $message, 'errors' => $errors,
        ], $status));
    }

    private function cacheKey(string $path): string
    {
        $site = hash('sha256', config('services.task_manager.url').'|'.config('services.task_manager.key'));

        return "helpdesk:$site:$path";
    }

    private function upstream(string $path, ?array $fields = null, array $files = []): array
    {
        $settings = config('services.task_manager');
        if (blank($settings['url']) || blank($settings['key'])) {
            $this->fail(503, 'Task Manager has not been configured for this site.');
        }

        $client = Http::baseUrl(rtrim($settings['url'], '/').'/integration')
            ->acceptJson()->withHeaders(['X-Api-Key' => $settings['key']])
            ->withOptions(['allow_redirects' => false, 'verify' => $settings['ca_bundle'] ?: (app()->isProduction() || $settings['verify_ssl'])])
            ->connectTimeout(3)->timeout($fields === null ? 5 : 20);
        $streams = [];
        try {
            foreach ($files as $file) {
                $stream = fopen($file->getRealPath(), 'rb');
                $streams[] = $stream;
                $client->attach('files[]', $stream, $file->getClientOriginalName());
            }
            $response = $fields === null ? $client->get($path) : $client->post($path, $fields);
        } catch (ConnectionException) {
            $this->fail(502, 'Could not reach Task Manager. Please try again.');
        } finally {
            foreach ($streams as $stream) {
                if (is_resource($stream)) {
                    fclose($stream);
                }
            }
        }

        if ($response->status() === 422) {
            $this->fail(422, $response->json('message') ?? 'Check the ticket details.', $response->json('errors') ?? []);
        }
        if ($response->notFound()) {
            $this->fail(404, 'Task Manager could not find this item.');
        }
        if (! $response->successful() || ! is_array($response->json('data'))) {
            $this->fail(502, 'Task Manager is unavailable. Please try again.');
        }

        return ['success' => true, 'message' => $response->json('message'), 'data' => $response->json('data')];
    }

    private function cached(string $path, int $seconds): array
    {
        return Cache::remember($this->cacheKey($path), $seconds, fn () => $this->upstream($path));
    }

    public function meta(): array
    {
        return $this->cached('meta', 600);
    }

    public function tickets(): array
    {
        return $this->cached('requests', 60);
    }

    public function ticket(string $id): array
    {
        return $this->upstream("requests/$id");
    }

    public function store(Request $request, BranchContext $branch): JsonResponse
    {
        $validator = Validator::make($request->all(), [
            'title' => 'required|string|max:255',
            'description' => 'required|string|max:10000',
            'task_type' => 'required|string|max:50',
            'priority' => 'nullable|string|max:20',
            'requester_phone' => ['nullable', 'string', 'max:50', 'regex:/^(?:0|\+94)[1-9][0-9]{8}$/'],
            'page_url' => 'nullable|string|url:http,https|max:500',
            'files' => 'sometimes|array|max:5',
            'files.*' => 'required|file|mimes:jpg,jpeg,png,gif,webp,pdf|max:10240',
        ]);
        if ($validator->fails()) {
            $this->fail(422, 'Check the ticket details.', $validator->errors()->toArray());
        }
        $fields = $validator->validated();
        unset($fields['files']);
        $code = $branch->branch()?->code;
        $fields['requester_name'] = $request->user()->name.($code ? " ($code)" : '');
        $fields['requester_email'] = $request->user()->email;

        $result = $this->upstream('requests', array_filter($fields, fn ($value) => $value !== null), $request->file('files', []));
        Cache::forget($this->cacheKey('requests'));

        return response()->json($result, 201);
    }

    private function feed(): array
    {
        $feed = $this->cached('announcements', 30);
        if (! isset($feed['data']['site_id']) || ! is_array($feed['data']['items'] ?? null)) {
            $this->fail(502, 'Task Manager returned an invalid announcement feed.');
        }

        return $feed;
    }

    public function announcements(Request $request): array
    {
        $feed = $this->feed();
        $read = DB::table('helpdesk_reads')->where('user_id', $request->user()->id)
            ->where('site_id', $feed['data']['site_id'])
            ->whereIn('announcement_id', array_column($feed['data']['items'], 'id'))
            ->pluck('announcement_id')->flip();
        foreach ($feed['data']['items'] as &$item) {
            $item['is_read'] = $read->has($item['id']);
        }

        return $feed;
    }

    public function markRead(Request $request, string $id): array
    {
        $feed = $this->feed()['data'];
        if (! collect($feed['items'])->contains('id', $id)) {
            $this->fail(404, 'Announcement not found.');
        }
        DB::table('helpdesk_reads')->insertOrIgnore([
            'user_id' => $request->user()->id, 'site_id' => $feed['site_id'],
            'announcement_id' => $id, 'read_at' => now(),
        ]);

        return ['success' => true, 'message' => 'Marked as read.', 'data' => ['is_read' => true]];
    }
}
