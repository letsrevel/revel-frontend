import { render, screen, waitFor, within } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClient } from '@tanstack/svelte-query';
import QueryClientTestWrapper from '$lib/test-utils/QueryClientTestWrapper.svelte';
import type {
	MembershipRecordSchema,
	OrganizationAdminDetailSchema
} from '$lib/api/generated/types.gen';
import { makeRecord, makeUnlinked } from './person-fixtures';
import { memberAccessKey } from '$lib/member-register/member-access';
import { sheetStateFor } from '$lib/member-register/person-target';

vi.mock('$env/dynamic/public', () => ({ env: { PUBLIC_API_URL: '' } }));
vi.mock('$lib/api/client', () => ({ client: {} }));
vi.mock('$lib/stores/auth.svelte', () => ({ authStore: { accessToken: 'tok' } }));

const periods = vi.hoisted(() => ({ list: vi.fn(), merged: vi.fn() }));
vi.mock('$lib/member-register/api', async (importOriginal) => ({
	...(await importOriginal<typeof import('$lib/member-register/api')>()),
	listPersonPeriods: periods.list,
	listMergedInto: periods.merged
}));

const sdk = vi.hoisted(() => ({
	getMember: vi.fn(),
	getRecordNote: vi.fn(),
	getSub: vi.fn(),
	listPayments: vi.fn(),
	listPlans: vi.fn(),
	listMembers: vi.fn(),
	createRecordSub: vi.fn(),
	version: vi.fn()
}));
vi.mock('$lib/api/generated/sdk.gen', () => ({
	organizationadminmembersGetMember: sdk.getMember,
	organizationadminmembersListMembers: sdk.listMembers,
	organizationadminusernotesGetRecordNote: sdk.getRecordNote,
	organizationadminsubscriptionsGetSubscription: sdk.getSub,
	organizationadminsubscriptionsListSubscriptionPayments: sdk.listPayments,
	organizationadminsubscriptionsListOrganizationPlans: sdk.listPlans,
	organizationadminmemberregisterCreateRecordSubscription: sdk.createRecordSub,
	apiApiVersion: sdk.version
}));
vi.mock('svelte-sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));

import PersonSheet from './PersonSheet.svelte';

const organization = {
	id: 'org-1',
	slug: 'acme',
	name: 'Acme'
} as unknown as OrganizationAdminDetailSchema;

const baseMember = {
	status: 'active',
	tier: { id: 't1', name: 'Gold' },
	member_since: '2026-01-01T00:00:00Z',
	subscription: null,
	tier_locked_by_subscription: false,
	subscription_id: null,
	user: { id: 'u1', email: 'ada@example.org', first_name: 'Ada', last_name: 'Rossi' }
};

const ok = <T>(data: T) => ({ data, error: undefined, response: { status: 200 } });

function sheetProps(
	record: MembershipRecordSchema,
	extra: {
		canManageSubscriptions?: boolean;
		withOrg?: boolean;
		accountless?: boolean;
		onAccountlessUnavailable?: () => void;
	} = {}
) {
	return {
		sheet: sheetStateFor(record),
		rows: [record],
		slug: 'acme',
		accessToken: 'tok',
		tiers: [],
		staffUserIds: new Set<string>(),
		isOwner: true,
		canOpenPayments: false,
		organization: extra.withOrg === false ? null : organization,
		canManageSubscriptions: extra.canManageSubscriptions ?? true,
		accountlessSubscriptions: extra.accountless ?? false,
		onAccountlessUnavailable: extra.onAccountlessUnavailable,
		onClose: vi.fn(),
		onOpenRecord: vi.fn(),
		onEdit: vi.fn(),
		onEnd: vi.fn(),
		onDelete: vi.fn(),
		onInvite: vi.fn(),
		onUnlink: vi.fn(),
		onOpenPayments: vi.fn()
	};
}

function renderSheet(
	record: MembershipRecordSchema,
	extra: {
		canManageSubscriptions?: boolean;
		withOrg?: boolean;
		accountless?: boolean;
		onAccountlessUnavailable?: () => void;
	} = {}
) {
	const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
	const view = render(QueryClientTestWrapper, {
		props: { client, component: PersonSheet as never, componentProps: sheetProps(record, extra) }
	});
	return {
		client,
		switchTo: (next: MembershipRecordSchema) =>
			view.rerender({
				client,
				component: PersonSheet as never,
				componentProps: sheetProps(next, extra)
			})
	};
}

beforeEach(() => {
	document.body.style.pointerEvents = '';
	periods.list.mockReset().mockResolvedValue({ count: 0, next: null, previous: null, results: [] });
	periods.merged
		.mockReset()
		.mockResolvedValue({ count: 0, next: null, previous: null, results: [] });
	sdk.getMember.mockReset().mockResolvedValue(ok(baseMember));
	sdk.listMembers.mockReset();
	sdk.getRecordNote
		.mockReset()
		.mockResolvedValue({ error: { detail: 'nf' }, response: { status: 404 } });
	sdk.getSub.mockReset().mockResolvedValue(new Promise(() => undefined));
	sdk.listPayments.mockReset().mockResolvedValue(ok({ results: [], count: 0 }));
	sdk.listPlans.mockReset().mockResolvedValue(ok([]));
	sdk.createRecordSub.mockReset();
});

describe('person sheet subscription button', () => {
	it('reads "Manage subscription" when the member has a live subscription', async () => {
		sdk.getMember.mockResolvedValue(ok({ ...baseMember, subscription_id: 'sub-9' }));
		renderSheet(makeRecord());
		expect(await screen.findByRole('button', { name: 'Manage subscription' })).toBeInTheDocument();
		expect(screen.queryByRole('button', { name: 'Add subscription' })).not.toBeInTheDocument();
	});

	it('reads "Add subscription" when there is none', async () => {
		renderSheet(makeRecord());
		expect(await screen.findByRole('button', { name: 'Add subscription' })).toBeInTheDocument();
		expect(screen.queryByRole('button', { name: 'Manage subscription' })).not.toBeInTheDocument();
	});

	it('sits next to "Manage membership"', async () => {
		renderSheet(makeRecord());
		const manage = await screen.findByTestId('person-manage-membership');
		const add = await screen.findByTestId('person-manage-subscription');
		expect(manage.parentElement).toBe(add.parentElement);
	});

	it('is hidden from viewers without manage_subscriptions', async () => {
		sdk.getMember.mockResolvedValue(ok({ ...baseMember, subscription_id: 'sub-9' }));
		renderSheet(makeRecord(), { canManageSubscriptions: false });
		const manage = await screen.findByTestId('person-manage-membership');
		await waitFor(() => expect(manage).toBeEnabled());
		expect(screen.queryByTestId('person-manage-subscription')).not.toBeInTheDocument();
	});

	it('is hidden without the organization (nothing to open it against)', async () => {
		renderSheet(makeRecord(), { withOrg: false });
		const manage = await screen.findByTestId('person-manage-membership');
		await waitFor(() => expect(manage).toBeEnabled());
		expect(screen.queryByTestId('person-manage-subscription')).not.toBeInTheDocument();
	});

	it('is hidden for an account-less register entry', async () => {
		renderSheet(makeUnlinked());
		await screen.findByTestId('person-register-actions');
		expect(screen.queryByTestId('person-manage-subscription')).not.toBeInTheDocument();
	});

	it('Manage opens the subscription drawer for that subscription', async () => {
		sdk.getMember.mockResolvedValue(ok({ ...baseMember, subscription_id: 'sub-9' }));
		renderSheet(makeRecord());
		await userEvent.click(await screen.findByRole('button', { name: 'Manage subscription' }));
		await waitFor(() =>
			expect(sdk.getSub).toHaveBeenCalledWith(
				expect.objectContaining({ path: { slug: 'acme', sub_id: 'sub-9' } })
			)
		);
	});

	it('Add opens the create modal with the member preselected and no member picker', async () => {
		renderSheet(makeRecord());
		await userEvent.click(await screen.findByRole('button', { name: 'Add subscription' }));
		const dialogs = await screen.findAllByRole('dialog');
		const create = dialogs.find((d) => within(d).queryByTestId('subscription-fixed-member'));
		expect(create).toBeDefined();
		expect(
			within(create as HTMLElement).getByTestId('subscription-fixed-member')
		).toHaveTextContent('Ada Rossi');
		// The only combobox left is the plan select: the member picker is gone.
		expect(within(create as HTMLElement).getAllByRole('combobox')).toHaveLength(1);
		expect(within(create as HTMLElement).getByLabelText('Plan')).toBeInTheDocument();
	});

	it("does not open the old person's drawer when the sheet switches person mid-delay", async () => {
		const locked = { ...baseMember, subscription_id: 'sub-9', tier_locked_by_subscription: true };
		sdk.getMember.mockImplementation(async ({ path }: { path: { user_id: string } }) =>
			ok(
				path.user_id === 'u1'
					? locked
					: {
							...baseMember,
							subscription_id: 'sub-2',
							user: { ...baseMember.user, id: 'u2', first_name: 'Bo' }
						}
			)
		);
		const view = renderSheet(makeRecord());
		// The next person is already cached, so there is no loading gap that would
		// unmount the buttons on its own: only the per-person key tears the pending open down.
		view.client.setQueryData(memberAccessKey('acme', 'u2'), {
			...baseMember,
			subscription_id: 'sub-2',
			user: { ...baseMember.user, id: 'u2', first_name: 'Bo' }
		});
		await userEvent.click(await screen.findByTestId('person-manage-membership'));
		await userEvent.click(await screen.findByTestId('member-tier-lock-manage-subscription'));
		// Within the 250 ms the open is delayed by, the sheet moves to someone else.
		await view.switchTo(makeRecord({ id: 'r3', user_id: 'u2', full_name: 'Bo Verdi' }));
		await new Promise((r) => setTimeout(r, 450));
		expect(sdk.getSub).not.toHaveBeenCalled();
	});
});

const plan = (id: string, over: Record<string, unknown> = {}) => ({
	id,
	name: `Plan ${id}`,
	tier_id: 't1',
	tier_name: 'Gold',
	payment_method: 'offline',
	currency: 'EUR',
	price: '10.00',
	billing_period: 'monthly',
	is_active: true,
	...over
});

describe('account-less entry subscription button', () => {
	const on = { accountless: true };

	it('shows "Add subscription" for an unlinked open standard entry (flag + permission)', async () => {
		renderSheet(makeUnlinked(), on);
		expect(await screen.findByRole('button', { name: 'Add subscription' })).toBeInTheDocument();
		expect(screen.getByTestId('person-manage-subscription').parentElement).toBe(
			screen.getByTestId('person-register-actions').querySelector('div.flex')
		);
	});

	it.each([
		['the flag is off', makeUnlinked(), { accountless: false }],
		[
			'manage_subscriptions is missing',
			makeUnlinked(),
			{ accountless: true, canManageSubscriptions: false }
		],
		['the entry is linked', makeRecord({ id: 'r9' }), on],
		['the entry is temporary', makeUnlinked({ kind: 'temporary' }), on],
		['the entry has ended', makeUnlinked({ valid_until: '2026-03-01T00:00:00Z' }), on],
		['the entry is merged', makeUnlinked({ merged_into_id: 'r1' }), on],
		['the entry has no tier', makeUnlinked({ tier_id: null as unknown as string }), on]
	])('is hidden when %s', async (_n, record, extra) => {
		// A linked entry whose access row is gone shows the register actions only.
		sdk.getMember.mockResolvedValue({ error: { detail: 'nf' }, response: { status: 404 } });
		renderSheet(record, extra);
		await screen.findByTestId('person-membership');
		await new Promise((r) => setTimeout(r, 100));
		expect(screen.queryByTestId('person-manage-subscription')).not.toBeInTheDocument();
	});

	it('"Manage subscription" opens the drawer with the summary id', async () => {
		renderSheet(
			makeUnlinked({ subscription: { id: 'sub-7', status: 'active', plan_name: 'P' } as never }),
			on
		);
		await userEvent.click(await screen.findByRole('button', { name: 'Manage subscription' }));
		await waitFor(() =>
			expect(sdk.getSub).toHaveBeenCalledWith(
				expect.objectContaining({ path: { slug: 'acme', sub_id: 'sub-7' } })
			)
		);
	});

	async function openCreate() {
		sdk.listPlans.mockResolvedValue(
			ok([
				plan('p1'),
				plan('p2', { payment_method: 'online' }),
				plan('p3', { tier_id: 't2', tier_name: 'Silver' }),
				plan('p4', { payment_method: 'free' })
			])
		);
		const sheet = renderSheet(makeUnlinked(), on);
		await userEvent.click(await screen.findByRole('button', { name: 'Add subscription' }));
		const dialogs = await screen.findAllByRole('dialog');
		const dlg = dialogs.find((d) =>
			within(d).queryByTestId('subscription-fixed-record')
		) as HTMLElement;
		return Object.assign(dlg, { switchTo: sheet.switchTo });
	}

	it('modal lists only offline active plans of the entry tier and shows the note', async () => {
		const dlg = await openCreate();
		expect(within(dlg).getByTestId('subscription-fixed-record')).toHaveTextContent('Bruno Verdi');
		expect(within(dlg).getByTestId('subscription-accountless-note')).toBeInTheDocument();
		await waitFor(() => expect(within(dlg).getAllByRole('option').length).toBe(2));
		expect(within(dlg).getByRole('option', { name: /Plan p1/ })).toBeInTheDocument();
		expect(within(dlg).queryByRole('option', { name: /Plan p2|Plan p3|Plan p4/ })).toBeNull();
	});

	it('shows the no-plans text when the tier has no offline plan', async () => {
		sdk.listPlans.mockResolvedValue(ok([plan('p2', { payment_method: 'online' })]));
		renderSheet(makeUnlinked(), on);
		await userEvent.click(await screen.findByRole('button', { name: 'Add subscription' }));
		expect(await screen.findByText(/has no active offline plan/)).toBeInTheDocument();
	});

	it('posts to the record endpoint with the plan and opens the drawer', async () => {
		sdk.createRecordSub.mockResolvedValue({ data: { id: 'sub-new' }, response: { status: 201 } });
		const dlg = await openCreate();
		await waitFor(() => expect(within(dlg).getAllByRole('option').length).toBe(2));
		await userEvent.selectOptions(within(dlg).getByLabelText('Plan'), 'p1');
		await userEvent.click(within(dlg).getByRole('button', { name: 'Create' }));
		await waitFor(() => expect(sdk.createRecordSub).toHaveBeenCalledTimes(1));
		const arg = sdk.createRecordSub.mock.calls[0][0];
		expect(arg.path).toEqual({ slug: 'acme', record_id: 'r2' });
		expect(arg.body).toEqual({ plan_id: 'p1' });
		await waitFor(() =>
			expect(sdk.getSub).toHaveBeenCalledWith(
				expect.objectContaining({ path: { slug: 'acme', sub_id: 'sub-new' } })
			)
		);
	});

	it('hides the button silently on a 404 when the flag is now off', async () => {
		sdk.createRecordSub.mockResolvedValue({ error: { detail: 'nf' }, response: { status: 404 } });
		sdk.version.mockResolvedValue({ data: { features: { accountless_subscriptions: false } } });
		const dlg = await openCreate();
		await waitFor(() => expect(within(dlg).getAllByRole('option').length).toBe(2));
		await userEvent.selectOptions(within(dlg).getByLabelText('Plan'), 'p1');
		await userEvent.click(within(dlg).getByRole('button', { name: 'Create' }));
		await waitFor(() =>
			expect(screen.queryByTestId('person-manage-subscription')).not.toBeInTheDocument()
		);
		expect(screen.queryByRole('alert')).not.toBeInTheDocument();
	});

	it('reports a flag-off 404 upward so the page can hide the button for every entry', async () => {
		sdk.createRecordSub.mockResolvedValue({ error: { detail: 'nf' }, response: { status: 404 } });
		sdk.version.mockResolvedValue({ data: { features: { accountless_subscriptions: false } } });
		const onAccountlessUnavailable = vi.fn();
		sdk.listPlans.mockResolvedValue(ok([plan('p1')]));
		renderSheet(makeUnlinked(), { ...on, onAccountlessUnavailable });
		await userEvent.click(await screen.findByRole('button', { name: 'Add subscription' }));
		const dlg = (await screen.findAllByRole('dialog')).find((d) =>
			within(d).queryByTestId('subscription-fixed-record')
		) as HTMLElement;
		await waitFor(() => expect(within(dlg).getAllByRole('option').length).toBe(2));
		await userEvent.selectOptions(within(dlg).getByLabelText('Plan'), 'p1');
		await userEvent.click(within(dlg).getByRole('button', { name: 'Create' }));
		await waitFor(() => expect(onAccountlessUnavailable).toHaveBeenCalledTimes(1));
	});

	it('does not report upward when the 404 means the entry is gone', async () => {
		sdk.createRecordSub.mockResolvedValue({ error: { detail: 'nf' }, response: { status: 404 } });
		sdk.version.mockResolvedValue({ data: { features: { accountless_subscriptions: true } } });
		const onAccountlessUnavailable = vi.fn();
		sdk.listPlans.mockResolvedValue(ok([plan('p1')]));
		const sheet = renderSheet(makeUnlinked(), { ...on, onAccountlessUnavailable });
		await userEvent.click(await screen.findByRole('button', { name: 'Add subscription' }));
		const dlg = (await screen.findAllByRole('dialog')).find((d) =>
			within(d).queryByTestId('subscription-fixed-record')
		) as HTMLElement;
		await waitFor(() => expect(within(dlg).getAllByRole('option').length).toBe(2));
		await userEvent.selectOptions(within(dlg).getByLabelText('Plan'), 'p1');
		await userEvent.click(within(dlg).getByRole('button', { name: 'Create' }));
		await within(dlg).findByRole('alert');
		expect(onAccountlessUnavailable).not.toHaveBeenCalled();
		// Another entry still shows the button: only the flag hides it page-wide.
		await sheet.switchTo(makeRecord({ id: 'r3', user_id: null, full_name: 'Bo Verdi' }));
		expect(await screen.findByTestId('person-manage-subscription')).toBeInTheDocument();
	});

	it('hides this entry but does not report upward when the flag is unreadable', async () => {
		sdk.createRecordSub.mockResolvedValue({ error: { detail: 'nf' }, response: { status: 404 } });
		sdk.version.mockRejectedValue(new Error('network'));
		const onAccountlessUnavailable = vi.fn();
		sdk.listPlans.mockResolvedValue(ok([plan('p1')]));
		renderSheet(makeUnlinked(), { ...on, onAccountlessUnavailable });
		await userEvent.click(await screen.findByRole('button', { name: 'Add subscription' }));
		const dlg = (await screen.findAllByRole('dialog')).find((d) =>
			within(d).queryByTestId('subscription-fixed-record')
		) as HTMLElement;
		await waitFor(() => expect(within(dlg).getAllByRole('option').length).toBe(2));
		await userEvent.selectOptions(within(dlg).getByLabelText('Plan'), 'p1');
		await userEvent.click(within(dlg).getByRole('button', { name: 'Create' }));
		await waitFor(() =>
			expect(screen.queryByTestId('person-manage-subscription')).not.toBeInTheDocument()
		);
		expect(onAccountlessUnavailable).not.toHaveBeenCalled();
	});

	it('says the entry or plan is gone on a 404 while the flag is still on', async () => {
		sdk.createRecordSub.mockResolvedValue({ error: { detail: 'nf' }, response: { status: 404 } });
		sdk.version.mockResolvedValue({ data: { features: { accountless_subscriptions: true } } });
		const dlg = await openCreate();
		const invalidate = vi.spyOn(QueryClient.prototype, 'invalidateQueries');
		await waitFor(() => expect(within(dlg).getAllByRole('option').length).toBe(2));
		await userEvent.selectOptions(within(dlg).getByLabelText('Plan'), 'p1');
		await userEvent.click(within(dlg).getByRole('button', { name: 'Create' }));
		expect(await within(dlg).findByRole('alert')).toHaveTextContent(
			'This entry or this plan no longer exists.'
		);
		expect(screen.getByTestId('person-manage-subscription')).toBeInTheDocument();
		expect(sdk.version).toHaveBeenCalled();
		// The register is refetched, so a deleted entry does not linger in the list.
		expect(invalidate).toHaveBeenCalledWith(
			expect.objectContaining({ queryKey: ['organization', 'acme', 'subscription'] })
		);
		invalidate.mockRestore();
	});

	it('hides the button silently when the flag cannot be read after a 404', async () => {
		sdk.createRecordSub.mockResolvedValue({ error: { detail: 'nf' }, response: { status: 404 } });
		sdk.version.mockRejectedValue(new Error('network'));
		const dlg = await openCreate();
		await waitFor(() => expect(within(dlg).getAllByRole('option').length).toBe(2));
		await userEvent.selectOptions(within(dlg).getByLabelText('Plan'), 'p1');
		await userEvent.click(within(dlg).getByRole('button', { name: 'Create' }));
		await waitFor(() =>
			expect(screen.queryByTestId('person-manage-subscription')).not.toBeInTheDocument()
		);
		expect(screen.queryByRole('alert')).not.toBeInTheDocument();
	});

	it('shows the backend message on a 400', async () => {
		sdk.createRecordSub.mockResolvedValue({
			error: { detail: 'Entry already has a subscription.' },
			response: { status: 400 }
		});
		const dlg = await openCreate();
		await waitFor(() => expect(within(dlg).getAllByRole('option').length).toBe(2));
		await userEvent.selectOptions(within(dlg).getByLabelText('Plan'), 'p1');
		await userEvent.click(within(dlg).getByRole('button', { name: 'Create' }));
		expect(await within(dlg).findByRole('alert')).toHaveTextContent(
			'Entry already has a subscription.'
		);
		expect(screen.getByTestId('person-manage-subscription')).toBeInTheDocument();
	});
});
