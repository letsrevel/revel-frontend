import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as m from '$lib/paraglide/messages.js';
import ConfirmationResult from './ConfirmationResult.svelte';

const eventpublicdiscoveryConfirmGuestAction = vi.hoisted(() => vi.fn());
const eventpublicguestGuestCheckoutSession = vi.hoisted(() => vi.fn());
const clearGuestHoldToken = vi.hoisted(() => vi.fn());
vi.mock('$lib/api/generated/sdk.gen', () => ({
	eventpublicdiscoveryConfirmGuestAction,
	eventpublicguestGuestCheckoutSession
}));
vi.mock('$lib/utils/guest-hold', () => ({ clearGuestHoldToken }));

interface MockResult {
	data?: unknown;
	error?: unknown;
	response: { ok: boolean; status: number };
}

function errorResult(status: number, body: unknown): MockResult {
	return { data: undefined, error: body, response: { ok: false, status } };
}

const refusedPerson = (): MockResult =>
	errorResult(400, { detail: 'Server text', code: 'day_member_refused', tier_id: 't1', index: 0 });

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

	it('shows a used link as already confirmed, not as a failure, in every API language', async () => {
		eventpublicdiscoveryConfirmGuestAction.mockResolvedValue(
			errorResult(401, { detail: 'Der Token steht auf der Sperrliste.' })
		);
		render(ConfirmationResult, { props: { token: 'tok-used' } });

		const title = m['confirmationResult.alreadyConfirmedTitle']();
		expect(await screen.findByRole('heading', { name: title })).toBeInTheDocument();
		expect(screen.getByRole('status')).toHaveTextContent(title);
		expect(screen.queryByRole('alert')).not.toBeInTheDocument();
		expect(screen.queryByText(/Sperrliste/)).not.toBeInTheDocument();
		expect(
			screen.queryByRole('button', { name: m['guest_attendance.retry']() })
		).not.toBeInTheDocument();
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

describe('ConfirmationResult: the confirmed cart still has to be paid (#1267)', () => {
	const replace = vi.fn();
	const url = 'https://checkout.stripe.test/session';
	const ticket = { id: 'tk1', event: { id: 'ev1' }, tier: { id: 't1', name: 'General' } };

	beforeEach(() => {
		vi.clearAllMocks();
		vi.stubGlobal('location', { replace, href: '' });
	});
	afterEach(() => {
		vi.unstubAllGlobals();
	});

	const confirmed = (data: Record<string, unknown>) =>
		eventpublicdiscoveryConfirmGuestAction.mockResolvedValue({
			data,
			error: undefined,
			response: { ok: true, status: 200 }
		});
	const unpaid = { requires_payment: true, reservation_id: 'res-1', tickets: [ticket] };
	const session = { data: { checkout_url: url }, response: { ok: true, status: 200 } };
	const success = () =>
		screen.queryByRole('heading', { name: m['guest_attendance.ticket_confirmed_title']() });
	const retry = () => screen.queryByRole('button', { name: m['guest_attendance.retry']() });
	const failed = () =>
		screen.findByRole('heading', { name: m['confirmationResult.paymentFailedTitle']() });

	it('goes to the payment once, and shows no success although tickets are listed', async () => {
		confirmed(unpaid);
		eventpublicguestGuestCheckoutSession.mockResolvedValue(session);
		render(ConfirmationResult, { props: { token: 'tok-pay' } });

		await vi.waitFor(() => expect(replace).toHaveBeenCalledWith(url));
		expect(replace).toHaveBeenCalledTimes(1);
		expect(eventpublicguestGuestCheckoutSession).toHaveBeenCalledTimes(1);
		expect(eventpublicguestGuestCheckoutSession).toHaveBeenCalledWith({
			path: { reservation_id: 'res-1' }
		});
		expect(screen.getByRole('status')).toHaveTextContent(m['confirmationResult.paymentStarting']());
		expect(
			screen.getByRole('heading', { name: m['confirmationResult.paymentStarting']() })
		).toBeInTheDocument();
		expect(success()).not.toBeInTheDocument();
		expect(clearGuestHoldToken).toHaveBeenCalledTimes(1);
	});

	it('goes on to the payment again after a reload of the same link', async () => {
		// The server answers a repeated click with the same reservation, without tickets.
		confirmed({ requires_payment: true, reservation_id: 'res-1', tickets: [] });
		eventpublicguestGuestCheckoutSession.mockResolvedValue(session);
		for (const visit of [1, 2]) {
			const view = render(ConfirmationResult, { props: { token: 'tok-reload' } });
			await vi.waitFor(() => expect(replace).toHaveBeenCalledTimes(visit));
			view.unmount();
		}
		expect(eventpublicdiscoveryConfirmGuestAction).toHaveBeenCalledTimes(2);
		expect(eventpublicguestGuestCheckoutSession).toHaveBeenCalledTimes(2);
		expect(eventpublicguestGuestCheckoutSession).toHaveBeenLastCalledWith({
			path: { reservation_id: 'res-1' }
		});
		expect(replace).toHaveBeenLastCalledWith(url);
	});

	it('goes on to the payment when a click follows a failed start', async () => {
		confirmed({ requires_payment: true, reservation_id: 'res-1', tickets: [] });
		eventpublicguestGuestCheckoutSession
			.mockResolvedValueOnce(errorResult(500, { detail: 'boom' }))
			.mockResolvedValueOnce(session);
		const view = render(ConfirmationResult, { props: { token: 'tok-again' } });
		await failed();
		view.unmount();
		render(ConfirmationResult, { props: { token: 'tok-again' } });
		await vi.waitFor(() => expect(replace).toHaveBeenCalledWith(url));
	});

	// Both texts have words that the text matching for old refusals would replace.
	it.each([
		['guest_cart_expired', 'This login token has expired. Please order again.', false],
		['guest_account_exists', 'An account with this email already exists.', true]
	])('shows the text of %s, without a retry', async (code, detail, login) => {
		eventpublicdiscoveryConfirmGuestAction.mockResolvedValue(errorResult(400, { detail, code }));
		render(ConfirmationResult, { props: { token: 'tok-code' } });

		expect(await screen.findByText(detail)).toBeInTheDocument();
		expect(retry()).not.toBeInTheDocument();
		const link = screen.queryByRole('link', { name: m['guestQuestionnaire.logIn']() });
		if (login) expect(link).toHaveAttribute('href', '/login');
		else expect(link).not.toBeInTheDocument();
		expect(replace).not.toHaveBeenCalled();
	});

	it('goes directly to a checkout URL that the answer already has', async () => {
		confirmed({ requires_payment: true, checkout_url: url, tickets: [] });
		render(ConfirmationResult, { props: { token: 'tok-url' } });

		await vi.waitFor(() => expect(replace).toHaveBeenCalledWith(url));
		expect(eventpublicguestGuestCheckoutSession).not.toHaveBeenCalled();
		expect(success()).not.toBeInTheDocument();
	});

	it('retries only the session call, never the used confirmation link', async () => {
		confirmed(unpaid);
		eventpublicguestGuestCheckoutSession
			.mockResolvedValueOnce(errorResult(500, { detail: 'boom' }))
			.mockResolvedValueOnce(session);
		render(ConfirmationResult, { props: { token: 'tok-retry' } });

		await failed();
		expect(success()).not.toBeInTheDocument();
		await userEvent.click(retry() as HTMLElement);

		await vi.waitFor(() => expect(replace).toHaveBeenCalledWith(url));
		expect(eventpublicdiscoveryConfirmGuestAction).toHaveBeenCalledTimes(1);
		expect(eventpublicguestGuestCheckoutSession).toHaveBeenCalledTimes(2);
		expect(eventpublicguestGuestCheckoutSession).toHaveBeenLastCalledWith({
			path: { reservation_id: 'res-1' }
		});
	});

	describe('the session call answers 404: ended, or paid already', () => {
		// The server lists no tickets for a cart that waits for the payment.
		const answer = {
			data: { requires_payment: true, reservation_id: 'res-1', tickets: [] },
			response: { ok: true, status: 200 }
		};
		const ENDED = 'This link can no longer be used. Please order again.';
		const heading = (name: string) => screen.findByRole('heading', { name });
		const unknown = () => heading(m['confirmationResult.paymentUnknownTitle']());

		/** The first click, a 404 of the session call, then `second` from the link. */
		function renderWith(second: MockResult | typeof answer | Error) {
			eventpublicdiscoveryConfirmGuestAction.mockResolvedValueOnce(answer);
			if (second instanceof Error) {
				eventpublicdiscoveryConfirmGuestAction.mockRejectedValue(second);
			} else {
				eventpublicdiscoveryConfirmGuestAction.mockResolvedValue(second);
			}
			eventpublicguestGuestCheckoutSession.mockResolvedValue(errorResult(404, { detail: 'gone' }));
			render(ConfirmationResult, { props: { token: 'tok-gone' } });
		}

		/** One question to the link, and no second try of the payment. */
		function expectNoLoop(): void {
			expect(eventpublicdiscoveryConfirmGuestAction).toHaveBeenCalledTimes(2);
			expect(eventpublicguestGuestCheckoutSession).toHaveBeenCalledTimes(1);
			expect(replace).not.toHaveBeenCalled();
		}

		it('says "already confirmed" to a guest who paid', async () => {
			renderWith(errorResult(401, { detail: 'Token is blacklisted.' }));
			await heading(m['confirmationResult.alreadyConfirmedTitle']());
			expect(retry()).not.toBeInTheDocument();
			expect(screen.queryByText(/order again|start again/i)).not.toBeInTheDocument();
			expectNoLoop();
		});

		it('shows the text of the server when the reservation ended', async () => {
			renderWith(errorResult(400, { detail: ENDED, code: 'guest_cart_expired' }));
			expect(await screen.findByText(ENDED)).toBeInTheDocument();
			expect(retry()).not.toBeInTheDocument();
			expect(
				screen.queryByRole('link', { name: m['guest_attendance.view_event']() })
			).not.toBeInTheDocument();
			expectNoLoop();
		});

		it('stops at the same reservation: a payment is on its way', async () => {
			renderWith(answer);
			await unknown();
			const body = m['confirmationResult.paymentUnknownBody']();
			expect(screen.getByRole('status')).toHaveTextContent(body);
			expect(screen.queryByRole('alert')).not.toBeInTheDocument();
			expect(retry()).not.toBeInTheDocument();
			await new Promise((resolve) => setTimeout(resolve, 20));
			expectNoLoop();
		});

		it.each<[string, MockResult | Error]>([
			['a network failure', new Error('network')],
			['a server error', errorResult(503, { detail: 'Your reservation expired.' })],
			['too many requests', errorResult(429, { detail: 'Slow down.' })],
			['a refusal that says "start again"', refusedPerson()]
		])('keeps the retry after %s, and never says "ended"', async (_label, second) => {
			renderWith(second);
			await unknown();
			expect(screen.getByText(m['confirmationResult.paymentCheckFailed']())).toBeInTheDocument();
			expect(screen.queryByText(/expired|ended|start again/i)).not.toBeInTheDocument();
			expectNoLoop();

			// The retry finds out that the payment arrived.
			eventpublicdiscoveryConfirmGuestAction.mockResolvedValue(
				errorResult(401, { detail: 'Token is blacklisted.' })
			);
			await userEvent.click(retry() as HTMLElement);
			await heading(m['confirmationResult.alreadyConfirmedTitle']());
		});

		it('stays "not clear" when the retry cannot start the payment', async () => {
			renderWith(new Error('network'));
			await unknown();
			eventpublicguestGuestCheckoutSession.mockResolvedValue(errorResult(503, { detail: 'down' }));

			await userEvent.click(retry() as HTMLElement);

			await vi.waitFor(() => expect(eventpublicguestGuestCheckoutSession).toHaveBeenCalledTimes(2));
			await unknown();
			expect(screen.getByText(m['confirmationResult.paymentCheckFailed']())).toBeInTheDocument();
			expect(retry()).toBeInTheDocument();
			expect(eventpublicdiscoveryConfirmGuestAction).toHaveBeenCalledTimes(2);
		});
	});

	it('calls a payment without a reservation an invalid response', async () => {
		confirmed({ requires_payment: true, tickets: [ticket] });
		render(ConfirmationResult, { props: { token: 'tok-noid' } });

		expect(
			(await screen.findAllByText(/couldn't process the confirmation/i)).length
		).toBeGreaterThan(0);
		expect(success()).not.toBeInTheDocument();
		expect(eventpublicguestGuestCheckoutSession).not.toHaveBeenCalled();
		expect(replace).not.toHaveBeenCalled();
	});

	it.each([
		['complete_questionnaire', '/events/ev1'],
		['become_member', null]
	])('links to the event only for the next step %s', async (nextStep, href) => {
		eventpublicdiscoveryConfirmGuestAction.mockResolvedValue(
			errorResult(400, {
				allowed: false,
				event_id: 'ev1',
				next_step: nextStep,
				reason: 'Not yet.'
			})
		);
		render(ConfirmationResult, { props: { token: 'tok-q' } });

		expect(await screen.findByText('Not yet.')).toBeInTheDocument();
		const link = screen.queryByRole('link', {
			name: m['guest_attendance.view_event']()
		});
		if (href) expect(link).toHaveAttribute('href', href);
		else expect(link).not.toBeInTheDocument();
	});
});
