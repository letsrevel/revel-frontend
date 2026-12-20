import { render, screen, within } from '@testing-library/svelte';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { QueryClient } from '@tanstack/svelte-query';
import SubscriptionDrawer from './SubscriptionDrawer.svelte';
import SubscriptionListItem from './SubscriptionListItem.svelte';
import SubscriptionPaymentsTab from './SubscriptionPaymentsTab.svelte';
import QueryClientTestWrapper from '$lib/test-utils/QueryClientTestWrapper.svelte';
import {
	organizationadminsubscriptionsGetSubscription,
	organizationadminsubscriptionsListOrganizationPlans,
	organizationadminsubscriptionsListOrganizationSubscriptionPayments,
	organizationadminsubscriptionsListSubscriptionPayments
} from '$lib/api/generated/sdk.gen';
import type {
	OrganizationAdminDetailSchema,
	OrganizationMembershipPaymentSchema,
	SubscriptionSchema
} from '$lib/api/generated/types.gen';

vi.mock('$lib/api/generated/sdk.gen', () => ({
	organizationadminsubscriptionsGetSubscription: vi.fn(),
	organizationadminsubscriptionsListSubscriptionPayments: vi.fn(),
	organizationadminsubscriptionsListOrganizationSubscriptionPayments: vi.fn(),
	organizationadminsubscriptionsListOrganizationPlans: vi.fn(),
	organizationadminsubscriptionsRefundPayment: vi.fn(),
	organizationadminsubscriptionsRecordPayment: vi.fn(),
	organizationadminsubscriptionsCancelSubscription: vi.fn(),
	organizationadminsubscriptionsPauseSubscription: vi.fn(),
	organizationadminsubscriptionsResumeSubscription: vi.fn(),
	organizationadminsubscriptionsReviveSubscription: vi.fn(),
	organizationadminsubscriptionsUncancelSubscription: vi.fn(),
	organizationadminsubscriptionsUpdateSubscriptionPayment: vi.fn(),
	organizationadminsubscriptionsVoidSubscriptionPayment: vi.fn()
}));
vi.mock('svelte-sonner', () => ({ toast: { error: vi.fn(), success: vi.fn(), info: vi.fn() } }));
vi.mock('$lib/stores/auth.svelte', () => ({ authStore: { accessToken: 'test-token' } }));

const organization = {
	id: 'org-1',
	slug: 'test-org',
	name: 'Test Org'
} as unknown as OrganizationAdminDetailSchema;

const ok = (data: unknown) => ({
	data,
	error: undefined,
	response: { ok: true } as unknown as Response
});

function makeSub(overrides: Partial<SubscriptionSchema> = {}): SubscriptionSchema {
	return {
		id: 'sub-1',
		status: 'active',
		current_period_start: '2026-08-01T00:00:00Z',
		current_period_end: '2026-09-01T00:00:00Z',
		cancel_at_period_end: false,
		user_id: null,
		record_id: 'rec-1',
		user_display_name: 'Grace Hopper',
		user_email: 'grace@example.com',
		plan: {
			id: 'plan-1',
			tier_id: 'tier-1',
			tier_name: 'Gold',
			name: 'Monthly',
			price: '10.00',
			currency: 'EUR',
			period_unit: 'month',
			period_count: 1,
			payment_method: 'offline',
			is_active: true
		},
		...overrides
	} as unknown as SubscriptionSchema;
}

function ledgerRow(
	overrides: Partial<OrganizationMembershipPaymentSchema> = {}
): OrganizationMembershipPaymentSchema {
	return {
		id: 'pay-1',
		subscription_id: 'sub-1',
		status: 'succeeded',
		amount: '10.00',
		currency: 'EUR',
		notes: '',
		period_start: '2026-08-01T00:00:00Z',
		period_end: '2026-09-01T00:00:00Z',
		occurred_at: '2026-08-03T00:00:00Z',
		created_at: '2026-08-05T00:00:00Z',
		recorded_by_id: null,
		recorded_by_name: null,
		stripe_dashboard_url: 'https://dashboard.stripe.com/payments/pi_1',
		platform_fee: '0.00',
		can_edit: true,
		can_void: true,
		user_id: null,
		record_id: 'rec-1',
		user_email: null,
		user_display_name: null,
		plan_id: 'plan-1',
		plan_name: 'Monthly',
		payment_method: 'offline',
		...overrides
	} as unknown as OrganizationMembershipPaymentSchema;
}

const client = () => new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });

/** "No account" badges only (the label text can also appear as a name). */
const badges = (root: HTMLElement = document.body) =>
	within(root)
		.queryAllByText('No account')
		.filter((el) => el.closest('[data-testid="status-badge"]'));

beforeEach(() => {
	document.body.style.pointerEvents = '';
	vi.clearAllMocks();
});

describe('SubscriptionListItem with no account', () => {
	function renderRow(sub: SubscriptionSchema) {
		return render(SubscriptionListItem, { sub, onClick: vi.fn() });
	}

	it('shows the name and a "No account" badge, plus the email line', () => {
		renderRow(makeSub());
		expect(screen.getAllByText('Grace Hopper').length).toBeGreaterThan(0);
		expect(badges().length).toBeGreaterThan(0);
		expect(screen.getAllByText('grace@example.com').length).toBeGreaterThan(0);
	});

	it('shows "No account" as the label when name and email are null', () => {
		renderRow(makeSub({ user_display_name: null, user_email: null }));
		// Each of the two renders (desktop row + mobile card) carries a badge too:
		// count only the label matches, or the badges alone would satisfy this.
		const labels = screen
			.getAllByText('No account')
			.filter((el) => !el.closest('[data-testid="status-badge"]'));
		expect(labels).toHaveLength(2);
		expect(badges()).toHaveLength(2);
	});

	it('shows the email once, as the label, when only the email exists', () => {
		renderRow(makeSub({ user_display_name: null }));
		// desktop row + mobile card = 2 renders of the label, none as a second line
		expect(screen.getAllByText('grace@example.com')).toHaveLength(2);
	});

	it('shows no badge for a row with an account', () => {
		renderRow(makeSub({ user_id: 'user-1' }));
		expect(badges()).toHaveLength(0);
	});
});

describe('org-wide payments with no account', () => {
	function arrange(rows: OrganizationMembershipPaymentSchema[]) {
		vi.mocked(organizationadminsubscriptionsListOrganizationPlans).mockResolvedValue(
			ok([]) as never
		);
		vi.mocked(organizationadminsubscriptionsListOrganizationSubscriptionPayments).mockResolvedValue(
			ok({ results: rows, count: rows.length, next: null, previous: null }) as never
		);
		render(QueryClientTestWrapper, {
			props: {
				client: client(),
				component: SubscriptionPaymentsTab,
				componentProps: { organization }
			}
		});
	}

	it('labels the Stripe link with "No account" instead of an empty name', async () => {
		arrange([ledgerRow()]);
		const table = await screen.findByRole('table');
		expect(
			within(table).getByRole('link', { name: 'View payment on Stripe for No account' })
		).toBeInTheDocument();
		const cards = screen.getByRole('list', { name: 'Membership payments, newest first' });
		expect(
			within(cards).getByRole('link', { name: 'View payment on Stripe for No account' })
		).toBeInTheDocument();
		expect(badges(table)).toHaveLength(1);
	});

	it('uses the register name in the link label and shows the badge', async () => {
		arrange([ledgerRow({ user_display_name: 'Grace Hopper', user_email: 'grace@example.com' })]);
		const table = await screen.findByRole('table');
		expect(
			within(table).getByRole('link', { name: 'View payment on Stripe for Grace Hopper' })
		).toBeInTheDocument();
		expect(badges(table)).toHaveLength(1);
	});
});

describe('SubscriptionDrawer with no account', () => {
	function arrange(sub: SubscriptionSchema) {
		vi.mocked(organizationadminsubscriptionsGetSubscription).mockResolvedValue(ok(sub) as never);
		vi.mocked(organizationadminsubscriptionsListSubscriptionPayments).mockResolvedValue(
			ok({ results: [], count: 0 }) as never
		);
		render(QueryClientTestWrapper, {
			props: {
				client: client(),
				component: SubscriptionDrawer,
				componentProps: { organization, subId: 'sub-1', open: true, onClose: vi.fn() }
			}
		});
	}

	it('keeps record payment and cancel, hides pause and change plan, and shows the badge', async () => {
		arrange(makeSub());
		expect(await screen.findByRole('button', { name: 'Record payment' })).toBeInTheDocument();
		expect(screen.getByRole('button', { name: 'Cancel' })).toBeInTheDocument();
		expect(screen.queryByRole('button', { name: 'Pause' })).toBeNull();
		expect(screen.queryByRole('button', { name: /change plan/i })).toBeNull();
		expect(badges()).toHaveLength(1);
		expect(screen.getByText('Grace Hopper')).toBeInTheDocument();
	});

	it('hides resume on a paused row', async () => {
		arrange(makeSub({ status: 'paused' }));
		await screen.findByRole('button', { name: 'Cancel' });
		expect(screen.queryByRole('button', { name: 'Resume' })).toBeNull();
	});

	it('hides revive on an expired row', async () => {
		arrange(makeSub({ status: 'expired', revival_deadline: '2099-01-01T00:00:00Z' }));
		await screen.findByText('Grace Hopper');
		expect(screen.queryByRole('button', { name: 'Revive' })).toBeNull();
	});

	it('still offers undo cancellation on a row set to end with the period', async () => {
		arrange(makeSub({ cancel_at_period_end: true }));
		expect(await screen.findByRole('button', { name: 'Undo cancellation' })).toBeInTheDocument();
	});

	it('still offers pause and change plan for the same row with an account', async () => {
		arrange(makeSub({ user_id: 'user-1', record_id: null }));
		expect(await screen.findByRole('button', { name: 'Pause' })).toBeInTheDocument();
		expect(screen.getByRole('button', { name: /change plan/i })).toBeInTheDocument();
		expect(badges()).toHaveLength(0);
	});
});
