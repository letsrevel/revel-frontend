import { describe, it, expect, vi } from 'vitest';
import { handleTokenCapture, isInvitationCapturePath } from './invitation-capture';

describe('isInvitationCapturePath', () => {
	it.each([
		['/org/acme', false],
		['/org/acme/', false],
		['/events/a/b', false],
		['/join/org/x', false],
		['/join/event/x', false],
		['/', true]
	])('accepts %s', (path, isTenantOnly) => {
		expect(isInvitationCapturePath(path, true)).toBe(true);
		expect(isInvitationCapturePath(path, false)).toBe(!isTenantOnly);
	});

	it.each([
		'/login',
		'/dashboard',
		'/orgs',
		'/organizations',
		'/eventsx',
		'/org',
		'/events',
		'/joinx/a'
	])('rejects %s', (path) => {
		expect(isInvitationCapturePath(path, true)).toBe(false);
		expect(isInvitationCapturePath(path, false)).toBe(false);
	});
});

describe('handleTokenCapture', () => {
	async function run(path: string, tenant: unknown = null) {
		const set = vi.fn();
		const event = {
			url: new URL(`https://example.test${path}`),
			locals: { tenant },
			cookies: { set }
		} as unknown as Parameters<typeof handleTokenCapture>[0]['event'];
		const resolve = vi.fn(async () => new Response('ok'));
		await handleTokenCapture({ event, resolve });
		expect(resolve).toHaveBeenCalledOnce();
		return set.mock.calls.map(([name, value]) => [name, value]);
	}

	it.each(['/login?ot=o1&et=e1', '/dashboard?ot=o1&et=e1', '/?ot=o1&et=e1'])(
		'captures no invitation token on %s (platform host)',
		async (path) => {
			const names = (await run(path)).map(([name]) => name);
			expect(names).not.toContain('pending_org_token');
			expect(names).not.toContain('pending_event_token');
		}
	);

	it('captures invitation tokens on invitation pages', async () => {
		expect(await run('/org/acme?ot=o1')).toContainEqual(['pending_org_token', 'o1']);
		expect(await run('/events/acme/party?et=e1')).toContainEqual(['pending_event_token', 'e1']);
	});

	it('captures on the root only on a tenant host', async () => {
		expect(await run('/?ot=o1', { slug: 'acme' })).toContainEqual(['pending_org_token', 'o1']);
	});

	it('keeps capturing the referral code on every path', async () => {
		expect(await run('/login?ref=r1')).toContainEqual(['referral_code', 'r1']);
	});
});
