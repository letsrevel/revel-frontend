import { render, screen, waitFor, within } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { QueryClient } from '@tanstack/svelte-query';
import QueryClientTestWrapper from '$lib/test-utils/QueryClientTestWrapper.svelte';
import SeriesPassCard from './SeriesPassCard.svelte';
import * as m from '$lib/paraglide/messages.js';
import type { CheckboxSchema, SeriesPassSchema } from '$lib/api/generated/types.gen';

const quoteCall = vi.hoisted(() => vi.fn());
const checkout = vi.hoisted(() => vi.fn());
const session = vi.hoisted(() => vi.fn());
const toastError = vi.hoisted(() => vi.fn());
vi.mock('$app/navigation', () => ({ goto: vi.fn() }));
vi.mock('svelte-sonner', () => ({ toast: { success: vi.fn(), error: toastError } }));
vi.mock('$lib/api/generated/sdk.gen', () => ({
	seriespassGetSeriesPassQuote: quoteCall,
	seriespassCheckoutSeriesPass: checkout,
	seriespassSeriesPassCheckoutSession: session,
	eventpublicticketsCheckoutSession: vi.fn(),
	eventpublicguestGuestCheckoutSession: vi.fn()
}));

const RULES = { id: 'rules', text: 'I accept the house rules', required: true };
const PHOTOS = { id: 'photos', text: 'You may take photos of me', required: false };
const NEW_RULES = { id: 'rules-2', text: 'I accept the new house rules', required: true };

const CHANGED = 'The organizer changed the checkboxes. Please read them and tick them again.';
const UPDATED = 'The checkboxes were updated. Please check them before you continue.';

const pass = {
	id: 'pass-1',
	name: 'Season Pass',
	description: null,
	price: '30.00',
	pro_rata_discount: '0.00',
	currency: 'EUR',
	payment_method: 'online',
	purchasable_by: 'public'
} as SeriesPassSchema;

function answerQuote(checkboxes: CheckboxSchema[] | undefined, more: object = {}) {
	quoteCall.mockResolvedValue({
		data: {
			price: '30.00',
			passed_events: 0,
			remaining_events: 2,
			currency: 'EUR',
			purchasable: true,
			reason: null,
			compliance: { online_payment: 'allowed' },
			questionnaires_missing: [],
			questionnaire_events: [],
			checkboxes,
			...more
		}
	});
}

const refused = (status: number, code: string, ids: string[], detail = 'Server text') => ({
	data: undefined,
	error: { detail, code, checkbox_ids: ids },
	response: { ok: false, status }
});
const reserved = { data: { requires_payment: true, reservation_id: 'res-1' } };
const sessionFails = (status: number) => ({
	error: { detail: 'No session' },
	response: { ok: false, status }
});

let client: QueryClient;

/** Open the dialog from the card, so that the quote comes through the real query. */
async function openDialog() {
	client = new QueryClient({
		// The stale time of the app: a reload must not take the cached quote.
		defaultOptions: { mutations: { retry: false }, queries: { retry: false, staleTime: 60_000 } }
	});
	render(QueryClientTestWrapper, {
		props: {
			client,
			component: SeriesPassCard,
			componentProps: { pass, seriesId: 'series-1', isAuthenticated: true }
		}
	});
	const buy = await screen.findByRole('button', { name: 'Get season pass' });
	await waitFor(() => expect(buy).toBeEnabled());
	await userEvent.click(buy);
	return screen.findByRole('dialog');
}

const box = (name: string) => screen.getByRole('checkbox', { name });
const pay = () => screen.getByRole('button', { name: 'Continue to payment' });
const sentBoxes = (call: number) => checkout.mock.calls[call][0].body.checkboxes;

describe('SeriesPassPurchaseDialog — checkboxes', () => {
	beforeEach(() => {
		// The success path hands the browser over to Stripe.
		vi.stubGlobal('location', {
			href: 'http://localhost/',
			search: '',
			pathname: '/',
			origin: 'http://localhost'
		});
	});
	afterEach(() => {
		vi.unstubAllGlobals();
		vi.resetAllMocks();
	});

	it('shows the boxes of the quote unticked, in one list', async () => {
		answerQuote([RULES, PHOTOS]);
		const dialog = await openDialog();
		const list = within(dialog).getByRole('group', { name: 'For this pass' });
		const boxes = within(list).getAllByRole('checkbox');
		expect(boxes).toHaveLength(2);
		for (const one of boxes) expect(one).not.toBeChecked();
	});

	it.each([[[]], [undefined]])('sends no checkboxes key when the quote has %j', async (boxes) => {
		answerQuote(boxes);
		checkout.mockResolvedValue(reserved);
		session.mockResolvedValue({ data: { checkout_url: 'https://stripe.test/1' } });
		const dialog = await openDialog();
		expect(within(dialog).queryByRole('group')).not.toBeInTheDocument();
		await userEvent.click(pay());
		await waitFor(() => expect(checkout).toHaveBeenCalledTimes(1));
		expect(checkout.mock.calls[0][0].body).not.toHaveProperty('checkboxes');
	});

	it('marks a missing required box and sends nothing', async () => {
		answerQuote([RULES, PHOTOS]);
		await openDialog();
		await userEvent.click(pay());
		await waitFor(() => expect(box(RULES.text)).toHaveFocus());
		expect(box(RULES.text)).toBeInvalid();
		expect(box(PHOTOS.text)).toBeValid();
		expect(checkout).not.toHaveBeenCalled();
	});

	it('sends one entry for each box, also for an optional one without a tick', async () => {
		answerQuote([RULES, PHOTOS]);
		checkout.mockResolvedValue(reserved);
		session.mockResolvedValue({ data: { checkout_url: 'https://stripe.test/1' } });
		await openDialog();
		await userEvent.click(box(RULES.text));
		await userEvent.click(pay());
		await waitFor(() => expect(window.location.href).toBe('https://stripe.test/1'));
		expect(sentBoxes(0)).toEqual([
			{ id: 'rules', accepted: true },
			{ id: 'photos', accepted: false }
		]);
	});

	it('loads the quote again after checkbox_changed and unticks every box', async () => {
		answerQuote([RULES, PHOTOS]);
		checkout.mockResolvedValue(refused(409, 'checkbox_changed', ['rules']));
		await openDialog();
		await userEvent.click(box(RULES.text));
		await userEvent.click(box(PHOTOS.text));
		answerQuote([NEW_RULES, PHOTOS]);
		await userEvent.click(pay());

		const notice = await screen.findByText(CHANGED);
		await waitFor(() => expect(notice).toHaveFocus());
		expect(screen.queryByRole('checkbox', { name: RULES.text })).not.toBeInTheDocument();
		expect(box(NEW_RULES.text)).not.toBeChecked();
		expect(box(PHOTOS.text)).not.toBeChecked();
		expect(toastError).not.toHaveBeenCalled();

		await userEvent.click(box(NEW_RULES.text));
		await userEvent.click(pay());
		await waitFor(() => expect(checkout).toHaveBeenCalledTimes(2));
		expect(sentBoxes(1)).toEqual([
			{ id: 'rules-2', accepted: true },
			{ id: 'photos', accepted: false }
		]);
	});

	it('keeps the ticks when checkbox_required names a box that is not on the page', async () => {
		answerQuote([PHOTOS]);
		checkout.mockResolvedValue(refused(400, 'checkbox_required', ['rules']));
		await openDialog();
		await userEvent.click(box(PHOTOS.text));
		answerQuote([RULES, PHOTOS]);
		await userEvent.click(pay());
		await screen.findByText(UPDATED);
		expect(box(PHOTOS.text)).toBeChecked();
		expect(box(RULES.text)).not.toBeChecked();
		await waitFor(() => expect(box(RULES.text)).toHaveFocus());
		expect(box(RULES.text)).toBeInvalid();
	});

	it('says why when the pass cannot be bought any more after the reload', async () => {
		answerQuote([RULES]);
		checkout.mockResolvedValue(refused(409, 'checkbox_changed', ['rules']));
		await openDialog();
		await userEvent.click(box(RULES.text));
		answerQuote([], { purchasable: false, reason: 'This pass is sold out.' });
		await userEvent.click(pay());
		const dialog = screen.getByRole('dialog');
		expect(await within(dialog).findByText('This pass is sold out.')).toBeInTheDocument();
		expect(within(dialog).queryByText(CHANGED)).not.toBeInTheDocument();
	});

	it('keeps the ticks and says so when the quote does not load again', async () => {
		answerQuote([RULES]);
		checkout.mockResolvedValue(refused(409, 'checkbox_changed', ['rules']));
		await openDialog();
		await userEvent.click(box(RULES.text));
		quoteCall.mockResolvedValue({ error: { detail: 'down' } });
		await userEvent.click(pay());
		expect(
			await screen.findByText('We could not load the checkboxes again. Please try again.')
		).toBeInTheDocument();
		expect(box(RULES.text)).toBeChecked();
	});

	it('shows another 409 of this route as before, without a reload', async () => {
		answerQuote([RULES]);
		checkout.mockResolvedValue({
			error: { detail: 'You already have this pass.' },
			response: { ok: false, status: 409 }
		});
		await openDialog();
		await userEvent.click(box(RULES.text));
		const loads = quoteCall.mock.calls.length;
		await userEvent.click(pay());
		await waitFor(() => expect(toastError).toHaveBeenCalledWith('You already have this pass.'));
		expect(quoteCall).toHaveBeenCalledTimes(loads);
		expect(box(RULES.text)).toBeChecked();
	});

	it('locks the sent answers, also the unticked one, while the reservation is held', async () => {
		answerQuote([RULES, PHOTOS]);
		checkout.mockResolvedValue(reserved);
		session.mockResolvedValueOnce(sessionFails(500));
		await openDialog();
		await userEvent.click(box(RULES.text));
		await userEvent.click(pay());

		await waitFor(() => expect(box(RULES.text)).toHaveAttribute('aria-disabled', 'true'));
		expect(box(PHOTOS.text)).toHaveAttribute('aria-disabled', 'true');
		await waitFor(() => expect(pay()).toBeEnabled());
		await userEvent.click(box(PHOTOS.text));
		expect(box(PHOTOS.text)).not.toBeChecked();
		expect(screen.getByText(/You can change them when the reservation ends\./)).toBeInTheDocument();

		session.mockResolvedValueOnce({ data: { checkout_url: 'https://stripe.test/2' } });
		await userEvent.click(pay());
		await waitFor(() => expect(window.location.href).toBe('https://stripe.test/2'));
		expect(checkout).toHaveBeenCalledTimes(1);
	});

	it('keeps the sent answers on the page when the quote changes during the reservation', async () => {
		answerQuote([RULES, PHOTOS]);
		checkout.mockResolvedValue(reserved);
		session.mockResolvedValueOnce(sessionFails(500));
		const dialog = await openDialog();
		await userEvent.click(box(RULES.text));
		await userEvent.click(pay());
		await waitFor(() => expect(box(RULES.text)).toHaveAttribute('aria-disabled', 'true'));
		await waitFor(() => expect(pay()).toBeEnabled());

		answerQuote([NEW_RULES], { remaining_events: 1 });
		await client.invalidateQueries();
		await within(dialog).findByText(/\b1\b/);
		expect(box(RULES.text)).toBeChecked();
		expect(screen.queryByRole('checkbox', { name: NEW_RULES.text })).not.toBeInTheDocument();

		session.mockResolvedValueOnce({ data: { checkout_url: 'https://stripe.test/3' } });
		await userEvent.click(pay());
		await waitFor(() => expect(window.location.href).toBe('https://stripe.test/3'));
		expect(checkout).toHaveBeenCalledTimes(1);
	});

	it('asks for new ticks when the reservation is gone', async () => {
		answerQuote([RULES, PHOTOS]);
		checkout.mockResolvedValue(reserved);
		session.mockResolvedValueOnce(sessionFails(500));
		await openDialog();
		await userEvent.click(box(RULES.text));
		await userEvent.click(pay());
		await waitFor(() => expect(box(RULES.text)).toHaveAttribute('aria-disabled', 'true'));
		await waitFor(() => expect(pay()).toBeEnabled());

		session.mockResolvedValueOnce(sessionFails(404));
		await userEvent.click(pay());
		await screen.findByText(UPDATED);
		expect(box(RULES.text)).not.toHaveAttribute('aria-disabled');
		expect(box(RULES.text)).not.toBeChecked();
		expect(toastError).toHaveBeenLastCalledWith(m['eventPage.paymentStartFailedExpired']());
		// The old answers are not sent again without the buyer.
		expect(checkout).toHaveBeenCalledTimes(1);
	});

	it('frees the boxes when the first payment session says that the reservation is gone', async () => {
		answerQuote([RULES]);
		checkout.mockResolvedValue(reserved);
		session.mockResolvedValueOnce(sessionFails(404));
		await openDialog();
		await userEvent.click(box(RULES.text));
		await userEvent.click(pay());
		await screen.findByText(UPDATED);
		expect(box(RULES.text)).not.toHaveAttribute('aria-disabled');
		expect(box(RULES.text)).not.toBeChecked();
		expect(toastError).toHaveBeenLastCalledWith(m['eventPage.paymentStartFailedExpired']());
	});

	it('shows no new box while a reservation without boxes is held', async () => {
		answerQuote([]);
		checkout.mockResolvedValue(reserved);
		session.mockResolvedValueOnce(sessionFails(500));
		const dialog = await openDialog();
		await userEvent.click(pay());
		await waitFor(() => expect(toastError).toHaveBeenCalled());
		await waitFor(() => expect(pay()).toBeEnabled());

		answerQuote([RULES], { remaining_events: 1 });
		await client.invalidateQueries();
		await within(dialog).findByText(/\b1\b/);
		expect(within(dialog).queryByRole('checkbox')).not.toBeInTheDocument();

		// The reservation is gone: the buyer sees the new box before a new one is made.
		session.mockResolvedValueOnce(sessionFails(404));
		await userEvent.click(pay());
		await screen.findByText(UPDATED);
		expect(box(RULES.text)).not.toBeChecked();
		expect(checkout).toHaveBeenCalledTimes(1);
	});

	it('shows no notice about checkboxes when the new quote has none', async () => {
		answerQuote([RULES]);
		checkout.mockResolvedValue(reserved);
		session.mockResolvedValueOnce(sessionFails(500));
		const dialog = await openDialog();
		await userEvent.click(box(RULES.text));
		await userEvent.click(pay());
		await waitFor(() => expect(box(RULES.text)).toHaveAttribute('aria-disabled', 'true'));
		await waitFor(() => expect(pay()).toBeEnabled());

		answerQuote([], { remaining_events: 1 });
		await client.invalidateQueries();
		await within(dialog).findByText(/\b1\b/);
		session.mockResolvedValueOnce(sessionFails(404));
		await userEvent.click(pay());
		await waitFor(() => expect(within(dialog).queryByRole('checkbox')).not.toBeInTheDocument());
		expect(screen.queryByText(UPDATED)).not.toBeInTheDocument();
	});

	it('reserves again at once when a reservation without boxes is gone', async () => {
		answerQuote([]);
		checkout.mockResolvedValue(reserved);
		session.mockResolvedValueOnce(sessionFails(500)).mockResolvedValueOnce(sessionFails(404));
		await openDialog();
		await userEvent.click(pay());
		await waitFor(() => expect(toastError).toHaveBeenCalled());
		await waitFor(() => expect(pay()).toBeEnabled());
		session.mockResolvedValueOnce({ data: { checkout_url: 'https://stripe.test/4' } });
		await userEvent.click(pay());
		await waitFor(() => expect(window.location.href).toBe('https://stripe.test/4'));
		expect(checkout).toHaveBeenCalledTimes(2);
	});

	it('moves the focus to the notice when the missing box is not in the new quote', async () => {
		answerQuote([PHOTOS]);
		checkout.mockResolvedValue(refused(400, 'checkbox_required', ['rules']));
		await openDialog();
		await userEvent.click(pay());
		const notice = await screen.findByText(UPDATED);
		await waitFor(() => expect(notice).toHaveFocus());
	});

	it('keeps the buy button of the card usable after a failed reload of the quote', async () => {
		answerQuote([RULES]);
		checkout.mockResolvedValue(refused(409, 'checkbox_changed', ['rules']));
		await openDialog();
		await userEvent.click(box(RULES.text));
		quoteCall.mockResolvedValue({ error: { detail: 'down' } });
		await userEvent.click(pay());
		await screen.findByText('We could not load the checkboxes again. Please try again.');
		await waitFor(() => expect(pay()).toBeEnabled());
		await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
		await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
		expect(screen.getByRole('button', { name: 'Get season pass' })).toBeEnabled();
	});
});
