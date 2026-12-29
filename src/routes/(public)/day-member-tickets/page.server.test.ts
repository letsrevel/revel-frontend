import { describe, it, expect, vi, beforeEach } from 'vitest';
import { log } from '$lib/server/logger';
import { load, actions } from './+page.server';

vi.mock('$lib/server/logger', () => ({
	log: { warning: vi.fn(), error: vi.fn(), debug: vi.fn(), info: vi.fn() }
}));

// `fetch` is the stub, not the server module, so that these tests survive the generated client.
const fetchStub = vi.fn<typeof fetch>();

const TOKEN = 'secret-token';
const TICKET = '0b6f1f4e-8f0a-4c57-9b1d-2f3a4b5c6d7e';
const NAME = 'Grace Hopper';
const EMAIL = 'grace@example.com';
/** What the form sends: a change of the stored person. */
const NEW_NAME = 'Alan Turing';
const NEW_EMAIL = 'alan@example.com';

const wireMember = {
	state: 'waiting',
	full_name: NAME,
	email: EMAIL,
	email_status: 'sent',
	can_change: true,
	changes_left: 2
};

const wireView = {
	event_name: 'Ball',
	event_start: '2027-01-02T20:00:00Z',
	event_timezone: 'Europe/Vienna',
	organization_name: 'Verein X',
	organization_slug: 'verein-x',
	tickets: [{ ticket_id: TICKET, tier_name: 'Day', day_member: wireMember }]
};

const json = (status: number, body: unknown): Response => Response.json(body as object, { status });

function respond(status: number, body: unknown): void {
	fetchStub.mockImplementation(async () => json(status, body));
}

/** The GET answers with the stored tickets; the PUT with `status` and `body`. */
function respondToPut(status: number, body: unknown): void {
	fetchStub.mockImplementation(async (input) =>
		(input as Request).method === 'GET' ? json(200, wireView) : json(status, body)
	);
}

const sentRequests = (): Request[] => fetchStub.mock.calls.map(([input]) => input as Request);
const sentMethods = (): string[] => sentRequests().map((request) => request.method);

function loadEvent(token: string | null = TOKEN) {
	const query = token === null ? '' : `?token=${token}`;
	return {
		url: new URL(`https://letsrevel.io/day-member-tickets${query}`),
		fetch: fetchStub,
		setHeaders: vi.fn()
	};
}

async function save(fields: Record<string, string> = {}) {
	const body = new FormData();
	for (const [key, value] of Object.entries({
		ticket_id: TICKET,
		full_name: NEW_NAME,
		email: NEW_EMAIL,
		...fields
	})) {
		body.set(key, value);
	}
	const url = new URL(`https://letsrevel.io/day-member-tickets?token=${TOKEN}`);
	const event = { url, fetch: fetchStub, request: new Request(url, { method: 'POST', body }) };
	return (await actions.default(event as never)).save;
}

function expectNothingSecretLogged(): void {
	const logged = JSON.stringify(
		[log.warning, log.error, log.info, log.debug].map((fn) => vi.mocked(fn).mock.calls)
	);
	for (const secret of [TOKEN, NAME, EMAIL, NEW_NAME, NEW_EMAIL]) {
		expect(logged).not.toContain(secret);
	}
}

beforeEach(() => vi.clearAllMocks());

describe('load', () => {
	it('reads the tickets with the token, without Authorization, and never writes', async () => {
		respond(200, wireView);
		const data = await load(loadEvent() as never);

		expect(data).toMatchObject({
			token: TOKEN,
			result: {
				status: 'ok',
				view: {
					eventTimezone: 'Europe/Vienna',
					organizationName: 'Verein X',
					tickets: [
						{
							ticketId: TICKET,
							tierName: 'Day',
							dayMember: { emailStatus: 'sent', canChange: true, changesLeft: 2 }
						}
					]
				}
			}
		});
		expect(sentMethods()).toEqual(['GET']);
		const [request] = sentRequests();
		expect(new URL(request.url).pathname).toBe('/api/day-member-tickets');
		expect(new URL(request.url).searchParams.get('token')).toBe(TOKEN);
		expect(request.headers.has('Authorization')).toBe(false);
	});

	it.each([
		[404, 'not_found'],
		[429, 'throttled'],
		[500, 'error']
	])('maps %s to %s, with no-store and nothing secret in the log', async (status, expected) => {
		respond(status, { detail: `bad ${TOKEN}` });
		const event = loadEvent();
		const data = (await load(event as never)) as { result: { status: string } };

		expect(data.result.status).toBe(expected);
		expect(event.setHeaders).toHaveBeenCalledExactlyOnceWith({
			'Cache-Control': 'no-store',
			'Referrer-Policy': 'strict-origin'
		});
		expectNothingSecretLogged();
	});

	it('maps a network failure to error without logging its text', async () => {
		fetchStub.mockRejectedValue(new Error(`fetch failed: ?token=${TOKEN}`));
		const data = (await load(loadEvent() as never)) as { result: { status: string } };
		expect(data.result.status).toBe('error');
		expect(log.warning).toHaveBeenCalled();
		expectNothingSecretLogged();
	});

	it('sends nothing without a token', async () => {
		const data = (await load(loadEvent(null) as never)) as { result: { status: string } };
		expect(data.result.status).toBe('not_found');
		expect(fetchStub).not.toHaveBeenCalled();
	});
});

describe('save action', () => {
	it('puts the normalized person to the ticket, with the token in the query', async () => {
		respondToPut(200, { day_member: { ...wireMember, email_status: 'queued', changes_left: 1 } });
		const result = await save({ full_name: ' O’Brien ' });

		expect(result).toMatchObject({
			outcome: 'saved',
			ticketId: TICKET,
			dayMember: { emailStatus: 'queued', changesLeft: 1 }
		});
		expect(sentMethods()).toEqual(['GET', 'PUT']);
		const request = sentRequests()[1];
		expect(new URL(request.url).pathname).toBe(`/api/day-member-tickets/${TICKET}`);
		expect(new URL(request.url).searchParams.get('token')).toBe(TOKEN);
		expect(request.headers.has('Authorization')).toBe(false);
		expect(await request.json()).toEqual({ full_name: "O'Brien", email: NEW_EMAIL });
	});

	it('sends no PUT for the stored person, whatever the form says about it', async () => {
		respondToPut(200, {});
		const result = await save({
			full_name: ` ${NAME} `,
			email: EMAIL.toUpperCase(),
			old_email: 'other@example.com'
		});
		expect(result.outcome).toBe('unchanged');
		expect(sentMethods()).toEqual(['GET']);
	});

	it.each([
		['full_name', { full_name: NAME }],
		['email', { email: EMAIL }]
	])('saves when only one of them is as before (%s)', async (_field, fields) => {
		respondToPut(200, { day_member: wireMember });
		expect((await save(fields)).outcome).toBe('saved');
		expect(sentMethods()).toEqual(['GET', 'PUT']);
	});

	it.each([
		[404, 'not_found'],
		[429, 'throttled'],
		[500, 'error']
	])('sends no PUT when the read gives %s', async (status, outcome) => {
		respond(status, { detail: 'x' });
		expect((await save()).outcome).toBe(outcome);
		expect(sentMethods()).toEqual(['GET']);
	});

	it.each(['', '../../auth', `${TICKET}/x`, 'abc'])(
		'sends no request for the ticket id "%s"',
		async (ticketId) => {
			const result = await save({ ticket_id: ticketId });
			expect(result.outcome).toBe('error');
			expect(fetchStub).not.toHaveBeenCalled();
		}
	);

	it('checks the person again and keeps the typed values', async () => {
		const result = await save({ full_name: 'R2', email: 'nope' });
		expect(result).toMatchObject({
			outcome: 'invalid',
			errors: { fullName: 'name_invalid', email: 'email_invalid' },
			values: { fullName: 'R2', email: 'nope' }
		});
		expect(fetchStub).not.toHaveBeenCalled();
	});

	it.each([
		[400, 'day_member_required', { fullName: 'name_required' }],
		[400, 'day_member_not_allowed', { form: 'not_allowed' }],
		[400, 'day_member_duplicate', { email: 'duplicate' }],
		[400, 'day_member_is_buyer', { email: 'is_buyer' }],
		[400, 'day_member_declined', { email: 'declined' }],
		[429, 'day_member_limit', { form: 'limit' }]
	])('maps %s %s to its field', async (status, code, errors) => {
		respondToPut(status, { detail: `${NEW_NAME} ${NEW_EMAIL}`, code });
		expect(await save()).toMatchObject({
			outcome: 'invalid',
			errors,
			ticketId: TICKET,
			values: { fullName: NEW_NAME, email: NEW_EMAIL }
		});
		expectNothingSecretLogged();
	});

	it.each([
		['full_name', { fullName: 'name_invalid' }],
		['email', { email: 'email_invalid' }],
		['other', { form: 'save_failed' }]
	])('maps a 422 on %s', async (field, errors) => {
		respondToPut(422, { detail: [{ loc: ['body', 'payload', field], msg: 'no' }] });
		expect(await save()).toMatchObject({ outcome: 'invalid', errors });
	});

	it.each([
		[404, 'not_found'],
		[429, 'throttled'],
		[400, 'error'],
		[409, 'conflict'],
		[500, 'error']
	])('maps a PUT %s without a code to %s', async (status, outcome) => {
		respondToPut(status, { detail: `${TOKEN} ${NEW_NAME} ${NEW_EMAIL}` });
		expect((await save()).outcome).toBe(outcome);
		expectNothingSecretLogged();
	});

	it('keeps the text of a 409 without a known code', async () => {
		respondToPut(409, { detail: 'This person has checked in.', code: 'something_new' });
		expect(await save()).toMatchObject({
			outcome: 'conflict',
			detail: 'This person has checked in.',
			ticketId: TICKET
		});
	});

	it('gives the generic error for a 409 whose detail is not a text', async () => {
		respondToPut(409, { detail: [{ msg: 'no' }] });
		expect((await save()).outcome).toBe('error');
	});
});
