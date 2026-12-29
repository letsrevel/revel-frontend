import { render, screen, waitFor } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { QueryClient } from '@tanstack/svelte-query';
import QueryClientTestWrapper from '$lib/test-utils/QueryClientTestWrapper.svelte';
import TierForm from './TierForm.svelte';
import type { MembershipTierSchema, TicketTierDetailSchema } from '$lib/api/generated/types.gen';
import {
	eventadmindaymembersGetNotice,
	eventadminticketsCreateTicketTier,
	eventadminticketsUpdateTicketTier
} from '$lib/api/generated/sdk.gen';
import { formatDate } from '$lib/utils/date';
import { takeTierDraft, type TierDraft } from './tier-draft';

vi.mock('$lib/api/generated/sdk.gen', async (importOriginal) => ({
	...(await importOriginal<typeof import('$lib/api/generated/sdk.gen')>()),
	eventadmindaymembersGetNotice: vi.fn(),
	eventadminticketsCreateTicketTier: vi.fn(),
	eventadminticketsUpdateTicketTier: vi.fn(),
	eventadminticketsDeleteTicketTier: vi.fn()
}));

const dayPass = { id: 'mt-day', name: 'Door pass', kind: 'temporary' } as MembershipTierSchema;
const CONFIRMED_AT = '2026-12-01T12:00:00Z';

function tierFixture(overrides: Partial<TicketTierDetailSchema> = {}): TicketTierDetailSchema {
	return {
		id: 'tier-1',
		event_id: 'evt-1',
		name: 'Open sale',
		payment_method: 'free',
		price_type: 'fixed',
		price: '0.00',
		currency: 'EUR',
		sales_paused: false,
		seat_assignment_mode: 'none',
		visibility: 'public',
		purchasable_by: 'public',
		max_tickets_per_user: 1,
		grants_membership_tier_id: 'mt-day',
		excluded_membership_tiers: [],
		restricted_to_membership_tiers: [],
		...overrides
	} as TicketTierDetailSchema;
}

function renderForm(tier: TicketTierDetailSchema | null, extra: Record<string, unknown> = {}) {
	render(QueryClientTestWrapper, {
		props: {
			client: new QueryClient({
				defaultOptions: { queries: { retry: false }, mutations: { retry: false } }
			}),
			component: TierForm,
			componentProps: {
				tier,
				eventId: 'evt-1',
				organizationSlug: 'acme',
				organizationName: 'Acme Club',
				organizationStripeConnected: true,
				temporaryTiers: [dayPass],
				onClose: vi.fn(),
				...extra
			}
		}
	});
}

const ok = (data: unknown) =>
	({ data, error: undefined, response: { ok: true, status: 200 } }) as never;
const refused = (error: unknown) =>
	({ data: undefined, error, response: { ok: false, status: 400 } }) as never;
const notice = (version: string, text: string) => ok({ version, text });

const maxInput = () => document.getElementById('tier-max-tickets-per-user') as HTMLInputElement;
const confirmBox = () => screen.findByRole('checkbox', { name: 'I confirm this for Acme Club.' });
const save = () => userEvent.click(screen.getByRole('button', { name: 'Save Changes' }));
const updates = () => vi.mocked(eventadminticketsUpdateTicketTier).mock.calls;
const lastBody = () => updates()[updates().length - 1][0].body as Record<string, unknown>;

async function setLimit(value: string): Promise<void> {
	await userEvent.clear(maxInput());
	if (value) await userEvent.type(maxInput(), value);
}

beforeEach(() => {
	sessionStorage.clear();
	vi.mocked(eventadmindaymembersGetNotice).mockReset();
	vi.mocked(eventadminticketsUpdateTicketTier).mockReset();
	vi.mocked(eventadminticketsCreateTicketTier).mockReset();
	vi.mocked(eventadmindaymembersGetNotice).mockResolvedValue(notice('v1', 'Notice **one**'));
	vi.mocked(eventadminticketsUpdateTicketTier).mockResolvedValue(ok(tierFixture()));
});

describe('TierForm day memberships for other people (#1611): limit', () => {
	it('asks for no notice and sends no version with a limit of 1', async () => {
		renderForm(tierFixture());
		expect(screen.queryByTestId('day-member-notice')).not.toBeInTheDocument();

		await save();

		await waitFor(() => expect(updates()).toHaveLength(1));
		expect(lastBody().max_tickets_per_user).toBe(1);
		expect(lastBody()).not.toHaveProperty('day_member_notice_version');
		expect(eventadmindaymembersGetNotice).not.toHaveBeenCalled();
	});

	it('asks for no notice on a tier without a grant', async () => {
		renderForm(tierFixture({ grants_membership_tier_id: null, max_tickets_per_user: 4 }));
		await save();

		await waitFor(() => expect(updates()).toHaveLength(1));
		expect(eventadmindaymembersGetNotice).not.toHaveBeenCalled();
		expect(lastBody()).not.toHaveProperty('day_member_notice_version');
	});

	it('refuses an empty limit with a grant, at the field, with focus', async () => {
		renderForm(tierFixture());
		await setLimit('');
		await save();

		expect(screen.getByRole('alert')).toHaveTextContent(
			'Enter how many tickets one buyer can have. The lowest number is 1.'
		);
		await waitFor(() => expect(maxInput()).toHaveFocus());
		expect(maxInput()).toHaveAttribute('aria-invalid', 'true');
		expect(updates()).toHaveLength(0);
	});

	it('shows the server refusal of the limit at the field, once, with no client maximum', async () => {
		vi.mocked(eventadminticketsUpdateTicketTier).mockResolvedValue(
			refused({ errors: { max_tickets_per_user: ['At most 10 tickets.'] } })
		);
		renderForm(tierFixture({ max_tickets_per_user: 50, day_member_notice: confirmation() }));
		await save();

		const message = await screen.findByText('At most 10 tickets.');
		expect(maxInput().getAttribute('aria-describedby')).toContain(message.id);
		expect(screen.getAllByText(/At most 10 tickets/)).toHaveLength(1);
		expect(lastBody().max_tickets_per_user).toBe(50);
	});
});

function confirmation() {
	return { version: 'v0', confirmed_at: CONFIRMED_AT };
}

describe('TierForm day memberships for other people (#1611): notice', () => {
	it('loads the notice for a limit above 1 and leaves the box unticked', async () => {
		renderForm(tierFixture());
		await setLimit('3');

		const box = await confirmBox();
		expect(box).not.toBeChecked();
		expect(screen.getByText('one').tagName).toBe('STRONG');
	});

	it('blocks an unticked save with an error and focus on the box', async () => {
		renderForm(tierFixture({ max_tickets_per_user: 3 }));
		const box = await confirmBox();
		await save();

		expect(screen.getByRole('alert')).toHaveTextContent(
			'Read the notice and confirm it before you save.'
		);
		await waitFor(() => expect(box).toHaveFocus());
		expect(updates()).toHaveLength(0);
	});

	it('sends the version that was ticked, and only then', async () => {
		renderForm(tierFixture({ max_tickets_per_user: 3 }));
		await userEvent.click(await confirmBox());
		await save();

		await waitFor(() => expect(updates()).toHaveLength(1));
		expect(lastBody().day_member_notice_version).toBe('v1');
		expect(lastBody().max_tickets_per_user).toBe(3);
	});

	it('sends no version after the limit goes back to 1', async () => {
		renderForm(tierFixture({ max_tickets_per_user: 3 }));
		await userEvent.click(await confirmBox());
		await setLimit('1');
		await save();

		await waitFor(() => expect(updates()).toHaveLength(1));
		expect(lastBody()).not.toHaveProperty('day_member_notice_version');
	});

	it('sends the version on create too', async () => {
		vi.mocked(eventadminticketsCreateTicketTier).mockResolvedValue(ok(tierFixture()));
		renderForm(null);
		await userEvent.type(screen.getByLabelText(/tier name/i), 'Open sale');
		await userEvent.selectOptions(screen.getByLabelText(/grants membership/i), 'mt-day');
		await setLimit('2');
		await userEvent.click(await confirmBox());
		await userEvent.click(screen.getByRole('button', { name: 'Create Tier' }));

		await waitFor(() => expect(eventadminticketsCreateTicketTier).toHaveBeenCalled());
		const body = vi.mocked(eventadminticketsCreateTicketTier).mock.calls[0][0].body;
		expect(body).toMatchObject({ day_member_notice_version: 'v1', max_tickets_per_user: 2 });
	});

	it('shows a stored confirmation instead of the notice, and sends no version', async () => {
		renderForm(tierFixture({ max_tickets_per_user: 3, day_member_notice: confirmation() }));
		expect(screen.getByTestId('day-member-notice-confirmed')).toHaveTextContent(
			`The notice for this ticket was confirmed on ${formatDate(CONFIRMED_AT)}.`
		);
		expect(screen.queryByRole('checkbox', { name: /I confirm this/ })).not.toBeInTheDocument();

		await save();

		await waitFor(() => expect(updates()).toHaveLength(1));
		expect(lastBody()).not.toHaveProperty('day_member_notice_version');
		expect(eventadmindaymembersGetNotice).not.toHaveBeenCalled();
	});

	it('asks again when the limit goes up from 1, also with an old confirmation', async () => {
		renderForm(tierFixture({ max_tickets_per_user: 1, day_member_notice: confirmation() }));
		await setLimit('3');
		await userEvent.click(await confirmBox());
		expect(screen.queryByTestId('day-member-notice-confirmed')).not.toBeInTheDocument();
		await save();

		await waitFor(() => expect(updates()).toHaveLength(1));
		expect(lastBody().day_member_notice_version).toBe('v1');
	});

	it('offers a retry when the notice does not load, and blocks the save', async () => {
		vi.mocked(eventadmindaymembersGetNotice).mockResolvedValueOnce(refused({ detail: 'x' }));
		renderForm(tierFixture({ max_tickets_per_user: 3 }));
		expect(await screen.findByText('The notice did not load.')).toBeInTheDocument();

		await save();
		expect(updates()).toHaveLength(0);
		await waitFor(() => expect(screen.getByTestId('day-member-notice')).toHaveFocus());

		await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
		expect(await confirmBox()).not.toBeChecked();
	});

	it('reloads, unticks and asks again when the notice changed before the save', async () => {
		vi.mocked(eventadmindaymembersGetNotice)
			.mockResolvedValueOnce(notice('v1', 'Old text'))
			.mockResolvedValue(notice('v2', 'New text'));
		vi.mocked(eventadminticketsUpdateTicketTier).mockResolvedValueOnce(
			refused({ detail: 'Confirm the notice.', code: 'day_member_notice_required' })
		);
		renderForm(tierFixture({ max_tickets_per_user: 3 }));
		await userEvent.click(await confirmBox());
		await save();

		expect(await screen.findByText('New text')).toBeInTheDocument();
		expect(
			screen.getByText('The notice changed. Please read it and confirm it again.')
		).toBeInTheDocument();
		const box = await confirmBox();
		expect(box).not.toBeChecked();
		await waitFor(() => expect(box).toHaveFocus());
		expect(screen.queryByText('Confirm the notice.')).not.toBeInTheDocument();

		await userEvent.click(box);
		await save();
		await waitFor(() => expect(updates()).toHaveLength(2));
		expect(lastBody().day_member_notice_version).toBe('v2');
	});

	it('asks again when the server does not accept a stored confirmation', async () => {
		vi.mocked(eventadminticketsUpdateTicketTier).mockResolvedValueOnce(
			refused({ detail: 'Confirm the notice.', code: 'day_member_notice_required' })
		);
		renderForm(tierFixture({ max_tickets_per_user: 3, day_member_notice: confirmation() }));
		await save();

		const box = await confirmBox();
		expect(box).not.toBeChecked();
		expect(
			screen.getByText('The notice changed. Please read it and confirm it again.')
		).toBeInTheDocument();
		expect(eventadmindaymembersGetNotice).toHaveBeenCalledTimes(1);
	});

	it('links to the settings in a new tab when the contact email is missing', async () => {
		vi.mocked(eventadminticketsUpdateTicketTier).mockResolvedValue(
			refused({ detail: 'No contact email.', code: 'day_member_contact_required' })
		);
		renderForm(tierFixture({ max_tickets_per_user: 3 }));
		await userEvent.click(await confirmBox());
		await save();

		const link = await screen.findByRole('link', { name: 'Open the organization settings' });
		expect(link).toHaveAttribute('href', '/org/acme/admin/settings');
		expect(link).toHaveAttribute('target', '_blank');
		expect(screen.getByText(/needs a verified contact email/)).toBeInTheDocument();
		expect(screen.queryByText('No contact email.')).not.toBeInTheDocument();
		// The typed values stay.
		expect(maxInput().value).toBe('3');
		expect(await confirmBox()).toBeChecked();
	});

	it('asks a restored draft to confirm again', async () => {
		const draft: TierDraft = {
			tierId: null,
			name: 'Restored',
			description: '',
			paymentMethod: 'free',
			priceType: 'fixed',
			price: '0',
			pwycMin: '1',
			pwycMax: '',
			currency: 'EUR',
			vatRateOverride: '',
			manualPaymentInstructions: '',
			totalQuantity: '',
			salesStartAt: '',
			salesEndAt: '',
			maxTicketsPerUser: '3',
			grantsMembershipTierId: 'mt-day',
			visibility: 'public',
			purchasableBy: 'public'
		};
		sessionStorage.setItem('revel:tier-draft:evt-1', JSON.stringify(draft));
		renderForm(null, { draft: takeTierDraft('evt-1') });

		expect(await confirmBox()).not.toBeChecked();
		expect(maxInput().value).toBe('3');
	});
});
