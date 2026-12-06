import { describe, it, expect, vi, beforeEach } from 'vitest';
import * as m from '$lib/paraglide/messages.js';
import { actions, load } from './+page.server';
import {
	accountMe,
	organizationadminownershiptransferCancelTransfer,
	organizationadminownershiptransferGetTransfer,
	organizationadminownershiptransferStartTransfer
} from '$lib/api/generated/sdk.gen';

vi.mock('$lib/api/generated/sdk.gen', () => ({
	accountMe: vi.fn(),
	organizationadminownershiptransferGetTransfer: vi.fn(),
	organizationadminownershiptransferStartTransfer: vi.fn(),
	organizationadminownershiptransferCancelTransfer: vi.fn()
}));
vi.mock('$lib/server/logger', () => ({
	log: { debug: vi.fn(), info: vi.fn(), warning: vi.fn(), error: vi.fn() }
}));

const getTransfer = vi.mocked(organizationadminownershiptransferGetTransfer);
const startTransfer = vi.mocked(organizationadminownershiptransferStartTransfer);
const cancelTransfer = vi.mocked(organizationadminownershiptransferCancelTransfer);
const me = vi.mocked(accountMe);

const TRANSFER = {
	id: 't-1',
	status: 'offered',
	recipient_email: 'new@example.com',
	previous_owner_role: 'stay_staff'
};

const ok = (data: unknown, status = 200) => ({
	data,
	response: new Response(null, { status })
});
const refused = (status: number, error: unknown, headers?: Record<string, string>) => ({
	data: undefined,
	error,
	response: new Response(null, { status, headers })
});
// The mocks are partial on purpose; cast once.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const asResult = (r: unknown) => r as any;

type LoadArg = Parameters<typeof load>[0];
function runLoad(parent: { features?: unknown; isOwner: boolean }) {
	const event = {
		parent: async () => parent,
		params: { slug: 'acme' },
		cookies: { get: () => 'TOKEN' },
		fetch: vi.fn()
	} as unknown as LoadArg;
	return Promise.resolve(load(event));
}
const ON = { features: { ownership_transfer: true }, isOwner: true };

function formOf(fields: Record<string, string>) {
	const fd = new FormData();
	for (const [k, v] of Object.entries(fields)) fd.set(k, v);
	return fd;
}
const VALID = {
	recipient_email: 'new@example.com',
	recipient_email_confirm: 'NEW@example.com',
	previous_owner_role: 'leave',
	password: 'hunter2-secret',
	otp: '123456',
	acknowledge: 'true'
};
function event(fields: Record<string, string>) {
	return {
		request: new Request('http://x', { method: 'POST', body: formOf(fields) }),
		params: { slug: 'acme' },
		cookies: { get: () => 'TOKEN' },
		fetch: vi.fn()
	};
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const runStart = (fields: Record<string, string>) => (actions.start as any)(event(fields));
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const runCancel = () => (actions.cancel as any)(event({}));

/** SvelteKit `fail()` result: `{ status, data }`. */
const dataOf = (r: unknown) => (r as { data: Record<string, unknown> }).data;

beforeEach(() => {
	vi.clearAllMocks();
	me.mockResolvedValue(asResult(ok({ totp_active: true })));
	getTransfer.mockResolvedValue(asResult(ok(TRANSFER)));
});

describe('ownership transfer load', () => {
	it('404s when the platform flag is off, even for the owner', async () => {
		await expect(
			runLoad({ features: { ownership_transfer: false }, isOwner: true })
		).rejects.toMatchObject({
			status: 404
		});
		expect(getTransfer).not.toHaveBeenCalled();
	});

	it('404s when features are missing (fail closed)', async () => {
		await expect(runLoad({ isOwner: true })).rejects.toMatchObject({ status: 404 });
	});

	it('403s a non-owner when the flag is on', async () => {
		await expect(runLoad({ ...ON, isOwner: false })).rejects.toMatchObject({ status: 403 });
		expect(getTransfer).not.toHaveBeenCalled();
	});

	it('returns the open transfer and the 2FA state', async () => {
		await expect(runLoad(ON)).resolves.toEqual({
			transfer: TRANSFER,
			loadError: null,
			totpActive: true
		});
		expect(getTransfer.mock.calls[0][0]).toMatchObject({
			path: { slug: 'acme' },
			headers: { Authorization: 'Bearer TOKEN' }
		});
	});

	it('maps a 404 from the API to "no open transfer"', async () => {
		getTransfer.mockResolvedValue(asResult(refused(404, { detail: 'none' })));
		await expect(runLoad(ON)).resolves.toEqual({
			transfer: null,
			loadError: null,
			totpActive: true
		});
	});

	it('shows a message for any other failure instead of throwing', async () => {
		getTransfer.mockResolvedValue(asResult(refused(500, { detail: 'boom' })));
		await expect(runLoad(ON)).resolves.toEqual({
			transfer: null,
			loadError: m['ownershipTransfer.error.generic'](),
			totpActive: true
		});
	});

	it('treats a failed account lookup as no 2FA, without failing the page', async () => {
		me.mockRejectedValue(new Error('down'));
		await expect(runLoad(ON)).resolves.toMatchObject({ totpActive: false });
	});
});

describe('start action', () => {
	it('sends the trimmed values and returns started on 201, with no secret in the data', async () => {
		startTransfer.mockResolvedValue(asResult(ok(TRANSFER, 201)));
		const result = await runStart({ ...VALID, recipient_email: ' new@example.com ' });
		expect(startTransfer).toHaveBeenCalledTimes(1);
		expect(startTransfer.mock.calls[0][0]).toMatchObject({
			path: { slug: 'acme' },
			body: {
				recipient_email: 'new@example.com',
				previous_owner_role: 'leave',
				password: 'hunter2-secret',
				otp: '123456',
				acknowledge: true
			}
		});
		expect(result).toEqual({ action: 'start', started: true });
		expect(JSON.stringify(result)).not.toContain('hunter2');
	});

	it('sends otp as null when none was typed', async () => {
		startTransfer.mockResolvedValue(asResult(ok(TRANSFER, 201)));
		await runStart({ ...VALID, otp: '' });
		expect(startTransfer.mock.calls[0][0].body.otp).toBeNull();
	});

	it('refuses mismatched emails before calling the API', async () => {
		const result = await runStart({ ...VALID, recipient_email_confirm: 'other@example.com' });
		expect(startTransfer).not.toHaveBeenCalled();
		expect(result).toMatchObject({ status: 400 });
		expect(dataOf(result).errors).toMatchObject({
			recipient_email_confirm: m['ownershipTransfer.owner.form.errors.emailMismatch']()
		});
	});

	it('refuses a missing acknowledgement before calling the API', async () => {
		const result = await runStart({ ...VALID, acknowledge: '' });
		expect(startTransfer).not.toHaveBeenCalled();
		expect(dataOf(result).errors).toMatchObject({
			acknowledge: m['ownershipTransfer.owner.form.errors.acknowledgeRequired']()
		});
	});

	it('refuses a missing password, a missing email and a bad role', async () => {
		const result = await runStart({
			...VALID,
			password: '',
			recipient_email: '',
			recipient_email_confirm: '',
			previous_owner_role: 'owner'
		});
		expect(startTransfer).not.toHaveBeenCalled();
		expect(Object.keys(dataOf(result).errors as object).sort()).toEqual([
			'password',
			'previous_owner_role',
			'recipient_email',
			'recipient_email_confirm'
		]);
	});

	it('keeps the typed values but never the password or code, on a validation failure', async () => {
		const result = await runStart({ ...VALID, acknowledge: '' });
		expect(dataOf(result).values).toEqual({
			recipient_email: 'new@example.com',
			recipient_email_confirm: 'NEW@example.com',
			previous_owner_role: 'leave'
		});
		const json = JSON.stringify(result);
		expect(json).not.toContain('hunter2');
		expect(json).not.toContain('123456');
	});

	it.each([
		['invalid_password', 'password', m['ownershipTransfer.error.invalid_password']()],
		['invalid_otp', 'otp', m['ownershipTransfer.error.invalid_otp']()],
		['already_open', undefined, m['ownershipTransfer.error.already_open']()],
		['email_mismatch', 'recipient_email_confirm', m['ownershipTransfer.error.email_mismatch']()]
	])('maps the API code %s to its copy', async (code, field, text) => {
		startTransfer.mockResolvedValue(asResult(refused(400, { detail: 'server text', code })));
		const result = await runStart(VALID);
		expect(result).toMatchObject({ status: 400 });
		expect(dataOf(result)).toMatchObject({ action: 'start', error: text, field });
	});

	it('maps a 429 password_locked to the password field with the minutes', async () => {
		startTransfer.mockResolvedValue(
			asResult(refused(429, { code: 'password_locked' }, { 'Retry-After': '900' }))
		);
		const result = await runStart(VALID);
		expect(result).toMatchObject({ status: 429 });
		expect(dataOf(result)).toMatchObject({
			error: m['totpLock.passwordPaused']({ minutes: 15 }),
			field: 'password'
		});
	});

	it('never puts the password or code into failure data', async () => {
		startTransfer.mockResolvedValue(
			asResult(refused(400, { detail: 'x', code: 'invalid_password' }))
		);
		const json = JSON.stringify(await runStart(VALID));
		expect(json).not.toContain('hunter2');
		expect(json).not.toContain('123456');
	});

	it('reports a network failure as a generic failure', async () => {
		startTransfer.mockResolvedValue(asResult({ error: new TypeError('fetch failed') }));
		const result = await runStart(VALID);
		expect(result).toMatchObject({ status: 502 });
		expect(dataOf(result).error).toBe(m['ownershipTransfer.error.generic']());
	});
});

describe('cancel action', () => {
	it('returns cancelled on 204', async () => {
		cancelTransfer.mockResolvedValue(asResult(ok(undefined, 204)));
		await expect(runCancel()).resolves.toEqual({ action: 'cancel', cancelled: true });
		expect(cancelTransfer.mock.calls[0][0]).toMatchObject({
			path: { slug: 'acme' },
			headers: { Authorization: 'Bearer TOKEN' }
		});
	});

	it('maps a failure to its copy', async () => {
		cancelTransfer.mockResolvedValue(asResult(refused(404, { detail: 'none' })));
		const result = await runCancel();
		expect(result).toMatchObject({ status: 404 });
		expect(dataOf(result)).toEqual({
			action: 'cancel',
			error: m['ownershipTransfer.error.not_found']()
		});
	});

	it('maps a 403 to the owner-only copy', async () => {
		cancelTransfer.mockResolvedValue(asResult(refused(403, { detail: 'no' })));
		expect(dataOf(await runCancel()).error).toBe(m['ownershipTransfer.error.forbidden']());
	});
});
