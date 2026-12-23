import { describe, it, expect, vi, beforeEach } from 'vitest';

const api = vi.hoisted(() => ({ call: vi.fn() }));
vi.mock('$lib/api/generated/sdk.gen', () => ({ ownershiptransfersConfirmTransfer: api.call }));
vi.mock('$lib/server/logger', () => ({ log: { error: vi.fn(), warning: vi.fn() } }));

import { strictSetHeaders } from '$lib/test-utils/strict-set-headers';
import { load, actions } from './+page.server';

const reply = (status: number, error?: unknown) => ({
	data: status < 300 ? {} : undefined,
	error,
	response: new Response(null, { status })
});

function loadEvent(flag: boolean | undefined) {
	const setHeaders = vi.fn();
	return {
		setHeaders,
		event: {
			parent: async () => ({ features: { ownership_transfer: flag } }),
			setHeaders
		} as unknown as Parameters<typeof load>[0]
	};
}

function run(token: string | null) {
	const body = new FormData();
	if (token !== null) body.set('token', token);
	return actions.confirm({
		request: new Request('http://localhost/x', { method: 'POST', body }),
		fetch: vi.fn()
	} as unknown as Parameters<typeof actions.confirm>[0]);
}

beforeEach(() => api.call.mockReset());

describe('confirm link page load', () => {
	it('is a 404 while the flag is off', async () => {
		await expect(load(loadEvent(false).event)).rejects.toMatchObject({ status: 404 });
		await expect(load(loadEvent(undefined).event)).rejects.toMatchObject({ status: 404 });
	});

	it('sets no-store and strict-origin headers and calls no API', async () => {
		const { event, setHeaders } = loadEvent(true);
		await load(event);
		expect(setHeaders).toHaveBeenCalledWith({
			'Referrer-Policy': 'strict-origin',
			'Cache-Control': 'no-store'
		});
		expect(api.call).not.toHaveBeenCalled();
	});
});

describe('confirm action', () => {
	it('posts the token and reports success', async () => {
		api.call.mockResolvedValue(reply(200));
		const out = await run('tok-1');
		expect(out).toEqual({ success: true });
		expect(api.call.mock.calls[0][0].body).toEqual({ token: 'tok-1' });
	});

	it('maps invalid_token to our copy and never the backend detail', async () => {
		api.call.mockResolvedValue(reply(400, { detail: 'RAW BACKEND TEXT', code: 'invalid_token' }));
		const out = (await run('tok-1')) as { status: number; data: { error: string } };
		expect(out.status).toBe(400);
		expect(out.data.error).toContain('not valid any more');
		expect(JSON.stringify(out)).not.toContain('RAW BACKEND TEXT');
		expect(JSON.stringify(out)).not.toContain('tok-1');
	});

	it('maps a 429 to a throttle message', async () => {
		api.call.mockResolvedValue(reply(429, { detail: 'slow down' }));
		const out = (await run('tok-1')) as { status: number; data: { error: string } };
		expect(out.status).toBe(429);
		expect(out.data.error).toMatch(/too many attempts/i);
	});

	it('makes no API call without a token', async () => {
		const out = (await run(null)) as { status: number };
		expect(out.status).toBe(400);
		expect(api.call).not.toHaveBeenCalled();
	});
});

describe('confirm link page native POST', () => {
	it.each([200, 400])(
		'runs the action then the load without a repeated header (%i)',
		async (status) => {
			api.call.mockResolvedValue(reply(status, { detail: 'x' }));
			const { headers, setHeaders } = strictSetHeaders();
			const body = new FormData();
			body.set('token', 'tok-1');
			await actions.confirm({
				request: new Request('http://localhost/x?/confirm', { method: 'POST', body }),
				fetch: vi.fn(),
				setHeaders
			} as unknown as Parameters<typeof actions.confirm>[0]);
			await load({
				parent: async () => ({ features: { ownership_transfer: true } }),
				setHeaders,
				url: new URL('http://localhost/x?/confirm')
			} as unknown as Parameters<typeof load>[0]);
			expect(headers).toEqual({ 'cache-control': 'no-store', 'referrer-policy': 'strict-origin' });
		}
	);
});
