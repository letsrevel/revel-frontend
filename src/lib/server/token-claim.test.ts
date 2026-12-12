import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Cookies } from '@sveltejs/kit';

const eventClaim = vi.hoisted(() => vi.fn());
const orgClaim = vi.hoisted(() => vi.fn());
vi.mock('$lib/api/generated/sdk.gen', () => ({
	organizationClaimInvitation: orgClaim,
	eventpublicdiscoveryClaimInvitation: eventClaim
}));

import {
	claimPendingTokens,
	dropClaimedEventToken,
	setClaimFlashCookie,
	type ClaimResults
} from './token-claim';

interface FakeCookies {
	cookies: Cookies;
	set: ReturnType<typeof vi.fn>;
	del: ReturnType<typeof vi.fn>;
}

function fakeCookies(values: Record<string, string>): FakeCookies {
	const set = vi.fn();
	const del = vi.fn();
	const cookies = {
		get: (name: string) => values[name],
		set,
		delete: del
	} as unknown as Cookies;
	return { cookies, set, del };
}

const fakeFetch = vi.fn() as unknown as typeof fetch;

describe('claimPendingTokens (event token)', () => {
	beforeEach(() => eventClaim.mockReset());

	it('records the claimed token and deletes the cookie with the attributes it was set with', async () => {
		eventClaim.mockResolvedValue({ response: { ok: true }, data: { name: 'Gala', slug: 'gala' } });
		const { cookies, del } = fakeCookies({ pending_event_token: 'et-1' });

		const results = await claimPendingTokens(cookies, 'acc', fakeFetch);

		expect(results.event).toMatchObject({ success: true, token: 'et-1', slug: 'gala' });
		expect(del).toHaveBeenCalledWith(
			'pending_event_token',
			expect.objectContaining({ path: '/', httpOnly: true, sameSite: 'lax' })
		);
	});

	it('records no token for a failed claim', async () => {
		eventClaim.mockResolvedValue({ response: { ok: false }, data: undefined });
		const { cookies } = fakeCookies({ pending_event_token: 'et-1' });

		const results = await claimPendingTokens(cookies, 'acc', fakeFetch);

		expect(results.event).toEqual({ type: 'event', success: false });
	});
});

const profileBlockBody = {
	allowed: false,
	next_step: 'complete_profile',
	reason_code: 'requires_full_profile',
	missing_profile_fields: ['pronouns']
};

describe('claimPendingTokens (organization token, complete profile #1455)', () => {
	beforeEach(() => orgClaim.mockReset());

	it('reports a profile refusal as a fixable failure and still deletes the cookie', async () => {
		orgClaim.mockResolvedValue({ response: { ok: false }, error: profileBlockBody });
		const { cookies, del } = fakeCookies({ pending_org_token: 'ot-secret' });

		const results = await claimPendingTokens(cookies, 'acc', fakeFetch);

		expect(results.organization).toEqual({
			type: 'organization',
			success: false,
			reason: 'complete_profile'
		});
		expect(del).toHaveBeenCalledWith('pending_org_token', expect.anything());
	});

	it('flashes the profile refusal without the token id', () => {
		const { cookies, set } = fakeCookies({});
		setClaimFlashCookie(cookies, {
			organization: { type: 'organization', success: false, reason: 'complete_profile' }
		});

		expect(set).toHaveBeenCalledTimes(1);
		const decoded = Buffer.from(set.mock.calls[0][1] as string, 'base64').toString();
		expect(JSON.parse(decoded)).toEqual([
			{ type: 'organization', success: false, reason: 'complete_profile' }
		]);
		expect(decoded).not.toContain('ot-secret');
	});

	it('does not flash a generic failure', async () => {
		orgClaim.mockResolvedValue({ response: { ok: false }, error: { message: 'expired' } });
		const { cookies } = fakeCookies({ pending_org_token: 'ot-1' });
		const results = await claimPendingTokens(cookies, 'acc', fakeFetch);
		expect(results.organization).toEqual({ type: 'organization', success: false });

		const flash = fakeCookies({});
		setClaimFlashCookie(flash.cookies, results);
		expect(flash.set).not.toHaveBeenCalled();
	});
});

describe('setClaimFlashCookie', () => {
	it('never puts the token id into the client-readable flash cookie', () => {
		const { cookies, set } = fakeCookies({});
		setClaimFlashCookie(cookies, {
			event: { type: 'event', success: true, name: 'Gala', slug: 'gala', token: 'et-secret' }
		});

		const encoded = set.mock.calls[0][1] as string;
		const decoded = Buffer.from(encoded, 'base64').toString();
		expect(decoded).toContain('gala');
		expect(decoded).not.toContain('et-secret');
	});
});

describe('dropClaimedEventToken', () => {
	const claimed: ClaimResults = {
		event: { type: 'event', success: true, token: 'et-1' }
	};

	it('removes the claimed ?et= and keeps the rest of the URL', () => {
		expect(dropClaimedEventToken('/events/acme/gala?et=et-1&tab=info#tickets', claimed)).toBe(
			'/events/acme/gala?tab=info#tickets'
		);
		expect(dropClaimedEventToken('/events/acme/gala?et=et-1', claimed)).toBe('/events/acme/gala');
	});

	it('keeps an ?et= for another token', () => {
		expect(dropClaimedEventToken('/events/acme/gala?et=et-2', claimed)).toBe(
			'/events/acme/gala?et=et-2'
		);
	});

	it('keeps the target when no event token was claimed', () => {
		const failed: ClaimResults = { event: { type: 'event', success: false } };
		expect(dropClaimedEventToken('/events/acme/gala?et=et-1', failed)).toBe(
			'/events/acme/gala?et=et-1'
		);
		expect(dropClaimedEventToken('/events/acme/gala?et=et-1', {})).toBe(
			'/events/acme/gala?et=et-1'
		);
	});

	it.each(['/.//evil.com/x?et=et-1', '/a/..//evil.com?et=et-1', '/%2e//evil.com?et=et-1'])(
		'never turns the safe path %s into a protocol-relative URL',
		(target) => {
			const result = dropClaimedEventToken(target, claimed);
			expect(result.startsWith('//')).toBe(false);
			expect(result).toBe(target.slice(0, target.indexOf('?')));
		}
	);

	it('keeps the other query parts byte for byte', () => {
		expect(dropClaimedEventToken('/events/o/e?tab&q=a%20b&et=et-1&x=1+2', claimed)).toBe(
			'/events/o/e?tab&q=a%20b&x=1+2'
		);
	});

	it('matches an encoded token value', () => {
		const special: ClaimResults = { event: { type: 'event', success: true, token: 'a b/c' } };
		expect(dropClaimedEventToken('/e?et=a%20b%2Fc', special)).toBe('/e');
	});

	it('keeps a target without ?et= as it is', () => {
		expect(dropClaimedEventToken('/dashboard', claimed)).toBe('/dashboard');
	});
});
