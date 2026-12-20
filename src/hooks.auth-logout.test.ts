import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('$env/dynamic/private', () => ({ env: {} }));
vi.mock('$lib/config/api', () => ({ API_BASE_URL: 'https://api.example.com' }));
vi.mock('$lib/server/metrics', () => ({ startMetricsServer: vi.fn() }));

const tokenRefreshMock = vi.hoisted(() => vi.fn());
vi.mock('$lib/api/generated', () => ({ tokenRefresh: tokenRefreshMock }));

vi.mock('$lib/server/logger', () => ({
	log: { warning: vi.fn(), error: vi.fn(), info: vi.fn(), debug: vi.fn() }
}));

import { log } from '$lib/server/logger';
import { handleAuth } from './hooks.server';

function run(
	method: string,
	pathname: string,
	rememberMe?: string,
	locals: Record<string, unknown> = {}
) {
	const cookies = {
		get: vi.fn((name: string) =>
			name === 'refresh_token'
				? 'RT-original'
				: name === 'access_token'
					? 'not-a-jwt'
					: name === 'remember_me'
						? rememberMe
						: undefined
		),
		set: vi.fn(),
		delete: vi.fn()
	};
	const resolve = vi.fn(async () => new Response('ok'));
	return {
		cookies,
		promise: handleAuth({
			event: {
				cookies,
				locals,
				request: new Request(`http://localhost:5173${pathname}`, { method }),
				url: new URL(`http://localhost:5173${pathname}`),
				params: {},
				fetch: vi.fn()
			},
			resolve
		} as unknown as Parameters<typeof handleAuth>[0])
	};
}

describe('handleAuth: POST /logout', () => {
	beforeEach(() => {
		tokenRefreshMock.mockReset();
		tokenRefreshMock.mockResolvedValue({ data: undefined, error: { detail: 'x' } });
	});

	it('does not rotate the refresh token and leaves the original cookie alone', async () => {
		const { cookies, promise } = run('POST', '/logout');
		await promise;
		expect(tokenRefreshMock).not.toHaveBeenCalled();
		expect(cookies.set).not.toHaveBeenCalled();
		expect(cookies.delete).not.toHaveBeenCalled();
	});

	it('still refreshes on a GET /logout and on other POSTs', async () => {
		await run('GET', '/logout').promise;
		await run('POST', '/login').promise;
		expect(tokenRefreshMock).toHaveBeenCalledTimes(2);
	});
});

describe('handleAuth: failed refresh logging', () => {
	beforeEach(() => {
		tokenRefreshMock.mockReset();
		tokenRefreshMock.mockResolvedValue({ data: undefined, error: { detail: 'x' } });
		vi.mocked(log.warning).mockClear();
	});

	it('logs token_refresh_failed with the raw remember_me flag', async () => {
		await run('GET', '/', 'true').promise;
		expect(log.warning).toHaveBeenCalledWith(
			'token_refresh_failed',
			expect.objectContaining({ remember_me: true })
		);

		vi.mocked(log.warning).mockClear();
		await run('GET', '/', 'false').promise;
		expect(log.warning).toHaveBeenCalledWith(
			'token_refresh_failed',
			expect.objectContaining({ remember_me: false })
		);
	});
});

describe('handleAuth: SSR refresh cookie persistence', () => {
	const access = `h.${btoa(JSON.stringify({ user_id: 'u1', exp: 9_999_999_999 }))}.s`;

	beforeEach(() => {
		tokenRefreshMock.mockReset();
		tokenRefreshMock.mockResolvedValue({
			data: { access, refresh: 'RT-rotated' },
			error: undefined
		});
	});

	function refreshCookie(cookies: ReturnType<typeof run>['cookies'], name: string) {
		const call = cookies.set.mock.calls.find(([n]) => n === name);
		if (!call) throw new Error(`${name} not set`);
		return { value: call[1] as string, options: call[2] as { maxAge?: number } };
	}

	it('keeps a remembered session for 30 days', async () => {
		const { cookies, promise } = run('GET', '/', 'true');
		await promise;
		expect(refreshCookie(cookies, 'refresh_token').options.maxAge).toBe(60 * 60 * 24 * 30);
		expect(refreshCookie(cookies, 'remember_me').value).toBe('true');
	});

	it('slides a non-remembered session to 24 hours on every rotation', async () => {
		for (const flag of ['false', undefined]) {
			const { cookies, promise } = run('GET', '/', flag);
			await promise;
			expect(refreshCookie(cookies, 'refresh_token').options.maxAge).toBe(60 * 60 * 24);
			expect(refreshCookie(cookies, 'remember_me').value).toBe('false');
		}
	});

	it('keeps the refresh cookie session-only on a tenant host, even when remembered', async () => {
		const { cookies, promise } = run('GET', '/', 'true', { tenant: { id: 'org' } });
		await promise;
		expect(refreshCookie(cookies, 'refresh_token').options.maxAge).toBeUndefined();
		expect(refreshCookie(cookies, 'remember_me').value).toBe('false');
	});
});
