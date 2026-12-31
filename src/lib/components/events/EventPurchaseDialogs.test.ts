import { fireEvent, render, screen } from '@testing-library/svelte';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { QueryClient } from '@tanstack/svelte-query';
import QueryClientTestWrapper from '$lib/test-utils/QueryClientTestWrapper.svelte';
import EventPurchaseDialogs from './EventPurchaseDialogs.svelte';
import * as m from '$lib/paraglide/messages.js';

vi.mock('$app/navigation', () => ({ invalidateAll: vi.fn(), goto: vi.fn() }));
vi.mock('$lib/api/generated/sdk.gen', () => ({
	eventpublicguestGuestRsvp: vi.fn(async () => ({
		error: { next_step: 'complete_questionnaire' },
		response: { status: 400 }
	}))
}));
vi.mock('$lib/stores/auth.svelte', () => ({
	authStore: { isAuthenticated: false, accessToken: null }
}));

const PAST = new Date(Date.now() - 86_400_000).toISOString();
const FUTURE = new Date(Date.now() + 86_400_000).toISOString();

function renderDialogs(event: Record<string, unknown>, extra: Record<string, unknown> = {}): void {
	render(QueryClientTestWrapper, {
		props: {
			client: new QueryClient(),
			component: EventPurchaseDialogs,
			componentProps: {
				event: {
					id: 'event-1',
					requires_ticket: false,
					can_attend_without_login: true,
					...event
				},
				ticketTiers: [],
				tierRemainingTickets: undefined,
				isAuthenticated: false,
				hasSeatingMap: false,
				userTickets: [],
				isResumingPayment: false,
				isCancellingReservation: false,
				refreshUserStatus: vi.fn(),
				onSelectTier: vi.fn(),
				onGuestRsvpClose: vi.fn(),
				onGuestAttendanceSuccess: vi.fn(),
				eventToken: null,
				showMyTicketModal: false,
				showGuestRsvpDialog: true,
				showVenueOverview: false,
				...extra
			}
		}
	});
}

// #1597: the guest dialog takes no "yes" for a cancelled or finished event.
describe('EventPurchaseDialogs — guest RSVP "yes"', () => {
	beforeEach(async () => {
		await new Promise((resolve) => setTimeout(resolve, 30));
		document.body.style.pointerEvents = '';
	});

	it.each([
		['cancelled', { status: 'cancelled', end: FUTURE }, false],
		['finished', { status: 'open', end: PAST }, false],
		['open', { status: 'open', end: FUTURE }, true]
	])('passes it on for a %s event', (_case, event, hasYes) => {
		renderDialogs(event);

		expect(document.getElementById('rsvp-no')).not.toBeNull();
		expect(document.getElementById('rsvp-yes') !== null).toBe(hasYes);
	});
});

describe('EventPurchaseDialogs — guest RSVP checkboxes (#1610)', () => {
	beforeEach(async () => {
		await new Promise((resolve) => setTimeout(resolve, 30));
		document.body.style.pointerEvents = '';
	});

	it('gives the boxes of the event to the guest dialog', () => {
		renderDialogs({
			status: 'open',
			end: FUTURE,
			checkboxes: [{ id: 'rules', text: 'I accept the house rules', required: true }]
		});

		expect(document.querySelector<HTMLInputElement>('input[type="checkbox"]')?.value).toBe('rules');
	});
});

describe('EventPurchaseDialogs — questionnaire link', () => {
	beforeEach(async () => {
		await new Promise((resolve) => setTimeout(resolve, 30));
		document.body.style.pointerEvents = '';
	});

	it('gives the link to the guest dialog', async () => {
		renderDialogs({ status: 'open', end: FUTURE }, { questionnaireHref: '/q1' });
		for (const [label, value] of [
			[/email address/i, 'guest@example.com'],
			[/first name/i, 'Guest'],
			[/last name/i, 'Example']
		] as const) {
			await fireEvent.input(screen.getByLabelText(label), { target: { value } });
		}
		await fireEvent.click(screen.getByRole('button', { name: /submit rsvp/i }));

		expect(
			await screen.findByRole('link', { name: m['guestQuestionnaire.cardCta']() })
		).toHaveAttribute('href', '/q1');
	});
});
