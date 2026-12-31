import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('$lib/api', () => ({
	eventpublicdetailsGetEvent: vi.fn(),
	eventpublicattendanceGetMyEventStatus: vi.fn(),
	potluckListPotluckItems: vi.fn(),
	permissionMyPermissions: vi.fn(),
	eventpublicdetailsListResources: vi.fn(),
	eventpublicticketsListTiers: vi.fn(),
	eventpublicdiscoveryGetEventTokenDetails: vi.fn(),
	userpreferencesGetGeneralPreferences: vi.fn(),
	eventseriesGetEventSeries: vi.fn(async () => ({ data: { faq: [] }, response: { status: 200 } })),
	organizationGetOrganization: vi.fn(async () => ({
		data: { faq: [{ question: 'Q?', answer: 'A' }] },
		response: { status: 200 }
	}))
}));
const listGuest = vi.hoisted(() => vi.fn());
vi.mock('$lib/api/client', () => ({
	eventpublicguestquestionnaireListGuestQuestionnaires: listGuest
}));
vi.mock('$lib/server/logger', () => ({
	log: { warning: vi.fn(), error: vi.fn(), debug: vi.fn(), info: vi.fn() }
}));
const getTurnstileSiteKey = vi.hoisted(() => vi.fn(async (): Promise<string | null> => null));
vi.mock('$lib/server/features', () => ({ getTurnstileSiteKey }));
vi.mock('$lib/seo', () => ({ buildSeo: vi.fn(() => ({})) }));
vi.mock('$lib/seo/server', () => ({ resolveLang: vi.fn(() => 'en') }));

import {
	eventpublicdetailsGetEvent,
	eventpublicattendanceGetMyEventStatus,
	eventpublicdetailsListResources,
	eventpublicticketsListTiers,
	eventpublicdiscoveryGetEventTokenDetails,
	permissionMyPermissions,
	eventseriesGetEventSeries,
	organizationGetOrganization
} from '$lib/api';
import { log } from '$lib/server/logger';
import { load } from './+page.server';

const getEvent = vi.mocked(eventpublicdetailsGetEvent);
const getStatus = vi.mocked(eventpublicattendanceGetMyEventStatus);
const listResources = vi.mocked(eventpublicdetailsListResources);
const listTiers = vi.mocked(eventpublicticketsListTiers);
const getTokenDetails = vi.mocked(eventpublicdiscoveryGetEventTokenDetails);

const EVENT = {
	id: 'event-1',
	name: 'Test Event',
	slug: 'test-event',
	start: new Date(Date.now() + 86_400_000).toISOString(),
	status: 'open',
	requires_ticket: true,
	organization: { id: 'org-1', slug: 'test-org' }
};

function ok<T>(data: T): { data: T; error: undefined } {
	return { data, error: undefined };
}

/** Minimal stand-in for the SvelteKit load event this loader actually reads. */
function loadEvent(
	options: {
		search?: string;
		cookieToken?: string | null;
		tenant?: { id: string };
		signedIn?: boolean;
	} = {}
): Parameters<typeof load>[0] {
	return {
		params: { id: 'event-1' },
		locals: {
			user: options.signedIn ? { accessToken: 'jwt' } : null,
			tenant: options.tenant ?? null
		},
		fetch: globalThis.fetch,
		url: new URL(`https://letsrevel.io/events/event-1${options.search ?? ''}`),
		request: new Request(`https://letsrevel.io/events/event-1${options.search ?? ''}`),
		setHeaders: vi.fn(),
		cookies: {
			get: vi.fn((name: string) =>
				name === 'pending_event_token' ? (options.cookieToken ?? undefined) : undefined
			)
		}
	} as unknown as Parameters<typeof load>[0];
}

// Backend #923 (8449afb7): the tier listing honours X-Event-Token for
// anonymous viewers — with a granting invitation link it lists the private
// tiers the link unlocks and reports can_purchase honestly. Without the
// header the listing silently falls back to public-only, so the token must
// ride every tier-list fetch: from ?et= on the first navigation, and from the
// pending_event_token cookie (set by hooks.server.ts) on later ones.
describe('event [id] loader — invitation-link token', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		getEvent.mockResolvedValue(ok(EVENT) as never);
		listResources.mockResolvedValue(ok({ results: [] }) as never);
		listTiers.mockResolvedValue(ok([]) as never);
		getTokenDetails.mockResolvedValue(
			ok({ id: 'tok-1', event: 'event-1', grants_invitation: true }) as never
		);
	});

	it('sends X-Event-Token on the tier listing when ?et= is present', async () => {
		await load(loadEvent({ search: '?et=tok-1' }));

		expect(listTiers).toHaveBeenCalledWith(
			expect.objectContaining({
				headers: expect.objectContaining({ 'X-Event-Token': 'tok-1' })
			})
		);
	});

	it('falls back to the pending_event_token cookie when ?et= is absent', async () => {
		getTokenDetails.mockResolvedValue(
			ok({ id: 'tok-2', event: 'event-1', grants_invitation: true }) as never
		);
		await load(loadEvent({ cookieToken: 'tok-2' }));

		expect(listTiers).toHaveBeenCalledWith(
			expect.objectContaining({
				headers: expect.objectContaining({ 'X-Event-Token': 'tok-2' })
			})
		);
	});

	it('treats an empty ?et= as absent and still falls back to the cookie', async () => {
		// URLSearchParams.get('et') returns '' for a bare `?et=`; `??` would
		// keep it and suppress a valid pending_event_token cookie.
		getTokenDetails.mockResolvedValue(
			ok({ id: 'tok-2', event: 'event-1', grants_invitation: true }) as never
		);
		await load(loadEvent({ search: '?et=', cookieToken: 'tok-2' }));

		expect(listTiers).toHaveBeenCalledWith(
			expect.objectContaining({
				headers: expect.objectContaining({ 'X-Event-Token': 'tok-2' })
			})
		);
	});

	it('sends no token header without ?et= or cookie', async () => {
		await load(loadEvent());

		const headers = listTiers.mock.calls[0][0]?.headers ?? {};
		expect(headers).not.toHaveProperty('X-Event-Token');
		expect(getTokenDetails).not.toHaveBeenCalled();
	});

	it('returns the token details when they belong to this event', async () => {
		const result = await load(loadEvent({ search: '?et=tok-1' }));
		expect(result.eventTokenDetails?.id).toBe('tok-1');
	});

	it.each([500, 502, 503, 504])(
		'surfaces an upstream %i as a 503, never a 404 (#890)',
		async (upstreamStatus: number): Promise<void> => {
			// The API client resolves throttled/failing responses as "no data";
			// mapping that to 404 tells a rate-limited visitor (and crawlers)
			// that a live event does not exist.
			getEvent.mockResolvedValue({
				data: undefined,
				error: { detail: 'Request was throttled.' },
				response: new Response(null, { status: upstreamStatus })
			} as never);

			await expect(load(loadEvent())).rejects.toMatchObject({ status: 503 });
		}
	);

	it('passes an upstream 429 through as a 429, never a 404 or 5xx (#1368)', async (): Promise<void> => {
		getEvent.mockResolvedValue({
			data: undefined,
			error: { detail: 'Request was throttled.' },
			response: new Response(null, { status: 429 })
		} as never);

		await expect(load(loadEvent())).rejects.toMatchObject({ status: 429 });
	});

	it('still 404s when the API actually says 404', async (): Promise<void> => {
		getEvent.mockResolvedValue({
			data: undefined,
			error: { detail: 'Not found' },
			response: new Response(null, { status: 404 })
		} as never);

		await expect(load(loadEvent())).rejects.toMatchObject({ status: 404 });
	});

	it('discards token details for another event', async () => {
		// The cookie is global, not event-scoped: a pending token for event A
		// must not surface invitation UI (or ride guest mutations) on event B.
		getTokenDetails.mockResolvedValue(
			ok({ id: 'tok-other', event: 'other-event', grants_invitation: true }) as never
		);
		const result = await load(loadEvent({ cookieToken: 'tok-other' }));
		expect(result.eventTokenDetails).toBeNull();
	});
});

// This route renders the same page as the slug route from its own copy of the loader.
describe('event [id] loader — what decides who can buy a ticket', () => {
	const GOLD = { id: 'gold', name: 'Gold' };
	const SILVER = { id: 'silver', name: 'Silver' };

	beforeEach(() => {
		vi.clearAllMocks();
		getEvent.mockResolvedValue(ok(EVENT) as never);
		listResources.mockResolvedValue(ok({ results: [] }) as never);
		listTiers.mockResolvedValue(ok([{ id: 't1', can_purchase: false }]) as never);
		vi.mocked(permissionMyPermissions).mockResolvedValue(
			ok({
				memberships: {
					other: { status: 'active', tier: SILVER },
					'org-1': { status: 'paused', tier: GOLD }
				},
				organization_permissions: { other: 'owner', 'org-1': { default: {} } }
			}) as never
		);
	});

	it('asks for the tiers as the signed-in person and hands them over unchanged', async () => {
		const result = await load(loadEvent({ signedIn: true }));
		expect(listTiers).toHaveBeenCalledWith(
			expect.objectContaining({
				path: { event_id: 'event-1' },
				headers: { Authorization: 'Bearer jwt' }
			})
		);
		expect(result.ticketTiers).toEqual([{ id: 't1', can_purchase: false }]);
	});

	it('takes the membership and role from the organization of the event', async () => {
		expect(await load(loadEvent({ signedIn: true }))).toMatchObject({
			isAuthenticated: true,
			isMember: true,
			membershipTier: GOLD,
			membershipStatus: 'paused',
			isOwner: false,
			isStaff: true
		});
	});
});

// On a custom domain this route must not render another org's event under the
// tenant's chrome: it hands off to the slug URL, which the tenant routing hook
// re-checks (another org's slug goes to `/`, the tenant's own lands canonically).
describe('event [id] loader — tenant host', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		getEvent.mockResolvedValue(ok(EVENT) as never);
		listResources.mockResolvedValue(ok({ results: [] }) as never);
		listTiers.mockResolvedValue(ok([]) as never);
	});

	it('303s to the slug URL, keeping the query, instead of rendering', async () => {
		await expect(
			load(loadEvent({ search: '?et=tok-1', tenant: { id: 'other-org' } }))
		).rejects.toMatchObject({ status: 303, location: '/events/test-org/test-event?et=tok-1' });
		expect(listTiers).not.toHaveBeenCalled();
	});

	it('still renders on the platform host', async () => {
		const data = await load(loadEvent());
		expect(data).toMatchObject({ event: expect.objectContaining({ id: 'event-1' }) });
	});
});

// Live auth can drop to guest in place after an authenticated SSR, so the site
// key is returned regardless of who loaded the page.
describe('event [id] loader — parent FAQ', () => {
	it('returns the organization FAQ and an empty series FAQ without a series', async () => {
		getEvent.mockResolvedValue(ok(EVENT) as never);
		const data = (await load(loadEvent())) as { seriesFaq: unknown[]; organizationFaq: unknown[] };
		expect(data.seriesFaq).toEqual([]);
		expect(data.organizationFaq).toEqual([{ question: 'Q?', answer: 'A' }]);
	});

	it('returns the series FAQ of an event in a series', async () => {
		getEvent.mockResolvedValue(ok({ ...EVENT, event_series: { id: 'series-9' } }) as never);
		const seriesFaq = [{ question: 'S?', answer: 'series' }];
		vi.mocked(eventseriesGetEventSeries).mockResolvedValueOnce({
			data: { faq: seriesFaq },
			response: { status: 200 }
		} as never);
		const data = (await load(loadEvent())) as { seriesFaq: unknown[] };
		expect(data.seriesFaq).toEqual(seriesFaq);
		expect(eventseriesGetEventSeries).toHaveBeenCalledWith(
			expect.objectContaining({ path: { series_id: 'series-9' } })
		);
	});

	it('still loads, with empty FAQs, when the organization call fails and the series is private', async () => {
		getEvent.mockResolvedValue(ok({ ...EVENT, event_series: { id: 'series-9' } }) as never);
		vi.mocked(organizationGetOrganization).mockRejectedValueOnce(new Error('network'));
		vi.mocked(eventseriesGetEventSeries).mockResolvedValueOnce({
			data: undefined,
			response: { status: 403 }
		} as never);
		const data = (await load(loadEvent())) as { seriesFaq: unknown[]; organizationFaq: unknown[] };
		expect(data.seriesFaq).toEqual([]);
		expect(data.organizationFaq).toEqual([]);
	});
});

describe('event [id] loader — Turnstile site key', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		getEvent.mockResolvedValue(ok(EVENT) as never);
		listResources.mockResolvedValue(ok({ results: [] }) as never);
		listTiers.mockResolvedValue(ok([]) as never);
		getTurnstileSiteKey.mockResolvedValue('site-key');
	});

	it('returns the site key for anonymous and authenticated visitors alike', async () => {
		const anon = await load(loadEvent());
		const event = loadEvent();
		(event.locals as { user: unknown }).user = { accessToken: 'jwt' };
		const authed = await load(event);

		expect(anon).toMatchObject({ turnstileSiteKey: 'site-key' });
		expect(authed).toMatchObject({ turnstileSiteKey: 'site-key' });
	});
});

describe('event [id] loader — "Powered by Revel" flag', () => {
	it('is on for a guest (this route renders the same event page)', async () => {
		getEvent.mockResolvedValue(ok(EVENT) as never);

		const result = (await load(loadEvent())) as { showPoweredBy: boolean };

		expect(result.showPoweredBy).toBe(true);
	});

	it.each([
		['on for a signed-in person who organizes nothing', {}, true],
		['off for a signed-in organizer', { x: 'owner' }, false]
	])('is %s', async (_case, organizations, expected) => {
		getEvent.mockResolvedValue(ok(EVENT) as never);
		vi.mocked(permissionMyPermissions).mockResolvedValue(
			ok({ organization_permissions: organizations }) as never
		);
		const event = loadEvent();
		event.locals.user = { accessToken: 'jwt' } as never;

		const result = (await load(event)) as { showPoweredBy: boolean };

		expect(result.showPoweredBy).toBe(expected);
	});
});

describe('event [id] loader — ended invitation link (#1597)', () => {
	const gone = (status: number) =>
		({
			data: undefined,
			error: { detail: 'x' },
			response: new Response(null, { status })
		}) as never;

	async function thrown(signedIn: boolean): Promise<{ status: number; body: object }> {
		return load(loadEvent({ signedIn })).then(
			() => {
				throw new Error('expected an error');
			},
			(err) => err
		);
	}

	beforeEach(() => {
		vi.clearAllMocks();
		getTurnstileSiteKey.mockResolvedValue('site-key');
	});

	it('gives a guest the event id and the site key on a 410', async () => {
		getEvent.mockResolvedValue(gone(410));

		const err = await thrown(false);

		expect(err.status).toBe(410);
		expect(err.body).toEqual({
			message: expect.any(String),
			endedInvitation: { eventId: 'event-1', turnstileSiteKey: 'site-key' }
		});
	});

	it('adds nothing for a signed-in person', async () => {
		getEvent.mockResolvedValue(gone(410));

		const err = await thrown(true);

		expect(err.status).toBe(410);
		expect(err.body).not.toHaveProperty('endedInvitation');
	});

	it('adds nothing on a 404', async () => {
		getEvent.mockResolvedValue(gone(404));

		const err = await thrown(false);

		expect(err.status).toBe(404);
		expect(err.body).not.toHaveProperty('endedInvitation');
	});
});

describe('event [id] loader: my status (#1622)', () => {
	const STATUS = { rsvp: { status: 'yes' } };

	beforeEach(() => {
		vi.clearAllMocks();
		getEvent.mockResolvedValue(ok(EVENT) as never);
		listResources.mockResolvedValue(ok({ results: [] }) as never);
		listTiers.mockResolvedValue(ok([]) as never);
	});

	async function run(signedIn = true): Promise<Record<string, unknown>> {
		return (await load({
			params: { id: 'event-1' },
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
			eventId: 'event-1',
			upstream_status: status
		});
		expectCleanLogs();
	});

	it('marks a thrown request as failed', async () => {
		getStatus.mockRejectedValue(new Error('tok-secret'));

		expect(await run()).toMatchObject({ userStatus: null, userStatusFailed: true });
		// The exact payload: an `error` field would log the message and the stack.
		expect(log.error).toHaveBeenCalledWith('user_event_status_fetch_failed', {
			eventId: 'event-1',
			errorName: 'Error'
		});
	});

	it.each([401, 403])('does not mark a refusal (%i) as failed', async (status) => {
		answer(status);

		expect(await run()).toMatchObject({ userStatus: null, userStatusFailed: false });
		expect(log.warning).toHaveBeenCalledWith('user_event_status_fetch_failed', {
			eventId: 'event-1',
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

// The confirmation page links here when a guest must answer the questions first (#2118).
describe('event [id] loader: questionnaires for guests', () => {
	const ON = { ...EVENT, can_attend_without_login: true, accept_guest_questionnaires: true };
	const idFrom = async (options: Parameters<typeof loadEvent>[0] = {}): Promise<unknown> =>
		((await load(loadEvent(options))) as { guestQuestionnaireId: unknown }).guestQuestionnaireId;

	beforeEach(() => {
		vi.clearAllMocks();
		getEvent.mockResolvedValue(ok(ON) as never);
		listResources.mockResolvedValue(ok({ results: [] }) as never);
		listTiers.mockResolvedValue(ok([]) as never);
		listGuest.mockResolvedValue(ok({ open: true, questionnaires: [{ id: 'q-1', name: 'Q' }] }));
	});

	it('gives a guest the first questionnaire', async () => {
		expect(await idFrom()).toBe('q-1');
	});

	it.each([
		['the switch is off', { ...ON, accept_guest_questionnaires: false }, {}],
		['the event needs a login', { ...ON, can_attend_without_login: false }, {}],
		['the visitor is signed in', ON, { signedIn: true }]
	])('asks for no list when %s', async (_name, event, options) => {
		getEvent.mockResolvedValue(ok(event) as never);
		expect(await idFrom(options)).toBeNull();
		expect(listGuest).not.toHaveBeenCalled();
	});
});
