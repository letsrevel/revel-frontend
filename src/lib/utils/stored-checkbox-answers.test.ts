import { beforeEach, describe, expect, it, vi } from 'vitest';
import { loadRsvpAnswers, loadTicketAnswers } from './stored-checkbox-answers';

const sdk = vi.hoisted(() => ({
	eventadminticketsGetTicket: vi.fn(),
	eventadminrsvpsGetRsvp: vi.fn()
}));
vi.mock('$lib/api/generated/sdk.gen', async (importOriginal) => ({
	...(await importOriginal<Record<string, unknown>>()),
	...sdk
}));

const ref = { eventId: 'event-1', id: 'item-1', accessToken: 'jwt' };

// The client gives an error back, it does not throw: without this rule staff
// would read "no answers" after a failed request.
describe.each([
	['ticket', loadTicketAnswers, sdk.eventadminticketsGetTicket],
	['RSVP', loadRsvpAnswers, sdk.eventadminrsvpsGetRsvp]
])('stored answers of one %s', (_name, load, get) => {
	beforeEach(() => vi.clearAllMocks());

	it.each([
		['an error', { error: { detail: 'Forbidden' } }],
		['an empty response', {}]
	])('rejects after %s', async (_case, response) => {
		get.mockResolvedValue(response);
		await expect(load(ref)).rejects.toThrow();
	});

	it('gives an empty list when nothing is stored', async () => {
		get.mockResolvedValue({ data: { checkbox_answers: null, checkbox_answered_at: null } });
		await expect(load(ref)).resolves.toEqual({ answers: [], answeredAt: null });
	});
});
