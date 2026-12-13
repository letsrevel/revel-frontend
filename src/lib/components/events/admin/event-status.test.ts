import { describe, it, expect, vi, beforeEach, type Mock } from 'vitest';
import type { EventDetailSchema } from '$lib/api/generated/types.gen';

vi.mock('$lib/api/generated/sdk.gen', () => ({ eventadmincoreUpdateEventStatus: vi.fn() }));
import { eventadmincoreUpdateEventStatus } from '$lib/api/generated/sdk.gen';
import { OrgVisibilityCancelled } from '$lib/components/organization/org-visibility-prompt.svelte';
import { isSilentStatusError, sendEventStatus } from './event-status';

const send = vi.mocked(eventadmincoreUpdateEventStatus);
const TOO_LOW = { code: 'org_visibility_too_low', required_min: 'unlisted' };

function run(
	ask: (r: unknown) => Promise<unknown>,
	accessToken: string | null = 'tok'
): { result: Promise<EventDetailSchema>; prompt: { ask: Mock; inform: Mock } } {
	const prompt = { ask: vi.fn(ask), inform: vi.fn().mockResolvedValue(undefined) };
	const result = sendEventStatus({
		eventId: 'e1',
		status: 'open',
		accessToken,
		prompt: prompt as never
	});
	return { result, prompt };
}

describe('sendEventStatus', () => {
	beforeEach(() => vi.clearAllMocks());

	it('returns the data on success with one call and no org_visibility', async () => {
		send.mockResolvedValue({ data: { id: 'e1' } } as never);
		const { result, prompt } = run(async () => 'public');
		await expect(result).resolves.toEqual({ id: 'e1' });
		expect(send).toHaveBeenCalledOnce();
		expect(send.mock.calls[0][0].body).toBeUndefined();
		expect(send.mock.calls[0][0].path).toEqual({ event_id: 'e1', status: 'open' });
		expect(prompt.ask).not.toHaveBeenCalled();
	});

	it('asks on 409, then retries with the chosen org_visibility in the body', async () => {
		send
			.mockResolvedValueOnce({ error: TOO_LOW } as never)
			.mockResolvedValueOnce({ data: { id: 'e1' } } as never);
		const { result, prompt } = run(async () => 'public');
		await expect(result).resolves.toEqual({ id: 'e1' });
		expect(prompt.ask).toHaveBeenCalledWith({ requiredMin: 'unlisted', allowed: undefined });
		expect(send).toHaveBeenCalledTimes(2);
		expect(send.mock.calls[1][0].body).toEqual({ org_visibility: 'public' });
	});

	it('cancels with one call and OrgVisibilityCancelled when the prompt is dismissed', async () => {
		send.mockResolvedValue({ error: TOO_LOW } as never);
		const { result } = run(async () => null);
		await expect(result).rejects.toBeInstanceOf(OrgVisibilityCancelled);
		expect(send).toHaveBeenCalledOnce();
	});

	it('informs without a retry when the user cannot change the organization', async () => {
		send.mockResolvedValue({ error: { ...TOO_LOW, can_change_org: false } } as never);
		const { result, prompt } = run(async () => 'public');
		await expect(result).rejects.toBeInstanceOf(OrgVisibilityCancelled);
		expect(send).toHaveBeenCalledOnce();
		expect(prompt.ask).not.toHaveBeenCalled();
		expect(prompt.inform).toHaveBeenCalledWith({ requiredMin: 'unlisted' });
	});

	it('uses the backend detail for other errors', async () => {
		send.mockResolvedValue({ error: { detail: 'Event is full' } } as never);
		await expect(run(async () => 'public').result).rejects.toThrow('Event is full');
	});

	it('falls back to the generic text when the error has no detail or data is missing', async () => {
		send.mockResolvedValueOnce({ error: {} } as never).mockResolvedValueOnce({} as never);
		await expect(run(async () => null).result).rejects.toThrow(/status/i);
		await expect(run(async () => null).result).rejects.toThrow(/status/i);
	});

	it('refuses without a token and sends nothing', async () => {
		await expect(run(async () => null, null).result).rejects.toThrow();
		expect(send).not.toHaveBeenCalled();
	});
});

describe('isSilentStatusError', () => {
	it('is true only for the cancel error', () => {
		expect(isSilentStatusError(new OrgVisibilityCancelled())).toBe(true);
		expect(isSilentStatusError(new Error('x'))).toBe(false);
		expect(isSilentStatusError(undefined)).toBe(false);
	});
});
