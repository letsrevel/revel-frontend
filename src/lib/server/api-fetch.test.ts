import { describe, it, expect, vi, beforeEach } from 'vitest';

const mocks = vi.hoisted(() => ({
	event: null as { fetch: typeof fetch } | null
}));

vi.mock('$app/server', () => ({
	getRequestEvent: () => {
		if (!mocks.event) throw new Error('Can only read the current request event inside a request');
		return mocks.event;
	}
}));
vi.mock('$app/environment', () => ({ browser: false, building: false, dev: false }));
vi.mock('$lib/config/api', () => ({ API_BASE_URL: 'https://api.example.com' }));

import { accountMe, client } from '$lib/api/client';
import { installRequestScopedFetch, requestScopedFetch } from './api-fetch';

describe('server-side SDK calls use the request-scoped fetch (#1498)', () => {
	beforeEach(() => {
		mocks.event = null;
		vi.restoreAllMocks();
	});

	it('routes an SDK call made without an explicit fetch through event.fetch', async () => {
		installRequestScopedFetch(client);
		const eventFetch = vi.fn(async () => Response.json({ id: 'u1' }));
		const globalFetch = vi.spyOn(globalThis, 'fetch');
		mocks.event = { fetch: eventFetch as unknown as typeof fetch };

		await accountMe();

		expect(eventFetch).toHaveBeenCalledTimes(1);
		const [req] = eventFetch.mock.calls[0] as unknown as [Request];
		expect(req.url).toBe('https://api.example.com/api/account/me');
		expect(globalFetch).not.toHaveBeenCalled();
	});

	it('falls back to the global fetch outside a request', async () => {
		const globalFetch = vi
			.spyOn(globalThis, 'fetch')
			.mockResolvedValue(Response.json({ ok: true }));

		await requestScopedFetch('https://api.example.com/api/version');

		expect(globalFetch).toHaveBeenCalledWith('https://api.example.com/api/version', undefined);
	});

	it('keeps an explicitly passed fetch', async () => {
		installRequestScopedFetch(client);
		const eventFetch = vi.fn(async () => Response.json({}));
		const explicit = vi.fn(async () => Response.json({ id: 'u1' }));
		mocks.event = { fetch: eventFetch as unknown as typeof fetch };

		await accountMe({ fetch: explicit as unknown as typeof fetch });

		expect(explicit).toHaveBeenCalledTimes(1);
		expect(eventFetch).not.toHaveBeenCalled();
	});

	it('sends the zstd retry through event.fetch too', async () => {
		installRequestScopedFetch(client);
		const zstd = new Response('x', { headers: { 'content-encoding': 'zstd' } });
		const eventFetch = vi
			.fn()
			.mockResolvedValueOnce(zstd)
			.mockResolvedValueOnce(Response.json({ id: 'u1' }));
		const globalFetch = vi.spyOn(globalThis, 'fetch');
		mocks.event = { fetch: eventFetch as unknown as typeof fetch };

		await accountMe();

		expect(eventFetch).toHaveBeenCalledTimes(2);
		const [retry] = eventFetch.mock.calls[1] as unknown as [Request];
		expect(retry.headers.get('accept-encoding')).toBe('identity');
		expect(globalFetch).not.toHaveBeenCalled();
	});
});
