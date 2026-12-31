import { describe, it, expect, vi, beforeEach } from 'vitest';

const getBySlugs = vi.hoisted(() => vi.fn());
const myPermissions = vi.hoisted(() => vi.fn());
const listTiers = vi.hoisted(() => vi.fn());
const getStatus = vi.hoisted(() => vi.fn());
const listGuest = vi.hoisted(() => vi.fn());
vi.mock('$lib/api', () => ({
	eventpublicdetailsGetEventBySlugs: getBySlugs,
	eventpublicattendanceGetMyEventStatus: getStatus,
	potluckListPotluckItems: vi.fn(),
	permissionMyPermissions: myPermissions,
	eventpublicdetailsListResources: vi.fn(),
	eventpublicticketsListTiers: listTiers,
	eventpublicdiscoveryGetEventTokenDetails: vi.fn(),
	userpreferencesGetGeneralPreferences: vi.fn()
}));
vi.mock('$lib/api/client', () => ({
	eventpublicguestquestionnaireListGuestQuestionnaires: listGuest
}));
vi.mock('$lib/server/logger', () => ({
	log: { warning: vi.fn(), error: vi.fn(), debug: vi.fn(), info: vi.fn() }
}));
vi.mock('$app/server', () => ({ getRequestEvent: () => ({ setHeaders: vi.fn() }) }));
vi.mock('$lib/server/features', () => ({ getTurnstileSiteKey: vi.fn(async () => 'site-key') }));
const getToken = vi.hoisted(() => vi.fn());
vi.mock('$lib/api/generated/sdk.gen', () => ({
	eventpublicdiscoveryGetEventTokenDetails: getToken
}));
vi.mock('$lib/server/faq', () => ({ startEventParentFaqs: vi.fn(() => ({})) }));
vi.mock('$lib/server/tenant-canonical', () => ({
	canonicalTenantRedirect: vi.fn(),
	serverLinkContext: vi.fn()
}));
vi.mock('$lib/seo', () => ({ buildSeo: vi.fn(() => ({})) }));
vi.mock('$lib/seo/server', () => ({ resolveLang: vi.fn(() => 'en') }));

import { log } from '$lib/server/logger';
import { load } from './+page.server';

async function statusFor(status: number): Promise<number | null> {
	getBySlugs.mockResolvedValue({ data: undefined, response: new Response(null, { status }) });
	try {
		await load({
			params: { org_slug: 'o', event_slug: 'e' },
			locals: { user: null, tenant: null },
			fetch: vi.fn(),
			url: new URL('https://x.example/events/o/e'),
			request: new Request('https://x.example/events/o/e'),
			setHeaders: vi.fn(),
			cookies: { get: () => undefined }
		} as unknown as Parameters<typeof load>[0]);
	} catch (err) {
		return (err as { status: number }).status;
	}
	return null;
}

describe('public event loader upstream status mapping', () => {
	beforeEach(() => getBySlugs.mockReset());

	it.each([400, 401, 403])('keeps an upstream %i as that status, not 404', async (status) => {
		expect(await statusFor(status)).toBe(status);
	});

	it.each([404, 410])('keeps %i unchanged', async (status) => {
		expect(await statusFor(status)).toBe(status);
	});

	it('maps 5xx to 503', async () => {
		expect(await statusFor(502)).toBe(503);
	});
});

describe('public event loader, ended invitation link (#1597)', () => {
	const rejected = { error: { reason: 'expired', event_id: 'ev-1' }, response: { status: 410 } };

	async function goneBody(options: { user?: object | null; et?: string; cookie?: string } = {}) {
		const { user = null, et = '?et=tok', cookie } = options;
		getBySlugs.mockResolvedValue({ response: new Response(null, { status: 410 }) });
		const err = await load({
			params: { org_slug: 'o', event_slug: 'e' },
			locals: { user, tenant: null },
			fetch: vi.fn(),
			url: new URL(`https://x.example/events/o/e${et}`),
			request: new Request('https://x.example/events/o/e'),
			setHeaders: vi.fn(),
			cookies: { get: () => cookie }
		} as unknown as Parameters<typeof load>[0]).then(
			() => {
				throw new Error('expected an error');
			},
			(e) => e as { status: number; body: object }
		);
		expect(err.status).toBe(410);
		return err.body;
	}

	beforeEach(() => {
		getToken.mockReset();
		getToken.mockResolvedValue(rejected);
	});

	it.each([
		['the address', { et: '?et=tok' }],
		['the cookie', { et: '', cookie: 'tok' }]
	])('gives a guest the event id for a link from %s', async (_name, options) => {
		expect(await goneBody(options)).toEqual({
			message: expect.any(String),
			endedInvitation: { eventId: 'ev-1', turnstileSiteKey: 'site-key' }
		});
		expect(getToken.mock.calls[0][0].path).toEqual({ token_id: 'tok' });
	});

	it('adds nothing for a signed-in person', async () => {
		expect(await goneBody({ user: { id: 'u1' } })).not.toHaveProperty('endedInvitation');
		expect(getToken).not.toHaveBeenCalled();
	});

	it.each([
		[
			'has no id',
			() => Promise.resolve({ error: { reason: 'expired' }, response: { status: 410 } })
		],
		['is a 404', () => Promise.resolve({ error: { event_id: 'ev-1' }, response: { status: 404 } })],
		['fails', () => Promise.reject(new Error('network'))]
	])('keeps the plain 410 when the answer for the link %s', async (_name, answer) => {
		getToken.mockImplementation(answer);
		expect(await goneBody()).not.toHaveProperty('endedInvitation');
	});
});

describe('public event loader "Powered by Revel" flag', () => {
	beforeEach(() => {
		getBySlugs.mockReset();
		myPermissions.mockReset();
		getBySlugs.mockResolvedValue({
			data: { id: 'ev', organization: { id: 'org' }, attendee_count: 0 },
			response: new Response(null, { status: 200 })
		});
	});

	async function flag(locals: { user: object | null; tenant: object | null }): Promise<boolean> {
		const result = await load({
			params: { org_slug: 'o', event_slug: 'e' },
			locals,
			fetch: vi.fn(),
			url: new URL('https://x.example/events/o/e'),
			request: new Request('https://x.example/events/o/e'),
			setHeaders: vi.fn(),
			cookies: { get: () => undefined }
		} as unknown as Parameters<typeof load>[0]);
		return (result as { showPoweredBy: boolean }).showPoweredBy;
	}

	const user = { accessToken: 't' };

	it('is on for a guest, without a permissions request', async () => {
		expect(await flag({ user: null, tenant: null })).toBe(true);
		expect(myPermissions).not.toHaveBeenCalled();
	});

	it('is off on a custom domain', async () => {
		expect(await flag({ user: null, tenant: { id: 'org' } })).toBe(false);
	});

	it('follows the permissions of a signed-in person', async () => {
		myPermissions.mockResolvedValue({ data: { organization_permissions: {} } });
		expect(await flag({ user, tenant: null })).toBe(true);
		myPermissions.mockResolvedValue({ data: { organization_permissions: { x: 'owner' } } });
		expect(await flag({ user, tenant: null })).toBe(false);
	});
});

describe('public event loader: what decides who can buy a ticket', () => {
	const EVENT = {
		id: 'ev',
		organization: { id: 'org' },
		attendee_count: 0,
		requires_ticket: true
	};
	const GOLD = { id: 'gold', name: 'Gold' };
	const SILVER = { id: 'silver', name: 'Silver' };
	const TIERS = [{ id: 't1', name: 'Entry', can_purchase: false }];

	beforeEach(() => {
		getBySlugs.mockReset();
		myPermissions.mockReset();
		listTiers.mockReset();
		getBySlugs.mockResolvedValue({ data: EVENT, response: new Response(null, { status: 200 }) });
		listTiers.mockResolvedValue({ data: TIERS });
	});

	async function run(
		options: { signedIn?: boolean; query?: string; cookie?: string } = {}
	): Promise<Record<string, unknown>> {
		const href = `https://x.example/events/o/e${options.query ?? ''}`;
		return (await load({
			params: { org_slug: 'o', event_slug: 'e' },
			locals: { user: options.signedIn ? { accessToken: 'jwt' } : null, tenant: null },
			fetch: vi.fn(),
			url: new URL(href),
			request: new Request(href),
			setHeaders: vi.fn(),
			cookies: {
				get: (name: string) => (name === 'pending_event_token' ? options.cookie : undefined)
			}
		} as unknown as Parameters<typeof load>[0])) as Record<string, unknown>;
	}

	const tierHeaders = (): unknown => listTiers.mock.calls[0][0].headers;

	it('asks for the tiers of this event and hands them over unchanged', async () => {
		const data = await run();
		expect(listTiers).toHaveBeenCalledWith(
			expect.objectContaining({ path: { event_id: 'ev' }, headers: {} })
		);
		expect(data.ticketTiers).toEqual(TIERS);
	});

	it('asks for the tiers as the signed-in person', async () => {
		await run({ signedIn: true });
		expect(tierHeaders()).toEqual({ Authorization: 'Bearer jwt' });
	});

	it.each([
		['the link', { query: '?et=from-link' }, 'from-link'],
		['the cookie', { cookie: 'from-cookie' }, 'from-cookie'],
		['the link before the cookie', { query: '?et=from-link', cookie: 'from-cookie' }, 'from-link'],
		['the cookie when the link is empty', { query: '?et=', cookie: 'from-cookie' }, 'from-cookie']
	])('sends the invitation token from %s', async (_name, options, token) => {
		await run(options);
		expect(tierHeaders()).toEqual({ 'X-Event-Token': token });
	});

	it('takes the membership and role from the organization of the event', async () => {
		myPermissions.mockResolvedValue({
			data: {
				memberships: {
					other: { status: 'active', tier: SILVER },
					org: { status: 'paused', tier: GOLD }
				},
				organization_permissions: { other: 'owner', org: { default: {} } }
			}
		});
		expect(await run({ signedIn: true })).toMatchObject({
			isAuthenticated: true,
			isMember: true,
			membershipTier: GOLD,
			membershipStatus: 'paused',
			isOwner: false,
			isStaff: true
		});
	});

	it('gives no standing for a membership or role in another organization', async () => {
		myPermissions.mockResolvedValue({
			data: {
				memberships: { other: { status: 'active', tier: SILVER } },
				organization_permissions: { other: 'owner' }
			}
		});
		expect(await run({ signedIn: true })).toMatchObject({
			isMember: false,
			membershipTier: null,
			membershipStatus: null,
			isOwner: false,
			isStaff: false
		});
	});

	it('recognizes the owner', async () => {
		myPermissions.mockResolvedValue({
			data: { memberships: {}, organization_permissions: { org: 'owner' } }
		});
		expect(await run({ signedIn: true })).toMatchObject({ isOwner: true, isStaff: false });
	});
});

describe('public event loader: my status (#1622)', () => {
	const STATUS = { rsvp: { status: 'yes' } };

	beforeEach(() => {
		vi.clearAllMocks();
		getBySlugs.mockResolvedValue({
			data: { id: 'ev', organization: { id: 'org' }, attendee_count: 0 },
			response: new Response(null, { status: 200 })
		});
	});

	async function run(signedIn = true): Promise<Record<string, unknown>> {
		return (await load({
			params: { org_slug: 'o', event_slug: 'e' },
			locals: { user: signedIn ? { accessToken: 'tok-secret' } : null, tenant: null },
			fetch: vi.fn(),
			url: new URL('https://x.example/events/o/e'),
			request: new Request('https://x.example/events/o/e'),
			setHeaders: vi.fn(),
			cookies: { get: () => undefined }
		} as unknown as Parameters<typeof load>[0])) as Record<string, unknown>;
	}

	function answer(status: number | undefined): void {
		getStatus.mockResolvedValue(
			(status === undefined
				? { error: {}, response: undefined }
				: {
						error: { detail: 'secret upstream body' },
						response: new Response(null, { status })
					}) as never
		);
	}

	function expectCleanLogs(): void {
		const calls = JSON.stringify([
			...vi.mocked(log.error).mock.calls,
			...vi.mocked(log.warning).mock.calls
		]);
		expect(calls).not.toContain('tok-secret');
		expect(calls).not.toContain('secret upstream body');
	}

	it('returns the status', async () => {
		getStatus.mockResolvedValue({ data: STATUS, response: new Response(null) } as never);

		expect(await run()).toMatchObject({ userStatus: STATUS, userStatusFailed: false });
	});

	it.each([undefined, 200, 429, 500, 503])('marks upstream %s as failed', async (status) => {
		answer(status);

		expect(await run()).toMatchObject({ userStatus: null, userStatusFailed: true });
		expect(log.error).toHaveBeenCalledWith('user_event_status_fetch_failed', {
			eventId: 'ev',
			upstream_status: status
		});
		expectCleanLogs();
	});

	it('marks a thrown request as failed', async () => {
		getStatus.mockRejectedValue(new Error('tok-secret'));

		expect(await run()).toMatchObject({ userStatus: null, userStatusFailed: true });
		// The exact payload: an `error` field would log the message and the stack.
		expect(log.error).toHaveBeenCalledWith('user_event_status_fetch_failed', {
			eventId: 'ev',
			errorName: 'Error'
		});
	});

	it.each([401, 403])('does not mark a refusal (%i) as failed', async (status) => {
		answer(status);

		expect(await run()).toMatchObject({ userStatus: null, userStatusFailed: false });
		expect(log.warning).toHaveBeenCalledWith('user_event_status_fetch_failed', {
			eventId: 'ev',
			upstream_status: status
		});
		expect(log.error).not.toHaveBeenCalledWith('user_event_status_fetch_failed', expect.anything());
		expectCleanLogs();
	});

	it('makes no request for a guest', async () => {
		expect(await run(false)).toMatchObject({ userStatus: null, userStatusFailed: false });
		expect(getStatus).not.toHaveBeenCalled();
	});
});

describe('public event loader: questionnaires for guests', () => {
	const ok = new Response(null, { status: 200 });

	function eventWith(extra: Record<string, unknown>) {
		getBySlugs.mockResolvedValue({
			data: {
				id: 'ev',
				organization: { id: 'org' },
				can_attend_without_login: true,
				accept_guest_questionnaires: true,
				...extra
			},
			response: ok
		});
	}

	async function guestId(user: object | null = null, et = '') {
		const result = await load({
			params: { org_slug: 'o', event_slug: 'e' },
			locals: { user, tenant: null },
			fetch: vi.fn(),
			url: new URL(`https://x.example/events/o/e${et}`),
			request: new Request('https://x.example/events/o/e'),
			setHeaders: vi.fn(),
			cookies: { get: () => undefined }
		} as unknown as Parameters<typeof load>[0]);
		return (result as { guestQuestionnaireId: string | null }).guestQuestionnaireId;
	}

	beforeEach(() => {
		getBySlugs.mockReset();
		listGuest.mockReset();
		listGuest.mockResolvedValue({
			data: { open: true, questionnaires: [{ id: 'q1' }, { id: 'q2' }] },
			response: ok
		});
		eventWith({});
	});

	it('gives the first questionnaire of an open list, asked with the invitation token', async () => {
		expect(await guestId(null, '?et=tok')).toBe('q1');
		expect(listGuest).toHaveBeenCalledWith({
			fetch: expect.anything(),
			path: { event_id: 'ev' },
			headers: { 'X-Event-Token': 'tok' },
			signal: expect.any(AbortSignal)
		});
	});

	it.each([
		['attending without login is off', { can_attend_without_login: false }],
		['the switch is off', { accept_guest_questionnaires: false }]
	])('sends no request when %s', async (_name, extra) => {
		eventWith(extra);
		expect(await guestId()).toBeNull();
		expect(listGuest).not.toHaveBeenCalled();
	});

	it('sends no request for a signed-in person', async () => {
		expect(await guestId({ accessToken: 'jwt' })).toBeNull();
		expect(listGuest).not.toHaveBeenCalled();
	});

	it.each([
		['closed', { data: { open: false, questionnaires: [{ id: 'q1' }] }, response: ok }],
		['empty', { data: { open: true, questionnaires: [] }, response: ok }],
		['refused', { error: { detail: 'no' }, response: new Response(null, { status: 500 }) }]
	])('gives null when the list is %s', async (_name, answer) => {
		listGuest.mockResolvedValue(answer);
		expect(await guestId()).toBeNull();
	});

	it('keeps the page when the request throws', async () => {
		listGuest.mockRejectedValue(new Error('network'));
		expect(await guestId()).toBeNull();
	});
});
