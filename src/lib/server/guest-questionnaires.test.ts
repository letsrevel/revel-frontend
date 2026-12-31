import { describe, it, expect, vi, beforeEach } from 'vitest';

const listPublic = vi.hoisted(() => vi.fn());
vi.mock('$lib/api/client', () => ({
	eventpublicattendanceGetQuestionnaire: vi.fn(),
	eventpublicguestquestionnaireListGuestQuestionnaires: listPublic,
	eventpublicdiscoveryGetEventTokenDetails: vi.fn()
}));
vi.mock('$lib/server/logger', () => ({
	log: { warning: vi.fn(), error: vi.fn(), debug: vi.fn(), info: vi.fn() }
}));

import { firstGuestQuestionnaireId } from './guest-questionnaires';

const EVENT = { id: 'ev-1', can_attend_without_login: true, accept_guest_questionnaires: true };

beforeEach(() => {
	listPublic.mockReset();
});

describe('firstGuestQuestionnaireId', () => {
	it('gives up on a stalled request, so that it cannot hold the event page', async () => {
		// The client reports an abort as an error without a response; it does not throw.
		listPublic.mockImplementation(
			({ signal }: { signal?: AbortSignal }) =>
				new Promise((resolve) =>
					signal?.addEventListener('abort', () =>
						resolve({ data: undefined, error: signal.reason, response: undefined })
					)
				)
		);

		await expect(firstGuestQuestionnaireId(vi.fn(), EVENT, {}, 20)).resolves.toBeNull();
	});
});
