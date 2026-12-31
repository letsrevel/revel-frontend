import { describe, it, expect, vi, beforeEach } from 'vitest';
import * as m from '$lib/paraglide/messages.js';

const getBySlugs = vi.hoisted(() => vi.fn());
const getQuestionnaire = vi.hoisted(() => vi.fn());
const listPublic = vi.hoisted(() => vi.fn());
const getToken = vi.hoisted(() => vi.fn());
vi.mock('$lib/api/client', () => ({
	eventpublicdetailsGetEventBySlugs: getBySlugs,
	eventpublicattendanceGetQuestionnaire: getQuestionnaire,
	eventpublicguestquestionnaireListGuestQuestionnaires: listPublic,
	eventpublicdiscoveryGetEventTokenDetails: getToken
}));
vi.mock('$lib/server/logger', () => ({
	log: { warning: vi.fn(), error: vi.fn(), debug: vi.fn(), info: vi.fn() }
}));
vi.mock('$app/server', () => ({ getRequestEvent: () => ({ setHeaders: vi.fn() }) }));
vi.mock('$lib/server/features', () => ({ getTurnstileSiteKey: vi.fn(async () => 'site-key') }));
vi.mock('$lib/server/tenant-canonical', () => ({ canonicalTenantRedirect: vi.fn() }));

import { load } from './+page.server';

const PAGE = '/events/o/e/questionnaire/q-1';

function ok(data: unknown): { data: unknown; response: Response } {
	return { data, response: new Response(null, { status: 200 }) };
}

function failed(status: number): { data: undefined; error: object; response: Response } {
	return { data: undefined, error: {}, response: new Response(null, { status }) };
}

/** How the client reports a network failure: it does not throw. */
function noAnswer(): { data: undefined; error: Error; response: undefined } {
	return { data: undefined, error: new TypeError('fetch failed'), response: undefined };
}

function eventData(overrides: Record<string, unknown> = {}): Record<string, unknown> {
	return {
		id: 'ev-1',
		name: 'Party',
		slug: 'e',
		requires_ticket: false,
		require_ticket_names: true,
		can_attend_without_login: true,
		accept_guest_questionnaires: true,
		start: '2999-06-01T18:00:00Z',
		apply_before: null,
		organization: { name: 'Org', slug: 'o', brand_theme: null },
		...overrides
	};
}

function questionnaire(id: string, extra: object = {}): object {
	return { id, name: `Name ${id}`, evaluation_mode: 'manual', ...extra };
}

function list(open: boolean, ids: string[] = ['q-1', 'q-2']): void {
	listPublic.mockResolvedValue(
		ok({ open, questionnaires: ids.map((id) => ({ id, name: `Name ${id}` })) })
	);
}

interface Visit {
	user?: object | null;
	query?: string;
	cookie?: string;
	id?: string;
}

interface Loaded {
	event: Record<string, unknown>;
	questionnaire: { id: string; name: string };
	guest: { state: string; questionnaires?: { id: string }[]; eventToken?: string | null } | null;
	turnstileSiteKey: string | null;
}

async function visit({ user = null, query = '', cookie, id = 'q-1' }: Visit = {}): Promise<Loaded> {
	const result = await load({
		params: { org_slug: 'o', event_slug: 'e', id },
		locals: { user, tenant: null },
		fetch: vi.fn(),
		url: new URL(`https://x.example/events/o/e/questionnaire/${id}${query}`),
		cookies: { get: () => cookie }
	} as unknown as Parameters<typeof load>[0]);
	return result as unknown as Loaded;
}

interface Thrown {
	status: number;
	location?: string;
	body?: { message: string };
}

async function thrownBy(options: Visit = {}): Promise<Thrown> {
	try {
		await visit(options);
	} catch (err) {
		return err as Thrown;
	}
	throw new Error('expected the load to throw');
}

const loginTo = (path: string): object => ({
	status: 302,
	location: `/login?returnUrl=${encodeURIComponent(path)}`
});

const NOT_FOUND = { status: 404, body: { message: m['serverErrors.common.eventNotFound']() } };

beforeEach(() => {
	getBySlugs.mockReset().mockResolvedValue(ok(eventData()));
	getQuestionnaire
		.mockReset()
		.mockImplementation(async ({ path }) => ok(questionnaire(path.questionnaire_id)));
	listPublic.mockReset();
	list(true);
	getToken.mockReset().mockResolvedValue(ok({ event: 'ev-1' }));
});

describe('questionnaire loader, signed-in person', () => {
	const user = { accessToken: 'jwt' };

	it('makes the same requests as before, with no list request and no invitation token', async () => {
		getBySlugs.mockResolvedValue(ok(eventData({ accept_guest_questionnaires: false })));

		const data = await visit({ user, query: '?et=tok', cookie: 'tok' });

		expect(data.guest).toBeNull();
		expect(data.questionnaire.id).toBe('q-1');
		expect(data.event.require_ticket_names).toBe(true);
		expect(getBySlugs).toHaveBeenCalledTimes(1);
		expect(getBySlugs.mock.calls[0][0].headers).toEqual({ Authorization: 'Bearer jwt' });
		expect(getQuestionnaire).toHaveBeenCalledTimes(1);
		expect(getQuestionnaire.mock.calls[0][0].headers).toEqual({ Authorization: 'Bearer jwt' });
		expect(listPublic).not.toHaveBeenCalled();
		expect(getToken).not.toHaveBeenCalled();
	});

	it('goes to the event page with the invitation link when the event is hidden without it', async () => {
		getBySlugs.mockResolvedValue(failed(404));
		expect(await thrownBy({ user, query: '?et=tok%2F1' })).toMatchObject({
			status: 302,
			location: '/events/o/e?et=tok%2F1'
		});
	});

	it('keeps the 404 without an invitation link in the URL', async () => {
		getBySlugs.mockResolvedValue(failed(404));
		expect(await thrownBy({ user, cookie: 'tok' })).toMatchObject(NOT_FOUND);
	});

	it('keeps the 404 for a 410 of the event', async () => {
		getBySlugs.mockResolvedValue(failed(410));
		expect(await thrownBy({ user })).toMatchObject(NOT_FOUND);
	});
});

describe('questionnaire loader, guest who must log in', () => {
	it.each([
		['the guest switch is off', { accept_guest_questionnaires: false }],
		['the event needs a login', { can_attend_without_login: false }]
	])('redirects with one event request when %s', async (_name, overrides) => {
		getBySlugs.mockResolvedValue(ok(eventData(overrides)));

		expect(await thrownBy()).toMatchObject(loginTo(PAGE));
		expect(getBySlugs).toHaveBeenCalledTimes(1);
		expect(listPublic).not.toHaveBeenCalled();
		expect(getQuestionnaire).not.toHaveBeenCalled();
		expect(getToken).not.toHaveBeenCalled();
	});

	it.each(['/events/o/series/s?qpass=p-1', '/dashboard/passes'])(
		'redirects a series pass flow (%s) with no further request',
		async (target) => {
			const query = `?returnUrl=${encodeURIComponent(target)}`;

			expect(await thrownBy({ query })).toMatchObject(loginTo(PAGE + query));
			expect(listPublic).not.toHaveBeenCalled();
		}
	);

	it.each(['/org/o', '//evil.example/events/x'])(
		'does not take %s for a series pass',
		async (target) => {
			const data = await visit({ query: `?returnUrl=${encodeURIComponent(target)}` });
			expect(data.guest?.state).toBe('open');
		}
	);

	it('redirects a questionnaire that is not in the list, as a feedback one', async () => {
		expect(await thrownBy({ id: 'q-feedback' })).toMatchObject(
			loginTo('/events/o/e/questionnaire/q-feedback')
		);
		expect(getQuestionnaire).not.toHaveBeenCalled();
	});

	it('redirects when the list is refused', async () => {
		listPublic.mockResolvedValue(failed(403));
		expect(await thrownBy()).toMatchObject(loginTo(PAGE));
	});
});

describe('questionnaire loader, hidden event and errors', () => {
	it.each([
		['without a token', {}],
		['with a wrong token', { query: '?et=wrong' }],
		['with the token of another event', { cookie: 'other-event' }]
	])('gives the same 404 %s', async (_name, options: Visit) => {
		getBySlugs.mockResolvedValue(failed(404));

		expect(await thrownBy(options)).toMatchObject(NOT_FOUND);
		expect(listPublic).not.toHaveBeenCalled();
	});

	it('answers an ended invitation link with a plain 410', async () => {
		getBySlugs.mockResolvedValue(failed(410));

		const thrown = await thrownBy({ query: '?et=tok' });

		expect(thrown.status).toBe(410);
		expect(thrown.body).toEqual({
			message: m['serverErrors.common.invitationLinkInvalid']()
		});
		expect(getToken).not.toHaveBeenCalled();
	});

	it.each([
		['event', getBySlugs, 502, 503],
		['event', getBySlugs, 429, 429],
		['list', listPublic, 500, 503],
		['list', listPublic, 429, 429],
		['questionnaire', getQuestionnaire, 500, 503],
		['questionnaire', getQuestionnaire, 404, 404]
	])('maps a failed %s request (%#)', async (_name, request, upstream, expected) => {
		request.mockReset().mockResolvedValue(failed(upstream));
		expect((await thrownBy()).status).toBe(expected);
	});

	it.each([
		['list', listPublic],
		['questionnaire', getQuestionnaire]
	])('is temporary, with no login, when the %s gets no answer', async (_name, request) => {
		request.mockReset().mockResolvedValue(noAnswer());
		expect((await thrownBy()).status).toBe(503);
	});

	it('fails when one of the other questionnaires fails', async () => {
		getQuestionnaire.mockImplementation(async ({ path }) =>
			path.questionnaire_id === 'q-2' ? failed(503) : ok(questionnaire(path.questionnaire_id))
		);
		expect((await thrownBy()).status).toBe(503);
	});
});

describe('questionnaire loader, guest flow', () => {
	it('loads every listed questionnaire, in the order of the list', async () => {
		list(true, ['q-2', 'q-1']);

		const data = await visit();

		expect(data.guest?.state).toBe('open');
		expect(data.guest?.questionnaires?.map((q) => q.id)).toEqual(['q-2', 'q-1']);
		expect(data.questionnaire.id).toBe('q-1');
		expect(data.event.require_ticket_names).toBe(true);
		expect(data.turnstileSiteKey).toBe('site-key');
		expect(data.guest?.eventToken).toBeNull();
		expect(getToken).not.toHaveBeenCalled();
		expect(listPublic.mock.calls[0][0]).toMatchObject({ path: { event_id: 'ev-1' }, headers: {} });
	});

	it('asks for the questions in parallel', async () => {
		getQuestionnaire.mockImplementation(() => new Promise(() => undefined));

		void visit();

		await vi.waitFor(() => expect(getQuestionnaire).toHaveBeenCalledTimes(2));
	});

	it.each([
		['the link', { query: '?et=tok' }],
		['the cookie', { cookie: 'tok' }],
		['the cookie behind an empty ?et=', { query: '?et=', cookie: 'tok' }]
	])('sends the token from %s with every request', async (_name, options: Visit) => {
		const data = await visit(options);

		const calls = [getBySlugs, listPublic, getQuestionnaire, getToken].flatMap(
			(request) => request.mock.calls
		);
		expect(calls).toHaveLength(5);
		for (const [call] of calls) {
			expect(call.headers).toEqual({ 'X-Event-Token': 'tok' });
		}
		expect(getToken.mock.calls[0][0].path).toEqual({ token_id: 'tok' });
		expect(data.guest?.eventToken).toBe('tok');
	});

	it.each([
		['is for another event', ok({ event: 'ev-2' })],
		['is unknown', failed(404)],
		['has ended', failed(410)]
	])('keeps a token that %s away from the browser', async (_name, answer) => {
		getToken.mockResolvedValue(answer);

		const data = await visit({ cookie: 'tok' });

		expect(data.guest).toMatchObject({ state: 'open', eventToken: null });
	});

	// Without its token, a form for a private event opens but can never be sent.
	it.each([
		['a server error', failed(503), 503],
		['too many requests', failed(429), 429],
		['no answer', noAnswer(), 503]
	])('opens no form when the token check gets %s', async (_name, answer, expected) => {
		getToken.mockResolvedValue(answer);
		expect((await thrownBy({ cookie: 'tok' })).status).toBe(expected);
	});

	const file = { file_upload_questions: [{ id: 'f-1' }] };

	it.each([
		['closed', {}, null],
		['needs_account', file, null],
		['needs_account', { sections: [file] }, null],
		['needs_account', file, '2999-01-01T00:00:00Z'],
		['deadline', {}, '2020-01-01T00:00:00Z'],
		['deadline', file, '2020-01-01T00:00:00Z'],
		// Without `apply_before` the start of the event is the deadline.
		['deadline', {}, null, '2020-01-01T00:00:00Z'],
		['deadline', file, null, '2020-01-01T00:00:00Z'],
		['needs_account', file, '2999-01-01T00:00:00Z', '2020-01-01T00:00:00Z']
	])('says %s when the list is not open (%#)', async (state, extra, applyBefore, start) => {
		getBySlugs.mockResolvedValue(
			ok(eventData({ apply_before: applyBefore, ...(start ? { start } : {}) }))
		);
		list(false);
		// The other questionnaire of the list decides, not only the one of the URL.
		getQuestionnaire.mockImplementation(async ({ path }) =>
			ok(questionnaire(path.questionnaire_id, path.questionnaire_id === 'q-2' ? extra : {}))
		);

		const data = await visit({ cookie: 'tok' });

		expect(data.guest).toEqual({ state });
		expect(data.questionnaire.name).toBe('Name q-1');
		expect(getToken).not.toHaveBeenCalled();
	});
});
