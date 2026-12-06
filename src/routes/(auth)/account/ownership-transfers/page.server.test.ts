import { describe, it, expect, vi, beforeEach } from 'vitest';
import * as m from '$lib/paraglide/messages.js';

const listMine = vi.hoisted(() => vi.fn());
const cancelByRecipient = vi.hoisted(() => vi.fn());
vi.mock('$lib/api/generated', () => ({
	ownershiptransfersListMine: listMine,
	ownershiptransfersCancelByRecipient: cancelByRecipient
}));
vi.mock('$lib/server/logger', () => ({ log: { error: vi.fn() } }));

import { load, actions } from './+page.server';

const cookies = { get: vi.fn().mockReturnValue('tok') };
const fetchMock = vi.fn();

function runLoad(flag: boolean) {
	return load({
		parent: async () => ({ features: { ownership_transfer: flag } }),
		cookies,
		fetch: fetchMock
	} as unknown as Parameters<typeof load>[0]);
}

function runCancel(id?: string) {
	const body = new FormData();
	if (id) body.set('transfer_id', id);
	return actions.cancel({
		request: { formData: async () => body },
		cookies,
		fetch: fetchMock
	} as unknown as Parameters<typeof actions.cancel>[0]);
}

const failed = (status: number, error: unknown) => ({
	data: undefined,
	error,
	response: new Response(null, { status })
});

beforeEach(() => {
	listMine.mockReset();
	cancelByRecipient.mockReset();
});

describe('ownership transfers load', () => {
	it('404s while the flag is off and never calls the API', async () => {
		await expect(runLoad(false)).rejects.toMatchObject({ status: 404 });
		expect(listMine).not.toHaveBeenCalled();
	});

	it('returns the transfers with the bearer token', async () => {
		listMine.mockResolvedValue({
			data: [{ id: 't1' }],
			error: undefined,
			response: new Response(null, { status: 200 })
		});
		const result = await runLoad(true);
		expect(result).toEqual({ transfers: [{ id: 't1' }], loadError: null });
		expect(listMine.mock.calls[0][0].headers.Authorization).toBe('Bearer tok');
	});

	it('maps a failure to a message instead of a 500', async () => {
		listMine.mockResolvedValue(failed(403, undefined));
		const result = await runLoad(true);
		expect(result).toEqual({
			transfers: [],
			loadError: m['ownershipTransfer.error.forbidden']()
		});
	});

	it('maps a network failure to the generic message', async () => {
		listMine.mockResolvedValue({ data: undefined, error: new TypeError('x'), response: undefined });
		const result = await runLoad(true);
		expect(result).toMatchObject({ loadError: m['ownershipTransfer.error.generic']() });
	});
});

describe('cancel action', () => {
	it('cancels by transfer id', async () => {
		cancelByRecipient.mockResolvedValue({
			data: undefined,
			error: undefined,
			response: new Response(null, { status: 204 })
		});
		expect(await runCancel('t1')).toEqual({ cancelled: true, transferId: 't1' });
		expect(cancelByRecipient.mock.calls[0][0].path).toEqual({ transfer_id: 't1' });
	});

	it('maps a 404 to the not-found copy', async () => {
		cancelByRecipient.mockResolvedValue(failed(404, undefined));
		expect(await runCancel('t1')).toMatchObject({
			status: 404,
			data: { cancelError: m['ownershipTransfer.error.not_found']() }
		});
	});

	it('maps a coded refusal, never the backend detail', async () => {
		cancelByRecipient.mockResolvedValue(
			failed(403, { code: 'forbidden', detail: 'Raw server text' })
		);
		const result = await runCancel('t1');
		expect(JSON.stringify(result)).not.toContain('Raw server text');
		expect(result).toMatchObject({
			data: { cancelError: m['ownershipTransfer.error.forbidden']() }
		});
	});

	it('rejects a missing id without calling the API', async () => {
		expect(await runCancel()).toMatchObject({ status: 400 });
		expect(cancelByRecipient).not.toHaveBeenCalled();
	});
});
