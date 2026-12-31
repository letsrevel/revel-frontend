import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('$lib/server/logger', () => ({
	log: { warning: vi.fn(), error: vi.fn(), debug: vi.fn(), info: vi.fn() }
}));

vi.mock('$lib/api/generated/sdk.gen', async (original) => {
	const sdk = await original<typeof import('$lib/api/generated/sdk.gen')>();
	return {
		...sdk,
		guestquestionnairelinkGetGuestAnswers: vi.fn(sdk.guestquestionnairelinkGetGuestAnswers),
		guestquestionnairelinkDeleteGuestAnswers: vi.fn(sdk.guestquestionnairelinkDeleteGuestAnswers)
	};
});

import {
	guestquestionnairelinkDeleteGuestAnswers,
	guestquestionnairelinkGetGuestAnswers
} from '$lib/api/generated/sdk.gen';
import { log } from '$lib/server/logger';
import { load, actions } from './+page.server';

const TOKEN = 'secret-token-123';
const fetchStub = vi.fn<(input: Request) => Promise<Response>>();

const body = {
	state: 'submitted',
	event_name: 'Summer Night',
	organization_name: 'Verein X',
	questionnaires: [{ id: 'q1', name: 'About you', answers: ['my secret answer'] }],
	ends_approval_everywhere: true,
	keeps_verdict: false,
	email: 'ada@example.com',
	answers: ['my secret answer']
};

function respond(status: number, payload?: unknown): void {
	fetchStub.mockImplementation(async () =>
		status === 204
			? new Response(null, { status })
			: new Response(JSON.stringify(payload ?? {}), {
					status,
					headers: { 'Content-Type': 'application/json' }
				})
	);
}

function event(query = `?token=${TOKEN}`) {
	return {
		url: new URL(`https://letsrevel.io/events/delete-answers${query}`),
		fetch: fetchStub as unknown as typeof fetch,
		setHeaders: vi.fn()
	};
}

const runLoad = async (e = event()) =>
	(await load(e as never)) as Exclude<Awaited<ReturnType<typeof load>>, void>;
const runDelete = (e = event()) => actions.default(e as never);
const sent = (): Request[] => fetchStub.mock.calls.map((call) => call[0]);
const logged = (): string =>
	JSON.stringify(Object.values(log).map((fn) => vi.mocked(fn).mock.calls));

beforeEach(() => vi.clearAllMocks());
afterEach(() => expect(logged()).not.toContain(TOKEN));

describe('delete-answers load', () => {
	it.each(['pending', 'submitted'])(
		'gives only the fields that the %s page shows',
		async (state) => {
			respond(200, { ...body, state });
			const data = await runLoad();
			expect(data).toEqual({
				token: TOKEN,
				answers: {
					state,
					eventName: 'Summer Night',
					organizationName: 'Verein X',
					questionnaires: ['About you'],
					endsApprovalEverywhere: true,
					keepsVerdict: false
				}
			});
			expect(JSON.stringify(data)).not.toMatch(/ada@|secret answer/);
		}
	);

	it('drops everything else in the deleted state', async () => {
		respond(200, { ...body, state: 'deleted' });
		expect((await runLoad()).answers).toEqual({ state: 'deleted' });
	});

	it.each(['', '&delete=1'])('only reads, also on a second load (%s)', async (extra) => {
		respond(200, body);
		await runLoad(event(`?token=${TOKEN}${extra}`));
		await runLoad(event(`?token=${TOKEN}${extra}`));
		expect(sent().map((r) => r.method)).toEqual(['GET', 'GET']);
		const url = new URL(sent()[0].url);
		expect(url.pathname).toBe('/api/guest-questionnaires/answers');
		expect(url.searchParams.get('token')).toBe(TOKEN);
		expect(sent()[0].headers.has('Authorization')).toBe(false);
	});

	it.each([
		[404, 'not_found'],
		[422, 'not_found'],
		[429, 'throttled'],
		[500, 'error']
	])('maps %s to %s', async (status, state) => {
		respond(status, { detail: 'x' });
		expect((await runLoad()).answers).toEqual({ state });
	});

	it('shows the error view for an unknown state', async () => {
		respond(200, { ...body, state: 'something_new' });
		expect((await runLoad()).answers).toEqual({ state: 'error' });
	});

	it('maps a network failure to error and keeps the token out of the log', async () => {
		fetchStub.mockRejectedValue(new TypeError(`fetch failed: ?token=${TOKEN}`));
		expect((await runLoad()).answers).toEqual({ state: 'error' });
		expect(log.warning).toHaveBeenCalled();
	});

	it('logs only the class of a thrown error', async () => {
		vi.mocked(guestquestionnairelinkGetGuestAnswers).mockRejectedValueOnce(
			new TypeError(`bad request: ?token=${TOKEN}`)
		);
		expect((await runLoad()).answers).toEqual({ state: 'error' });
		expect(log.warning).toHaveBeenCalledExactlyOnceWith('guest_answers_load_failed', {
			error_name: 'TypeError'
		});
	});

	it('is not_found without a token, and calls nothing', async () => {
		expect((await runLoad(event(''))).answers).toEqual({ state: 'not_found' });
		expect(fetchStub).not.toHaveBeenCalled();
	});

	it('sets no-store and the referrer policy once', async () => {
		respond(200, body);
		const e = event();
		await runLoad(e);
		expect(e.setHeaders).toHaveBeenCalledExactlyOnceWith({
			'Cache-Control': 'no-store',
			'Referrer-Policy': 'strict-origin'
		});
	});
});

describe('delete-answers action', () => {
	it('sends one DELETE and leaves the headers to load', async () => {
		respond(204);
		const e = event();
		expect(await runDelete(e)).toEqual({ result: 'deleted' });
		expect(sent().map((r) => r.method)).toEqual(['DELETE']);
		expect(new URL(sent()[0].url).searchParams.get('token')).toBe(TOKEN);
		expect(sent()[0].headers.has('Authorization')).toBe(false);
		expect(e.setHeaders).not.toHaveBeenCalled();
	});

	it.each([
		[404, 'not_found'],
		[422, 'not_found'],
		[429, 'throttled'],
		[500, 'error']
	])('maps %s to %s', async (status, result) => {
		respond(status, { detail: 'x' });
		expect(await runDelete()).toEqual({ result });
	});

	it('maps a network failure to error', async () => {
		fetchStub.mockRejectedValue(new TypeError(`fetch failed: ?token=${TOKEN}`));
		expect(await runDelete()).toEqual({ result: 'error' });
	});

	it('logs only the class of a thrown error', async () => {
		vi.mocked(guestquestionnairelinkDeleteGuestAnswers).mockRejectedValueOnce(
			new TypeError(`bad request: ?token=${TOKEN}`)
		);
		expect(await runDelete()).toEqual({ result: 'error' });
		expect(log.warning).toHaveBeenCalledExactlyOnceWith('guest_answers_delete_failed', {
			error_name: 'TypeError'
		});
	});

	it('sends nothing without a token', async () => {
		expect(await runDelete(event(''))).toEqual({ result: 'not_found' });
		expect(fetchStub).not.toHaveBeenCalled();
	});
});
