import { describe, it, expect } from 'vitest';
import { GET } from './+server';

type Event = Parameters<typeof GET>[0];

function call(cookies: Record<string, string>, query = ''): Promise<Response> {
	const event = {
		cookies: { get: (name: string) => cookies[name] },
		url: new URL(`http://localhost:5173/api/auth/session-token${query}`)
	} as unknown as Event;
	return Promise.resolve(GET(event));
}

async function status(promise: Promise<Response>): Promise<number> {
	try {
		return (await promise).status;
	} catch (err) {
		return (err as { status: number }).status;
	}
}

describe('GET /api/auth/session-token', () => {
	it('returns the access-cookie token with no-store', async () => {
		const res = await call({ access_token: 'A', refresh_token: 'R' }, '?renewable=1');
		expect(res.status).toBe(200);
		expect(await res.json()).toEqual({ access: 'A' });
		expect(res.headers.get('Cache-Control')).toBe('no-store, private');
	});

	it('401s without an access cookie', async () => {
		expect(await status(call({ refresh_token: 'R' }, '?renewable=1'))).toBe(401);
	});

	// A custom-domain session after a browser close (session-only refresh cookie
	// gone), or a tab whose cookies another tab replaced with an impersonation:
	// the client must fall back to a refresh, which signs it out as before.
	it('401s for a renewable session whose refresh cookie is gone', async () => {
		expect(await status(call({ access_token: 'A' }, '?renewable=1'))).toBe(401);
	});

	it('serves an impersonation session, which has no refresh cookie', async () => {
		expect(await status(call({ access_token: 'A' }))).toBe(200);
	});
});
