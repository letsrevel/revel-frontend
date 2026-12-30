import { describe, it, expect, vi, beforeEach } from 'vitest';
import { isHttpError } from '@sveltejs/kit';

const setHeaders = vi.fn();
vi.mock('$app/server', () => ({ getRequestEvent: () => ({ setHeaders }) }));

vi.mock('./logger', () => ({
	log: { debug: vi.fn(), info: vi.fn(), warning: vi.fn(), error: vi.fn() }
}));

import {
	throwIfTemporaryFailure,
	throwIfTransientUpstream,
	throwIfUnexpectedClientError,
	throwIfUpstreamFailed
} from './upstream';
import { isTemporaryFailure } from '$lib/utils/temporary-failure';
import { log } from './logger';

function statusThrownFor(response: Response | undefined): number | null {
	try {
		throwIfTransientUpstream(response);
		return null;
	} catch (err) {
		if (isHttpError(err)) return err.status;
		throw err;
	}
}

describe('throwIfTransientUpstream', () => {
	it('throws 429 (not a 5xx) for an upstream 429 and forwards Retry-After', () => {
		setHeaders.mockClear();
		const res = new Response(null, { status: 429, headers: { 'Retry-After': '30' } });
		expect(statusThrownFor(res)).toBe(429);
		expect(setHeaders).toHaveBeenCalledWith({ 'retry-after': '30' });
	});

	it('throws 429 without a header when the upstream sent no Retry-After', () => {
		setHeaders.mockClear();
		expect(statusThrownFor(new Response(null, { status: 429 }))).toBe(429);
		expect(setHeaders).not.toHaveBeenCalled();
	});

	it.each([500, 502, 503, 504])('throws 503 for an upstream %i', (status) => {
		expect(statusThrownFor(new Response(null, { status }))).toBe(503);
	});

	it.each([200, 401, 403, 404, 410, 422])('returns normally for an upstream %i', (status) => {
		expect(statusThrownFor(new Response(null, { status }))).toBeNull();
	});

	it('returns normally when there is no response (network-level failure)', () => {
		expect(statusThrownFor(undefined)).toBeNull();
	});
});

describe('throwIfUpstreamFailed', () => {
	beforeEach(() => vi.clearAllMocks());

	function statusThrownForResult(result: { error?: unknown; response?: Response }): number | null {
		try {
			throwIfUpstreamFailed('thing_failed', result, 'Failed', { item_id: 'i-1' });
			return null;
		} catch (err) {
			if (isHttpError(err)) return err.status;
			throw err;
		}
	}

	it.each([200, 201, 204])('returns normally and logs nothing for an upstream %i', (status) => {
		expect(statusThrownForResult({ response: new Response(null, { status }) })).toBeNull();
		expect(log.warning).not.toHaveBeenCalled();
		expect(log.error).not.toHaveBeenCalled();
	});

	it.each([400, 401, 403, 404, 422])(
		'passes an upstream %i through and logs it at warning with the body',
		(status) => {
			const body = { detail: 'You do not have permission to perform this action.' };
			const result = { error: body, response: new Response(null, { status }) };

			expect(statusThrownForResult(result)).toBe(status);
			expect(log.error).not.toHaveBeenCalled();
			expect(log.warning).toHaveBeenCalledWith('thing_failed', {
				item_id: 'i-1',
				upstream_status: status,
				upstream_error: body
			});
		}
	);

	it.each([500, 502, 503])('maps an upstream %i to 502 and logs it at error', (status) => {
		const result = { error: 'boom', response: new Response(null, { status }) };

		expect(statusThrownForResult(result)).toBe(502);
		expect(log.error).toHaveBeenCalledWith('thing_failed', {
			item_id: 'i-1',
			upstream_status: status,
			upstream_error: 'boom'
		});
	});

	it('maps a missing response (network-level failure) to 502', () => {
		expect(statusThrownForResult({ error: new TypeError('fetch failed') })).toBe(502);
		expect(log.error).toHaveBeenCalledOnce();
	});

	it('never logs the request (it carries the Authorization header)', () => {
		const result = {
			error: { detail: 'nope' },
			request: new Request('https://api.example/x', {
				headers: { Authorization: 'Bearer secret-token' }
			}),
			response: new Response(null, { status: 403 })
		};

		statusThrownForResult(result);
		expect(JSON.stringify(vi.mocked(log.warning).mock.calls)).not.toContain('secret-token');
	});
});

describe('throwIfUnexpectedClientError', () => {
	const run = (status: number | undefined, forbidden?: string) => {
		try {
			throwIfUnexpectedClientError(
				'evt',
				status === undefined ? undefined : new Response(null, { status }),
				'generic',
				{ slug: 's' },
				forbidden
			);
			return null;
		} catch (err) {
			if (isHttpError(err)) return { status: err.status, message: err.body.message };
			throw err;
		}
	};

	it.each([400, 401, 422])(
		'throws the same %i with the generic message and logs the status',
		(status) => {
			vi.mocked(log.warning).mockClear();
			expect(run(status)).toEqual({ status, message: 'generic' });
			expect(log.warning).toHaveBeenCalledWith('evt', { slug: 's', upstream_status: status });
		}
	);

	it('uses the forbidden message for a 403 when given', () => {
		expect(run(403, 'nope')).toEqual({ status: 403, message: 'nope' });
		expect(run(403)).toEqual({ status: 403, message: 'generic' });
	});

	it.each([200, 404, 410, 429, 500, 503])('returns normally for %i', (status) => {
		expect(run(status)).toBeNull();
	});

	it('returns normally with no response', () => {
		expect(run(undefined)).toBeNull();
	});
});

const answered = (status: number, data?: unknown) => ({
	data,
	response: new Response(null, { status })
});

describe('isTemporaryFailure', () => {
	it.each([429, 500, 502, 503])('is true for an upstream %i', (status) => {
		expect(isTemporaryFailure(answered(status))).toBe(true);
	});

	it('is true for no response, and for a success without data', () => {
		expect(isTemporaryFailure({ error: {}, response: undefined })).toBe(true);
		expect(isTemporaryFailure(answered(200))).toBe(true);
	});

	it.each([400, 401, 403, 404, 410, 422])('is false for a refusal (%i)', (status) => {
		expect(isTemporaryFailure(answered(status))).toBe(false);
	});

	it('is false for a success with data', () => {
		expect(isTemporaryFailure(answered(200, {}))).toBe(false);
	});
});

describe('throwIfTemporaryFailure', () => {
	beforeEach(() => vi.clearAllMocks());

	function thrownBy(result: Parameters<typeof throwIfTemporaryFailure>[1]): number | null {
		try {
			throwIfTemporaryFailure('x_unavailable', result, { slug: 'acme' });
			return null;
		} catch (err) {
			if (isHttpError(err)) return err.status;
			throw err;
		}
	}

	it.each([
		[undefined, 503],
		[200, 503],
		[429, 429],
		[500, 503]
	])('upstream %s throws %i and logs the status only', (upstream, status) => {
		const response = upstream ? new Response(null, { status: upstream }) : undefined;

		expect(thrownBy({ error: { detail: 'secret' }, response })).toBe(status);
		expect(log.error).toHaveBeenCalledWith('x_unavailable', {
			slug: 'acme',
			upstream_status: upstream
		});
	});

	it('returns normally for a refusal and for data, without a log', () => {
		expect(thrownBy(answered(403))).toBeNull();
		expect(thrownBy(answered(200, {}))).toBeNull();
		expect(log.error).not.toHaveBeenCalled();
	});
});
