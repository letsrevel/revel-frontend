import { describe, it, expect, vi, beforeEach } from 'vitest';

const resolveReturnTarget = vi.hoisted(() => vi.fn());
vi.mock('$lib/server/tenant-canonical', () => ({ resolveReturnTarget }));
vi.mock('$lib/api/generated/sdk.gen', () => ({ accountVerifyEmail: vi.fn() }));
vi.mock('$lib/utils/cookies', async (importOriginal) => ({
	...(await importOriginal<typeof import('$lib/utils/cookies')>()),
	getAccessTokenCookieOptions: () => ({ path: '/' }),
	getRefreshTokenCookieOptions: () => ({ path: '/' })
}));
vi.mock('$lib/server/logger', () => ({
	log: { debug: vi.fn(), warning: vi.fn(), error: vi.fn() }
}));
vi.mock('$lib/seo', () => ({ buildSeo: () => ({}) }));
vi.mock('$lib/seo/server', () => ({ resolveLang: () => 'en' }));

import { accountVerifyEmail } from '$lib/api/generated/sdk.gen';
import { actions } from './+page.server';

const mockedVerify = vi.mocked(accountVerifyEmail);
const fetchFn = vi.fn();

function verifyArgs(search: string) {
	const params = new URL(`http://localhost:5173/verify${search}`).searchParams;
	const body = new FormData();
	body.set('token', params.get('token') ?? '');
	body.set('returnUrl', params.get('returnUrl') ?? '');
	body.set('returnHost', params.get('return_host') ?? '');
	return {
		request: { formData: async () => body },
		cookies: { set: vi.fn(), get: vi.fn(), delete: vi.fn() },
		fetch: fetchFn,
		locals: { tenant: null },
		setHeaders: vi.fn()
	} as unknown as Parameters<typeof actions.verify>[0];
}

async function outcome(search: string): Promise<string | object> {
	try {
		return (await actions.verify(verifyArgs(search))) as object;
	} catch (err) {
		const r = err as { status?: number; location?: string };
		if (r.status === 303 && typeof r.location === 'string') return r.location;
		throw err;
	}
}

beforeEach(() => {
	resolveReturnTarget.mockReset();
	mockedVerify.mockReset();
	mockedVerify.mockResolvedValue({
		data: { user: { id: 'u' }, token: { access: 'acc', refresh: 'ref' } },
		error: undefined,
		response: { ok: true, status: 200 }
	} as never);
});

describe('/verify return_host (#1070)', () => {
	it('offers a Continue button target instead of redirecting (no token, no query)', async () => {
		const returnTo = { origin: 'https://events.acme.org', name: 'Acme' };
		resolveReturnTarget.mockResolvedValue(returnTo);
		const result = await outcome('?token=SECRET&returnUrl=%2Fx&return_host=events.acme.org');
		// Never an automatic redirect to an owner-controlled domain.
		expect(typeof result).toBe('object');
		expect(result).toMatchObject({ success: true, returnTo });
		expect(JSON.stringify(result)).not.toContain('SECRET');
		expect(resolveReturnTarget).toHaveBeenCalledWith('events.acme.org', fetchFn);
	});

	it('keeps today behavior for an invalid return_host', async () => {
		resolveReturnTarget.mockResolvedValue(null);
		expect(await outcome('?token=t&return_host=evil.com%2Fx')).toBe('/account/profile');
		expect(await outcome('?token=t&returnUrl=%2Fx&return_host=a%40b')).toBe('/x');
	});

	it('does not redirect (or validate) when verification fails', async () => {
		mockedVerify.mockResolvedValue({
			data: undefined,
			error: { detail: 'expired' },
			response: { ok: false, status: 400 }
		} as never);
		resolveReturnTarget.mockResolvedValue('https://events.acme.org');
		expect(await outcome('?token=t&return_host=events.acme.org')).toMatchObject({
			success: false
		});
		expect(resolveReturnTarget).not.toHaveBeenCalled();
	});
});
