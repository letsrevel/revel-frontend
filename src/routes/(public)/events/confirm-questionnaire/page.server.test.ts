import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('$lib/server/logger', () => ({
	log: { warning: vi.fn(), error: vi.fn(), debug: vi.fn(), info: vi.fn() }
}));
vi.mock('$lib/api/generated/sdk.gen', async (original) => {
	const sdk = await original<typeof import('$lib/api/generated/sdk.gen')>();
	return {
		...sdk,
		guestquestionnairelinkConfirmGuestQuestionnaires: vi.fn(
			sdk.guestquestionnairelinkConfirmGuestQuestionnaires
		)
	};
});

import { guestquestionnairelinkConfirmGuestQuestionnaires } from '$lib/api/generated/sdk.gen';
import { log } from '$lib/server/logger';
import { load, actions } from './+page.server';

const TOKEN = 'secret-token-123';
const fetchStub = vi.fn<(input: Request) => Promise<Response>>();
const confirmCall = vi.mocked(guestquestionnairelinkConfirmGuestQuestionnaires);

const confirmed = {
	event_id: 'e1',
	event_name: 'Summer Night',
	event_slug: 'summer-night',
	organization_slug: 'verein-x',
	requires_ticket: true,
	questionnaires: [{ questionnaire_id: 'q1', name: 'About you', requires_evaluation: false }]
};

const context = {
	event_name: 'Summer Night',
	event_slug: 'summer-night',
	organization_slug: 'verein-x',
	questionnaire_name: 'About you'
};

const slugs = { organizationSlug: 'verein-x', eventSlug: 'summer-night', eventToken: null };

function respond(status: number, body: unknown): void {
	fetchStub.mockImplementation(
		async () =>
			new Response(JSON.stringify(body), {
				status,
				headers: { 'Content-Type': 'application/json' }
			})
	);
}

function event(query = `?token=${TOKEN}`) {
	return {
		url: new URL(`https://letsrevel.io/events/confirm-questionnaire${query}`),
		fetch: fetchStub as unknown as typeof fetch,
		setHeaders: vi.fn()
	};
}

const runLoad = (e = event()) => load(e as never);
const send = async (e = event()) => (await actions.default(e as never)).result;
const logged = (): string =>
	JSON.stringify(Object.values(log).map((fn) => vi.mocked(fn).mock.calls));

beforeEach(() => vi.clearAllMocks());
afterEach(() => expect(logged()).not.toContain(TOKEN));

describe('confirm-questionnaire load', () => {
	it('sends no request, only returns the token', async () => {
		respond(200, confirmed);
		expect(await runLoad()).toEqual({ token: TOKEN });
		expect(confirmCall).not.toHaveBeenCalled();
		expect(fetchStub).not.toHaveBeenCalled();
	});

	it('gives an empty token without one', async () => {
		expect(await runLoad(event(''))).toEqual({ token: '' });
		expect(fetchStub).not.toHaveBeenCalled();
	});

	it('sets no-store and the referrer policy once', async () => {
		const e = event();
		await runLoad(e);
		expect(e.setHeaders).toHaveBeenCalledExactlyOnceWith({
			'Cache-Control': 'no-store',
			'Referrer-Policy': 'strict-origin'
		});
	});
});

describe('confirm-questionnaire action', () => {
	it('posts the token in the body, without it in the URL or an Authorization header', async () => {
		respond(200, confirmed);
		const e = event();
		expect(await send(e)).toEqual({
			state: 'confirmed',
			eventName: 'Summer Night',
			...slugs,
			requiresTicket: true,
			needsReview: false
		});
		const request = fetchStub.mock.calls[0][0];
		expect(request.method).toBe('POST');
		expect(new URL(request.url).pathname).toBe('/api/guest-questionnaires/confirm');
		expect(new URL(request.url).search).toBe('');
		expect(await request.json()).toEqual({ token: TOKEN });
		expect(request.headers.has('Authorization')).toBe(false);
		expect(e.setHeaders).not.toHaveBeenCalled();
	});

	it('needs a review when any one questionnaire needs it', async () => {
		respond(200, {
			...confirmed,
			requires_ticket: false,
			questionnaires: [
				...confirmed.questionnaires,
				{ questionnaire_id: 'q2', name: 'Rules', requires_evaluation: true }
			]
		});
		expect(await send()).toMatchObject({ needsReview: true, requiresTicket: false });
	});

	it.each([
		['guest_questionnaires_expired', 'expired'],
		['guest_questionnaires_closed', 'closed'],
		['guest_questionnaires_deadline_passed', 'deadline']
	])('maps the code %s to %s, with the event', async (code, state) => {
		respond(400, { detail: 'translated', code, ...context });
		expect(await send()).toEqual({ state, eventName: 'Summer Night', event: slugs });
	});

	it('gives the invitation link of the guest back, after a success and after a refusal', async () => {
		respond(200, { ...confirmed, event_token: 'inv/1' });
		expect(await send()).toMatchObject({ state: 'confirmed', eventToken: 'inv/1' });
		respond(400, {
			detail: 'x',
			code: 'guest_questionnaires_closed',
			...context,
			event_token: 'inv/1'
		});
		expect(await send()).toMatchObject({ event: { ...slugs, eventToken: 'inv/1' } });
	});

	it('keeps the name of the refused questionnaire and the text of the server', async () => {
		respond(400, { detail: 'No attempts left.', code: 'guest_questionnaire_refused', ...context });
		expect(await send()).toEqual({
			state: 'refused',
			questionnaireName: 'About you',
			detail: 'No attempts left.',
			eventName: 'Summer Night',
			event: slugs
		});
	});

	it.each([
		['no extra fields', {}],
		['null fields', { event_name: null, event_slug: null, organization_slug: null }],
		['only one slug', { event_slug: 'summer-night' }]
	])('gives no event for %s', async (_name, extra) => {
		respond(400, { detail: 'x', code: 'guest_questionnaires_closed', ...extra });
		expect(await send()).toEqual({ state: 'closed', eventName: null, event: null });
	});

	it('maps an existing account, with the text of the server', async () => {
		respond(400, { detail: 'Please log in.', code: 'guest_account_exists' });
		expect(await send()).toEqual({ state: 'account_exists', detail: 'Please log in.' });
	});

	it.each([
		[400, { detail: 'Invalid token' }],
		[400, { detail: 'x', code: 'something_new' }],
		[400, { detail: 'x', code: 'guest_cart_too_large' }],
		[401, { detail: 'x' }],
		[404, { detail: 'x' }],
		[422, { detail: [{ msg: 'bad', loc: ['body'], type: 'value_error' }] }]
	])('maps %s %o to invalid', async (status, body) => {
		respond(status, body);
		expect(await send()).toEqual({ state: 'invalid' });
	});

	it.each([
		[429, 'throttled'],
		[500, 'error'],
		[503, 'error'],
		[403, 'error']
	])('maps %s to %s', async (status, state) => {
		respond(status, { detail: 'x' });
		expect(await send()).toEqual({ state });
	});

	it('maps a network failure to error and keeps the token out of the log', async () => {
		fetchStub.mockRejectedValue(new TypeError(`fetch failed: ${TOKEN}`));
		expect(await send()).toEqual({ state: 'error' });
		expect(log.warning).toHaveBeenCalled();
	});

	it('logs only the class of a thrown error', async () => {
		confirmCall.mockRejectedValueOnce(new TypeError(`bad request: ?token=${TOKEN}`));
		expect(await send()).toEqual({ state: 'error' });
		expect(log.warning).toHaveBeenCalledExactlyOnceWith('guest_answers_confirm_failed', {
			error_name: 'TypeError'
		});
	});

	it('sends nothing without a token', async () => {
		expect(await send(event(''))).toEqual({ state: 'invalid' });
		expect(fetchStub).not.toHaveBeenCalled();
	});
});
