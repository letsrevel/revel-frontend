import { describe, it, expect, vi } from 'vitest';
import type { Cookies } from '@sveltejs/kit';
import { pendingInvitationTarget } from './token-claim';

function fakeCookies(initial: Record<string, string> = {}) {
	const jar = new Map<string, string>(Object.entries(initial));
	const deleted: Array<{ name: string; options: Record<string, unknown> }> = [];
	return {
		cookies: {
			get: vi.fn((name: string) => jar.get(name)),
			delete: vi.fn((name: string, options: Record<string, unknown>) => {
				jar.delete(name);
				deleted.push({ name, options });
			})
		} as unknown as Cookies,
		jar,
		deleted
	};
}

describe('pendingInvitationTarget', () => {
	it('returns the target unchanged when no invitation is pending', () => {
		const { cookies } = fakeCookies();
		expect(pendingInvitationTarget(cookies, '/dashboard')).toBe('/dashboard');
	});

	it('sends a pending organization invitation to its confirmation page, keeping the way back', () => {
		const { cookies, jar, deleted } = fakeCookies({ pending_org_token: 'org-tok' });

		const target = pendingInvitationTarget(cookies, '/events/acme/party?x=1');

		expect(target).toBe('/join/org/org-tok?returnUrl=%2Fevents%2Facme%2Fparty%3Fx%3D1');
		// An interrupted redirect must keep the cookie: the join page deletes it.
		expect(jar.get('pending_org_token')).toBe('org-tok');
		expect(deleted).toEqual([]);
	});

	it('sends a pending event invitation to its confirmation page', () => {
		const { cookies, jar } = fakeCookies({ pending_event_token: 'evt-tok' });

		expect(pendingInvitationTarget(cookies, '/dashboard')).toBe(
			'/join/event/evt-tok?returnUrl=%2Fdashboard'
		);
		expect(jar.get('pending_event_token')).toBe('evt-tok');
	});

	it('sends an organization invitation to its join page even from the org page that carries it', () => {
		// The org page offers no claim for a staff invitation, or for a member; the join page does.
		const org = fakeCookies({ pending_org_token: 'org-tok' });
		expect(pendingInvitationTarget(org.cookies, '/org/acme?ot=org-tok')).toBe(
			'/join/org/org-tok?returnUrl=%2Forg%2Facme%3Fot%3Dorg-tok'
		);
	});

	it('sends an event invitation to its join page even from the event page that carries it', () => {
		const event = fakeCookies({ pending_event_token: 'evt tok' });
		expect(pendingInvitationTarget(event.cookies, '/events/acme/party?a=b&et=evt%20tok#t')).toBe(
			'/join/event/evt%20tok?returnUrl=%2Fevents%2Facme%2Fparty%3Fa%3Db%26et%3Devt%2520tok%23t'
		);
		expect(event.jar.get('pending_event_token')).toBe('evt tok');
	});

	it('still prompts when the target carries a different token', () => {
		const { cookies } = fakeCookies({ pending_org_token: 'org-tok' });
		expect(pendingInvitationTarget(cookies, '/org/acme?ot=other')).toBe(
			'/join/org/org-tok?returnUrl=%2Forg%2Facme%3Fot%3Dother'
		);
	});

	it('prompts for the organization first and keeps the event invitation for later', () => {
		const { cookies, jar } = fakeCookies({
			pending_org_token: 'org-tok',
			pending_event_token: 'evt-tok'
		});

		expect(pendingInvitationTarget(cookies, '/dashboard')).toMatch(/^\/join\/org\/org-tok\?/);
		expect(jar.get('pending_event_token')).toBe('evt-tok');
	});

	it.each(['/join/event/evt-A?returnUrl=%2Fevents%2Facme%2Fparty', '/join/org/org-A'])(
		'keeps an explicit join page target (%s) ahead of a pending invitation',
		(target) => {
			const { cookies, jar } = fakeCookies({
				pending_org_token: 'org-B',
				pending_event_token: 'evt-B'
			});
			expect(pendingInvitationTarget(cookies, target)).toBe(target);
			expect(jar.get('pending_org_token')).toBe('org-B');
			expect(jar.get('pending_event_token')).toBe('evt-B');
		}
	);

	it('encodes a hostile token value into one path segment', () => {
		const { cookies } = fakeCookies({ pending_org_token: '../../evil?x=1' });
		const target = pendingInvitationTarget(cookies, '/dashboard');
		expect(target.startsWith('/join/org/..%2F..%2Fevil%3Fx%3D1?returnUrl=')).toBe(true);
	});
});
