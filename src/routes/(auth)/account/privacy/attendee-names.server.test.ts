import { describe, it, expect, vi, beforeEach } from 'vitest';
import * as m from '$lib/paraglide/messages.js';

const getSharing = vi.hoisted(() => vi.fn());
const setSharing = vi.hoisted(() => vi.fn());
vi.mock('$lib/api/generated', () => ({
	accountExportData: vi.fn(),
	accountDeleteAccountRequest: vi.fn(),
	attendeenamesharingGetSharing: getSharing,
	attendeenamesharingSetSharing: setSharing
}));
const getFeatures = vi.hoisted(() => vi.fn());
vi.mock('$lib/server/features', () => ({ getFeatures }));
vi.mock('$lib/server/logger', () => ({ log: { error: vi.fn() } }));

import { load, actions } from './+page.server';

const cookies = { get: vi.fn().mockReturnValue('tok') };
const fetchMock = vi.fn();
const ok = (data: unknown) => ({
	data,
	error: undefined,
	response: new Response(null, { status: 200 })
});
const failed = (status: number) => ({
	data: undefined,
	error: { detail: 'x' },
	response: new Response(null, { status })
});

function runLoad() {
	return load({ cookies, fetch: fetchMock } as unknown as Parameters<typeof load>[0]);
}
function runSet(value: string | null) {
	const body = new FormData();
	if (value !== null) body.set('shared', value);
	return actions.setAttendeeNameSharing({
		request: { formData: async () => body },
		cookies,
		fetch: fetchMock
	} as unknown as Parameters<typeof actions.setAttendeeNameSharing>[0]);
}

beforeEach(() => {
	getSharing.mockReset();
	setSharing.mockReset();
	getFeatures.mockReset();
	getFeatures.mockResolvedValue({ org_webhooks: true });
});

describe('attendee name sharing load', () => {
	it('returns the saved choice', async () => {
		getSharing.mockResolvedValue(ok({ shared: false }));
		expect(await runLoad()).toEqual({
			attendeeNameSharing: false,
			attendeeNameSharingEnabled: true
		});
		expect(getSharing.mock.calls[0][0].headers.Authorization).toBe('Bearer tok');
	});

	it('returns null when the call fails, so the page still loads', async () => {
		getSharing.mockResolvedValue(failed(500));
		expect(await runLoad()).toEqual({
			attendeeNameSharing: null,
			attendeeNameSharingEnabled: true
		});
	});

	it('returns null when the request throws', async () => {
		getSharing.mockRejectedValue(new Error('boom'));
		expect(await runLoad()).toEqual({
			attendeeNameSharing: null,
			attendeeNameSharingEnabled: true
		});
	});
});

describe('org_webhooks flag off', () => {
	it.each([{ org_webhooks: false }, {}])('load skips the API (%j)', async (flags) => {
		getFeatures.mockResolvedValue(flags);
		expect(await runLoad()).toEqual({
			attendeeNameSharing: null,
			attendeeNameSharingEnabled: false
		});
		expect(getSharing).not.toHaveBeenCalled();
	});

	it('action refuses with 404 without calling the API', async () => {
		getFeatures.mockResolvedValue({ org_webhooks: false });
		expect(await runSet('true')).toMatchObject({ status: 404 });
		expect(setSharing).not.toHaveBeenCalled();
	});
});

describe('setAttendeeNameSharing action', () => {
	it('saves an objection (false)', async () => {
		setSharing.mockResolvedValue(ok({ shared: false }));
		expect(await runSet('false')).toEqual({ attendeeNamesSaved: true, shared: false });
		expect(setSharing.mock.calls[0][0].body).toEqual({ shared: false });
	});

	it('saves true', async () => {
		setSharing.mockResolvedValue(ok({ shared: true }));
		expect(await runSet('true')).toEqual({ attendeeNamesSaved: true, shared: true });
		expect(setSharing.mock.calls[0][0].body).toEqual({ shared: true });
	});

	it('reports a failed save', async () => {
		setSharing.mockResolvedValue(failed(500));
		expect(await runSet('true')).toMatchObject({
			status: 500,
			data: { errors: { attendeeNames: m['accountPrivacyPage.attendeeNames.saveError']() } }
		});
	});

	it('rejects a bad value without calling the API', async () => {
		expect(await runSet('maybe')).toMatchObject({ status: 400 });
		expect(setSharing).not.toHaveBeenCalled();
	});
});
