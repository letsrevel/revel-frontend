import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
	REFRESH_GRACE_MS,
	REFRESH_LOCK_NAME,
	refreshMayHaveBeenLost,
	requestTokenRefresh,
	withRefreshLock
} from './auth-refresh';

function jsonResponse(status: number, body: unknown): Response {
	return new Response(JSON.stringify(body), {
		status,
		headers: { 'Content-Type': 'application/json' }
	});
}

const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
	localStorage.clear();
	fetchMock.mockReset();
	vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
	vi.unstubAllGlobals();
});

function methods(): (string | undefined)[] {
	return fetchMock.mock.calls.map(([, init]) => init?.method);
}

describe('requestTokenRefresh', () => {
	it('returns the first response when the refresh succeeds', async () => {
		fetchMock.mockResolvedValueOnce(jsonResponse(200, { access: 'a' }));

		const response = await requestTokenRefresh(0);

		expect(response.status).toBe(200);
		expect(methods()).toEqual(['POST']);
	});

	// #950: a request that lost the rotation race 401s; by the retry the
	// winner's cookie has landed and the refresh succeeds.
	it('heals a lost rotation race with one retry', async () => {
		fetchMock
			.mockResolvedValueOnce(jsonResponse(401, { message: 'x', rejected: 'fp-old' }))
			.mockResolvedValueOnce(jsonResponse(200, { access: 'a' }));

		const response = await requestTokenRefresh(0);

		expect(response.status).toBe(200);
		// Nothing is cleared: the fresh cookie must survive.
		expect(methods()).toEqual(['POST', 'POST']);
	});

	it('asks the server to clear the cookie only after the retry is rejected too', async () => {
		fetchMock
			.mockResolvedValueOnce(jsonResponse(401, { message: 'x', rejected: 'fp-1' }))
			.mockResolvedValueOnce(jsonResponse(401, { message: 'x', rejected: 'fp-2' }))
			.mockResolvedValueOnce(jsonResponse(200, { cleared: true }));

		const response = await requestTokenRefresh(0);

		expect(response.status).toBe(401);
		expect(methods()).toEqual(['POST', 'POST', 'DELETE']);
		const [, init] = fetchMock.mock.calls[2];
		// The fingerprint of the token the RETRY carried — the browser's current one.
		expect(JSON.parse(String(init?.body))).toEqual({ rejected: 'fp-2' });
	});

	it('does not call DELETE when the 401 carries no fingerprint (no cookie at all)', async () => {
		fetchMock
			.mockResolvedValueOnce(jsonResponse(401, { message: 'No refresh token available' }))
			.mockResolvedValueOnce(jsonResponse(401, { message: 'No refresh token available' }));

		await requestTokenRefresh(0);

		expect(methods()).toEqual(['POST', 'POST']);
	});

	it('does not retry non-401 failures', async () => {
		fetchMock.mockResolvedValueOnce(jsonResponse(500, { message: 'boom' }));

		const response = await requestTokenRefresh(0);

		expect(response.status).toBe(500);
		expect(methods()).toEqual(['POST']);
	});
});

describe('withRefreshLock', () => {
	it('runs under the cross-tab Web Lock when available', async () => {
		const request = vi.fn((_name: string, fn: () => Promise<unknown>) => fn());
		vi.stubGlobal('navigator', { locks: { request } });

		expect(await withRefreshLock(async () => 'done')).toBe('done');
		expect(request).toHaveBeenCalledWith(REFRESH_LOCK_NAME, expect.any(Function));
	});

	it('serialises concurrent refreshes that share the lock', async () => {
		// A minimal exclusive lock, standing in for navigator.locks across tabs.
		let tail: Promise<unknown> = Promise.resolve();
		const request = (_name: string, fn: () => Promise<unknown>): Promise<unknown> => {
			const run = tail.then(fn);
			tail = run.catch(() => undefined);
			return run;
		};
		vi.stubGlobal('navigator', { locks: { request } });

		const events: string[] = [];
		const job = (id: string) => async () => {
			events.push(`start ${id}`);
			await new Promise((r) => setTimeout(r, 5));
			events.push(`end ${id}`);
		};

		await Promise.all([withRefreshLock(job('a')), withRefreshLock(job('b'))]);

		expect(events).toEqual(['start a', 'end a', 'start b', 'end b']);
	});

	it('runs unlocked where the Web Locks API is unsupported', async () => {
		vi.stubGlobal('navigator', {});

		expect(await withRefreshLock(async () => 'done')).toBe('done');
	});
});

// A refresh whose response never arrived may have rotated the token on the
// backend. A cold load inside the grace window must refresh, not adopt.
describe('lost-refresh marker', () => {
	it('is set while the refresh POST is in flight and cleared by its response', async () => {
		let respond: (r: Response) => void = () => undefined;
		fetchMock.mockReturnValueOnce(new Promise<Response>((resolve) => (respond = resolve)));

		const pending = requestTokenRefresh(0);
		await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
		expect(refreshMayHaveBeenLost()).toBe(true);

		respond(jsonResponse(200, { access: 'a' }));
		await pending;
		expect(refreshMayHaveBeenLost()).toBe(false);
	});

	it("leaves another tab's newer marker alone", async () => {
		let respond: (r: Response) => void = () => undefined;
		fetchMock.mockReturnValueOnce(new Promise<Response>((resolve) => (respond = resolve)));

		const pending = requestTokenRefresh(0);
		await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
		localStorage.setItem('revel-refresh-pending', String(Date.now() + 1)); // another tab
		respond(jsonResponse(200, { access: 'a' }));
		await pending;

		expect(refreshMayHaveBeenLost()).toBe(true);
	});

	it('stays set when the refresh POST never gets a response', async () => {
		fetchMock.mockRejectedValueOnce(new TypeError('Load failed'));

		await expect(requestTokenRefresh(0)).rejects.toThrow('Load failed');

		expect(refreshMayHaveBeenLost()).toBe(true);
	});

	it('outlasts the backend grace window by a slack for request latency (#1533)', async () => {
		fetchMock.mockRejectedValueOnce(new TypeError('Load failed'));
		await expect(requestTokenRefresh(0)).rejects.toThrow();

		// The backend window starts when it handles the request, a little after the
		// marker was written: the marker still holds a few seconds past 30 s.
		expect(refreshMayHaveBeenLost(Date.now() + REFRESH_GRACE_MS + 5_000)).toBe(true);
		expect(refreshMayHaveBeenLost(Date.now() + REFRESH_GRACE_MS + 11_000)).toBe(false);
	});
});

// #1515: a refresh that never answers must settle, or every later 401 queues behind it.
describe('refresh timeouts', () => {
	/** A fetch that never answers, but rejects with the signal's reason when aborted. */
	function hangingFetch(_input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
		return new Promise<Response>((_resolve, reject) => {
			init?.signal?.addEventListener('abort', () => reject(init.signal?.reason));
		});
	}

	afterEach(() => vi.useRealTimers());

	it('aborts a refresh POST that never answers, and keeps the lost-refresh marker', async () => {
		vi.useFakeTimers();
		fetchMock.mockImplementationOnce(hangingFetch);

		const pending = requestTokenRefresh(0);
		const outcome = expect(pending).rejects.toBeDefined();
		await vi.advanceTimersByTimeAsync(16_000);
		await outcome;

		expect(fetchMock).toHaveBeenCalledTimes(1);
		expect(refreshMayHaveBeenLost()).toBe(true);
	});

	it('does not abort a refresh POST that answers in time', async () => {
		vi.useFakeTimers();
		fetchMock.mockImplementationOnce(
			(input, init) =>
				new Promise<Response>((resolve, reject) => {
					init?.signal?.addEventListener('abort', () => reject(init.signal?.reason));
					setTimeout(() => resolve(jsonResponse(200, { access: 'a' })), 10_000);
				})
		);

		const pending = requestTokenRefresh(0);
		await vi.advanceTimersByTimeAsync(10_000);

		expect((await pending).status).toBe(200);
	});

	it('gives up waiting for the cross-tab lock when it is never granted', async () => {
		vi.useFakeTimers();
		const request = vi.fn(
			(_name: string, options: { signal?: AbortSignal } | (() => Promise<unknown>)) =>
				new Promise<unknown>((_resolve, reject) => {
					const signal = typeof options === 'function' ? undefined : options.signal;
					signal?.addEventListener('abort', () => reject(signal.reason));
				})
		);
		vi.stubGlobal('navigator', { locks: { request } });

		const pending = requestTokenRefresh(0);
		const outcome = expect(pending).rejects.toBeDefined();
		await vi.advanceTimersByTimeAsync(60_000);
		await outcome;

		expect(fetchMock).not.toHaveBeenCalled();
	});
});
