import { render, screen } from '@testing-library/svelte';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import * as m from '$lib/paraglide/messages.js';
import ConfirmationResult from './ConfirmationResult.svelte';

const eventpublicdiscoveryConfirmGuestAction = vi.hoisted(() => vi.fn());
vi.mock('$lib/api/generated/sdk.gen', () => ({
	eventpublicdiscoveryConfirmGuestAction
}));

interface MockResult {
	data?: unknown;
	error?: unknown;
	response: { ok: boolean; status: number };
}

function errorResult(status: number, body: unknown): MockResult {
	return { data: undefined, error: body, response: { ok: false, status } };
}

// Prod incident 2026-09-04 ("Kitts Meets"): the client does NOT throw on
// non-2xx — it resolves with { error } and data undefined. Only checking
// `response.data` turned EVERY backend rejection (403 tier rule, 400
// eligibility, expired token, …) into the meaningless hard-coded
// "No data returned from confirmation".
describe('ConfirmationResult — backend rejections surface the real error', () => {
	beforeEach(() => {
		vi.clearAllMocks();
	});

	it('renders the backend detail for a 403 tier-access rejection', async () => {
		eventpublicdiscoveryConfirmGuestAction.mockResolvedValue(
			errorResult(403, { detail: 'You are not allowed to purchase from this tier.' })
		);
		render(ConfirmationResult, { props: { token: 'tok-403' } });

		expect(
			await screen.findByText('You are not allowed to purchase from this tier.')
		).toBeInTheDocument();
		expect(screen.queryByText(/no data returned from confirmation/i)).not.toBeInTheDocument();
	});

	it('renders the eligibility reason for a 400 { allowed: false, reason } body', async () => {
		eventpublicdiscoveryConfirmGuestAction.mockResolvedValue(
			errorResult(400, { allowed: false, reason: 'You must complete the questionnaire first.' })
		);
		render(ConfirmationResult, { props: { token: 'tok-400' } });

		expect(
			await screen.findByText('You must complete the questionnaire first.')
		).toBeInTheDocument();
		expect(screen.queryByText(/no data returned from confirmation/i)).not.toBeInTheDocument();
	});

	it('localizes a recognized backend message (expired token)', async () => {
		eventpublicdiscoveryConfirmGuestAction.mockResolvedValue(
			errorResult(400, { detail: 'This token has expired' })
		);
		render(ConfirmationResult, { props: { token: 'tok-expired' } });

		expect(
			await screen.findByText('This confirmation link has expired. Please request a new one.')
		).toBeInTheDocument();
	});

	it('keeps the no-data message only for a truly empty 2xx response', async () => {
		eventpublicdiscoveryConfirmGuestAction.mockResolvedValue({
			data: undefined,
			error: undefined,
			response: { ok: true, status: 200 }
		});
		render(ConfirmationResult, { props: { token: 'tok-empty' } });

		// Appears in both the visible alert and the sr-only live region. (The generic
		// message is now translated: confirmationResult.invalidResponse.)
		expect(
			(await screen.findAllByText(/couldn't process the confirmation/i)).length
		).toBeGreaterThan(0);
	});

	const refused = (code: string, status = 400) =>
		errorResult(status, { detail: 'Server text', code, tier_id: 't1', index: 1 });
	const retry = () => screen.queryByRole('button', { name: m['guest_attendance.retry']() });

	it.each([
		['day_member_refused', () => m['dayMember.errorRefused']()],
		['day_member_declined', () => m['dayMember.errorDeclined']()],
		// The request already refused an email that is twice in the cart.
		['day_member_duplicate', () => m['dayMember.errorDuplicateHeld']()]
	])('names the person of %s and offers no useless retry', async (code, text) => {
		eventpublicdiscoveryConfirmGuestAction.mockResolvedValue(refused(code));
		render(ConfirmationResult, { props: { token: 'tok-person' } });
		const place = m['dayMember.personNumber']({ number: 2 });
		expect(
			await screen.findByText(`${place}: ${text()} ${m['dayMember.startAgain']()}`)
		).toBeInTheDocument();
		expect(retry()).not.toBeInTheDocument();
	});

	it('says that the guest has an own ticket, and asks for no name', async () => {
		eventpublicdiscoveryConfirmGuestAction.mockResolvedValue(refused('day_member_required'));
		render(ConfirmationResult, { props: { token: 'tok-own' } });
		expect(
			await screen.findByText(
				`${m['dayMember.ownTicketHeldHint']()} ${m['dayMember.startAgain']()}`
			)
		).toBeInTheDocument();
		expect(retry()).not.toBeInTheDocument();
	});

	it('keeps the retry for the daily limit and for other refusals', async () => {
		eventpublicdiscoveryConfirmGuestAction.mockResolvedValue(refused('day_member_limit', 429));
		const view = render(ConfirmationResult, { props: { token: 'tok-limit' } });
		const place = m['dayMember.personNumber']({ number: 2 });
		expect(await screen.findByText(`${place}: ${m['dayMember.errorLimit']()}`)).toBeInTheDocument();
		expect(retry()).toBeInTheDocument();
		view.unmount();
		eventpublicdiscoveryConfirmGuestAction.mockResolvedValue(errorResult(400, { detail: 'Nope' }));
		render(ConfirmationResult, { props: { token: 'tok-other' } });
		expect(await screen.findByText('Nope')).toBeInTheDocument();
		expect(retry()).toBeInTheDocument();
	});
});
