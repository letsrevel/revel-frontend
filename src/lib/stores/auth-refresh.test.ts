import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { RefreshNetworkError, isFetchBlocked } from './auth-refresh-retry';
import {
	REFRESH_CLEAR_TIMEOUT_MS,
	REFRESH_GRACE_MS,
	REFRESH_LOCK_HOLD_MAX_MS,
	REFRESH_LOCK_NAME,
	REFRESH_LOCK_WAIT_MS,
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
		const request = vi.fn((_name: string, _options: LockOptions, fn: () => Promise<unknown>) =>
			fn()
		);
		vi.stubGlobal('navigator', { locks: { request } });

		expect(await withRefreshLock(async () => 'done')).toBe('done');
		expect(request).toHaveBeenCalledWith(
			REFRESH_LOCK_NAME,
			{ signal: expect.any(AbortSignal) },
			expect.any(Function)
		);
	});

	it('serialises concurrent refreshes that share the lock', async () => {
		// A minimal exclusive lock, standing in for navigator.locks across tabs.
		let tail: Promise<unknown> = Promise.resolve();
		const request = (
			_name: string,
			_options: LockOptions,
			fn: () => Promise<unknown>
		): Promise<unknown> => {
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

		// The backend window starts when the rotation commits, up to a whole request
		// timeout (15 s) after the marker was written: the marker holds 30 s + 15 s.
		expect(refreshMayHaveBeenLost(Date.now() + REFRESH_GRACE_MS + 14_000)).toBe(true);
		expect(refreshMayHaveBeenLost(Date.now() + REFRESH_GRACE_MS + 16_000)).toBe(false);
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

	it('times out a refresh whose body never finishes arriving', async () => {
		vi.useFakeTimers();
		const stalledBody = new ReadableStream<Uint8Array>({
			start(controller) {
				controller.enqueue(new TextEncoder().encode('{"access":'));
			}
		});
		fetchMock.mockResolvedValueOnce(new Response(stalledBody, { status: 200 }));

		const pending = requestTokenRefresh(0);
		const outcome = expect(pending).rejects.toMatchObject({ name: 'TimeoutError' });
		await vi.advanceTimersByTimeAsync(16_000);
		await outcome;

		expect(refreshMayHaveBeenLost()).toBe(true);
	});

	it('times out with a reason that does not read as a blocked request', async () => {
		vi.useFakeTimers();
		fetchMock.mockImplementationOnce(hangingFetch);

		const pending = requestTokenRefresh(0).catch((e: unknown) => e);
		await vi.advanceTimersByTimeAsync(16_000);
		const error = await pending;

		expect(error).not.toBeInstanceOf(TypeError);
		expect(isFetchBlocked(new RefreshNetworkError(error))).toBe(false);
	});

	it('bounds the dead-cookie clear, so the lock is never held longer than a waiter waits', async () => {
		vi.useFakeTimers();
		fetchMock
			.mockResolvedValueOnce(jsonResponse(401, { message: 'x', rejected: 'fp' }))
			.mockResolvedValueOnce(jsonResponse(401, { message: 'x', rejected: 'fp' }))
			.mockImplementationOnce(hangingFetch); // the DELETE never answers

		const pending = requestTokenRefresh(0);
		await vi.advanceTimersByTimeAsync(REFRESH_CLEAR_TIMEOUT_MS + 100);

		expect((await pending).status).toBe(401);
		expect(REFRESH_LOCK_WAIT_MS).toBeGreaterThan(REFRESH_LOCK_HOLD_MAX_MS);
	});

	it('stops the lock-wait timer once the lock is granted', async () => {
		vi.useFakeTimers();
		let signal: AbortSignal | undefined;
		const request = vi.fn(
			async (_name: string, options: LockOptions, fn: () => Promise<unknown>) => {
				signal = options.signal;
				return fn();
			}
		);
		vi.stubGlobal('navigator', { locks: { request } });

		const done = withRefreshLock(async () => {
			await new Promise((resolve) => setTimeout(resolve, REFRESH_LOCK_WAIT_MS + 5_000));
			return 'done';
		});
		await vi.advanceTimersByTimeAsync(REFRESH_LOCK_WAIT_MS + 5_000);

		expect(await done).toBe('done');
		expect(signal?.aborted).toBe(false);
	});

	it('gives up waiting for the cross-tab lock when it is never granted', async () => {
		vi.useFakeTimers();
		const request = vi.fn(
			(_name: string, options: LockOptions) =>
				new Promise<unknown>((_resolve, reject) => {
					options.signal?.addEventListener('abort', () => reject(options.signal?.reason));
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
