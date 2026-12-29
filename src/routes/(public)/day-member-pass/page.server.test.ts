import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import QRCode from 'qrcode';

vi.mock('$lib/server/logger', () => ({
	log: { warning: vi.fn(), error: vi.fn(), debug: vi.fn(), info: vi.fn() }
}));

import { log } from '$lib/server/logger';
import { load, actions } from './+page.server';

const TOKEN = 'secret-token-123';
const fetchStub = vi.fn<(input: Request) => Promise<Response>>();

const waiting = {
	state: 'waiting',
	event_name: 'Summer Night',
	event_start: '2027-06-01T20:00:00Z',
	event_timezone: 'Europe/Vienna',
	event_location: 'Hall 1',
	event_location_url: 'https://maps.example.org/x',
	organization_name: 'Verein X',
	organization_slug: 'verein-x',
	tier_name: 'Door',
	full_name: 'Ada Lovelace',
	email: 'ada@example.com',
	code: 'guest:0000-1111',
	texts: ['**Rules**'],
	delete_after: '2027-06-03T00:00:00Z',
	data_notice: 'Notice text',
	organization_contact_email: 'contact@example.org',
	pdf_url: 'https://api.example.org/pdf?token=file-link',
	apple_wallet_url: 'https://api.example.org/apple?token=file-link',
	google_wallet_url: 'https://pay.google.com/gp/v/save/file-link'
};

function respond(status: number, body?: unknown): void {
	fetchStub.mockImplementation(async () =>
		status === 204
			? new Response(null, { status })
			: new Response(JSON.stringify(body ?? {}), {
					status,
					headers: { 'Content-Type': 'application/json' }
				})
	);
}

function event(query = `?token=${TOKEN}`) {
	return {
		url: new URL(`https://letsrevel.io/day-member-pass${query}`),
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

describe('day-member-pass load', () => {
	it('maps a waiting pass, without an Authorization header', async () => {
		respond(200, waiting);
		const { pass, token } = await runLoad();
		expect(token).toBe(TOKEN);
		expect(pass).toMatchObject({
			state: 'waiting',
			eventTimezone: 'Europe/Vienna',
			fullName: 'Ada Lovelace',
			eventLocationUrl: 'https://maps.example.org/x',
			texts: ['**Rules**'],
			dataNotice: 'Notice text',
			contactEmail: 'contact@example.org',
			pdfUrl: waiting.pdf_url,
			appleWalletUrl: waiting.apple_wallet_url,
			googleWalletUrl: waiting.google_wallet_url
		});
		const url = new URL(sent()[0].url);
		expect(url.pathname).toBe('/api/day-member-pass');
		expect(url.searchParams.get('token')).toBe(TOKEN);
		expect(sent()[0].headers.has('Authorization')).toBe(false);
	});

	it('makes the QR image on the server, and keeps the code out of the page data', async () => {
		const toDataURL = vi.spyOn(QRCode, 'toDataURL');
		respond(200, waiting);
		const { pass } = await runLoad();
		expect(pass).toMatchObject({ qrDataUrl: expect.stringMatching(/^data:image\/png;base64,/) });
		expect(toDataURL).toHaveBeenCalledExactlyOnceWith('guest:0000-1111', {
			width: 256,
			margin: 2,
			color: { dark: '#000000', light: '#FFFFFF' }
		});
		expect(JSON.stringify(pass)).not.toContain('guest:');
	});

	it('keeps the pass when the QR image fails, and logs only the event name', async () => {
		vi.spyOn(QRCode, 'toDataURL').mockImplementationOnce(() => {
			throw new Error('cannot encode guest:0000-1111');
		});
		respond(200, waiting);
		const { pass } = await runLoad();
		expect(pass).toMatchObject({ state: 'waiting', qrDataUrl: null });
		expect(vi.mocked(log.warning).mock.calls).toEqual([['day_member_pass_qr_failed']]);
	});

	it.each(['', '&delete=1'])('only reads, also on a second load (%s)', async (extra) => {
		respond(200, waiting);
		await runLoad(event(`?token=${TOKEN}${extra}`));
		await runLoad(event(`?token=${TOKEN}${extra}`));
		expect(sent().map((r) => r.method)).toEqual(['GET', 'GET']);
	});

	it.each(['confirmed', 'deleted', 'cancelled'])(
		'drops personal data in the %s state, even if the answer has it',
		async (state) => {
			respond(200, { ...waiting, state });
			const { pass } = await runLoad();
			expect(pass.state).toBe(state);
			const text = JSON.stringify(pass);
			for (const secret of [
				'Ada',
				'ada@',
				'guest:',
				'Rules',
				'Hall 1',
				'Notice',
				'contact@',
				'file-link'
			]) {
				expect(text).not.toContain(secret);
			}
		}
	);

	it.each([['javascript:alert(1)'], ['data:text/html,x'], ['/relative'], ['not a url']])(
		'gives no map link for %s',
		async (url) => {
			respond(200, { ...waiting, event_location_url: url });
			expect((await runLoad()).pass).toMatchObject({ eventLocationUrl: null });
		}
	);

	it.each([[null], [undefined], ['javascript:alert(1)'], ['/relative']])(
		'gives no file links for %s',
		async (url) => {
			respond(200, {
				...waiting,
				pdf_url: url,
				apple_wallet_url: url,
				google_wallet_url: url
			});
			expect((await runLoad()).pass).toMatchObject({
				state: 'waiting',
				pdfUrl: null,
				appleWalletUrl: null,
				googleWalletUrl: null
			});
		}
	);

	it.each([
		[404, 'not_found'],
		[429, 'throttled'],
		[500, 'error']
	])('maps %s to %s', async (status, state) => {
		respond(status, { detail: 'x' });
		expect((await runLoad()).pass).toEqual({ state });
	});

	it.each([
		['an unknown state', { ...waiting, state: 'something_new' }],
		['a waiting pass without a code', { ...waiting, code: null }]
	])('shows the error view for %s', async (_name, body) => {
		respond(200, body);
		expect((await runLoad()).pass).toEqual({ state: 'error' });
	});

	it('maps a network failure to error and keeps the token out of the log', async () => {
		fetchStub.mockRejectedValue(new TypeError(`fetch failed: ?token=${TOKEN}`));
		expect((await runLoad()).pass).toEqual({ state: 'error' });
		expect(log.warning).toHaveBeenCalled();
	});

	it('is not_found without a token, and calls nothing', async () => {
		expect((await runLoad(event(''))).pass).toEqual({ state: 'not_found' });
		expect(fetchStub).not.toHaveBeenCalled();
	});

	it('sets no-store and the referrer policy once', async () => {
		respond(200, waiting);
		const e = event();
		await runLoad(e);
		expect(e.setHeaders).toHaveBeenCalledExactlyOnceWith({
			'Cache-Control': 'no-store',
			'Referrer-Policy': 'strict-origin'
		});
	});
});

describe('day-member-pass delete action', () => {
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
		[409, { code: 'day_member_confirmed' }, 'confirmed'],
		[409, { code: 'other' }, 'error'],
		[404, {}, 'not_found'],
		[429, {}, 'throttled'],
		[500, {}, 'error']
	])('maps %s %o to %s', async (status, body, result) => {
		respond(status, body);
		expect(await runDelete()).toEqual({ result });
	});

	it('maps a network failure to error', async () => {
		fetchStub.mockRejectedValue(new TypeError(`fetch failed: ?token=${TOKEN}`));
		expect(await runDelete()).toEqual({ result: 'error' });
	});

	it('sends nothing without a token', async () => {
		expect(await runDelete(event(''))).toEqual({ result: 'not_found' });
		expect(fetchStub).not.toHaveBeenCalled();
	});
});
