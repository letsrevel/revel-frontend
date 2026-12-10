<script lang="ts">
	import * as m from '$lib/paraglide/messages.js';
	import { toast } from 'svelte-sonner';
	import { createQuery, createMutation, useQueryClient } from '@tanstack/svelte-query';
	import {
		organizationadminsubscriptionsListOrganizationSubscriptionPayments,
		organizationadminsubscriptionsListOrganizationPlans,
		organizationadminsubscriptionsRefundPayment
	} from '$lib/api/generated/sdk.gen';
	import type {
		OrganizationAdminDetailSchema,
		OrganizationMembershipPaymentSchema,
		MembershipPaymentStatus,
		PlanSchema
	} from '$lib/api/generated/types.gen';
	import { authStore } from '$lib/stores/auth.svelte';
	import { Button } from '$lib/components/ui/button';
	import { Input } from '$lib/components/ui/input';
	import { Label } from '$lib/components/ui/label';
	import { Loader2 } from '@lucide/svelte';
	import SubscriptionPaymentsRow from './SubscriptionPaymentsRow.svelte';
	import SubscriptionPaymentsCard from './SubscriptionPaymentsCard.svelte';
	import RefundPaymentDialog from './RefundPaymentDialog.svelte';
	import PaymentEditDialog from './PaymentEditDialog.svelte';
	import PaymentVoidDialog from './PaymentVoidDialog.svelte';
	import ShowVoidedToggle from './ShowVoidedToggle.svelte';
	import {
		PaymentRefusedError,
		invalidatePaymentCaches,
		toPaymentError,
		type EditablePayment
	} from './paymentEdit';

	interface Props {
		organization: OrganizationAdminDetailSchema;
	}

	const { organization }: Props = $props();
	const accessToken = $derived(authStore.accessToken);
	const queryClient = useQueryClient();

	// The backend paginates this endpoint at 20; pass it explicitly so the
	// client-side page arithmetic can never drift from the server default.
	const PAGE_SIZE = 20;

	const SELECT_CLASS =
		'flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm transition-colors focus:border-ring focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 sm:w-48';

	let search = $state('');
	let debounced = $state('');
	let statusFilter = $state<MembershipPaymentStatus | 'all'>('all');
	let planFilter = $state<string>('all');
	let showVoided = $state(false);
	let pageNum = $state(1);

	let timer: ReturnType<typeof setTimeout> | undefined;
	$effect(() => {
		clearTimeout(timer);
		const q = search;
		timer = setTimeout(() => {
			debounced = q;
			pageNum = 1;
		}, 300);
		return () => clearTimeout(timer);
	});

	$effect(() => {
		void statusFilter;
		void planFilter;
		void showVoided;
		pageNum = 1;
	});

	// Unfiltered on purpose: the ledger is historical, so it contains rows billed
	// on plans that have since been archived — an `is_active: true` list would
	// hide exactly the plans an admin is most likely reconciling.
	const plansQuery = createQuery(() => ({
		queryKey: ['organization', organization.slug, 'plans', 'all'],
		queryFn: async () => {
			const res = await organizationadminsubscriptionsListOrganizationPlans({
				path: { slug: organization.slug },
				headers: { Authorization: `Bearer ${accessToken}` }
			});
			if (res.error) throw new Error('Failed to load plans');
			return res.data as PlanSchema[];
		},
		enabled: !!accessToken
	}));

	const plans = $derived(plansQuery.data ?? []);

	const paymentsQuery = createQuery(() => ({
		queryKey: [
			'organization',
			organization.slug,
			'subscription-payments',
			{
				search: debounced,
				page: pageNum,
				status: statusFilter,
				plan: planFilter,
				includeVoided: showVoided
			}
		],
		queryFn: async () => {
			const res = await organizationadminsubscriptionsListOrganizationSubscriptionPayments({
				path: { slug: organization.slug },
				query: {
					page: pageNum,
					page_size: PAGE_SIZE,
					search: debounced || undefined,
					status: statusFilter === 'all' ? undefined : statusFilter,
					plan_id: planFilter === 'all' ? undefined : planFilter,
					// Voided rows are hidden by default; off means "omit", not "false".
					include_voided: showVoided ? true : undefined
				},
				headers: { Authorization: `Bearer ${accessToken}` }
			});
			if (res.error) throw new Error('Failed to load membership payments');
			return res.data;
		},
		enabled: !!accessToken
	}));

	const payments = $derived(
		(paymentsQuery.data?.results ?? []) as OrganizationMembershipPaymentSchema[]
	);
	const totalCount = $derived(paymentsQuery.data?.count ?? 0);
	const totalPages = $derived(Math.max(1, Math.ceil(totalCount / PAGE_SIZE)));

	// A void or a refund refusal refetches this page, and the row that vanished
	// (voided rows are hidden by default) may have been the only one on the last
	// page: the refetch then comes back empty with a count that fits fewer pages.
	// Step back to the last valid page. Only ever clamps DOWN, so it cannot loop.
	$effect(() => {
		const data = paymentsQuery.data;
		if (paymentsQuery.isFetching || !data) return;
		if (data.results.length > 0 || pageNum <= 1) return;
		const lastPage = Math.max(1, Math.ceil((data.count ?? 0) / PAGE_SIZE));
		if (lastPage < pageNum) pageNum = lastPage;
	});
	const hasFilters = $derived(statusFilter !== 'all' || planFilter !== 'all' || !!debounced);

	// Explains the rows that offer no Refund control. Only worth saying when the
	// page actually holds one: a purely offline ledger never hits the rule.
	const showOnlineRefundNote = $derived(
		payments.some((p) => p.status === 'succeeded' && p.payment_method === 'online')
	);

	let refundTarget = $state<OrganizationMembershipPaymentSchema | null>(null);
	let editTarget = $state<EditablePayment | null>(null);
	let voidTarget = $state<EditablePayment | null>(null);

	const refundMut = createMutation(() => ({
		mutationFn: async ({ paymentId, notes }: { paymentId: string; notes: string }) => {
			const res = await organizationadminsubscriptionsRefundPayment({
				path: { slug: organization.slug, payment_id: paymentId },
				body: { notes },
				headers: { Authorization: `Bearer ${accessToken}` }
			});
			// 400 is the ONLINE guard, which `canRefundLedgerPayment` already keeps us
			// away from; 404 is a row that moved. Both carry a translated `detail`.
			// 409 `payment_voided` (BE #1368): the row was voided meanwhile.
			if (res.error) throw toPaymentError(res.error, m['orgAdmin.members.payments.refundError']());
			return res.data;
		},
		onSuccess: () => {
			// Prefix match: every page/filter combination of the ledger is keyed under
			// this, and the refunded row has to update in place on the one on screen.
			queryClient.invalidateQueries({
				queryKey: ['organization', organization.slug, 'subscription-payments']
			});
			// A full refund of the current period terminalizes the subscription
			// (`subscription_refunds._cancel_refunded_subscription`), which the BE signal
			// mirrors onto the member row — so the sibling tabs and the drawer's own
			// caches are stale the moment this returns.
			queryClient.invalidateQueries({
				queryKey: ['organization', organization.slug, 'subscriptions']
			});
			queryClient.invalidateQueries({
				queryKey: ['organization', organization.slug, 'subscription']
			});
			queryClient.invalidateQueries({
				queryKey: ['organization', organization.slug, 'members']
			});
			refundTarget = null;
			// The refetch may drop the row out of view entirely (it flips to REFUNDED,
			// and the ledger is often filtered to Succeeded), so a silent close would
			// look like the action did nothing.
			toast.success(m['orgAdmin.members.payments.refundDone']());
		},
		onError: (err: Error, variables: { paymentId: string; notes: string }) => {
			toast.error(err.message);
			// A refusal means the row on screen is stale: show what it is now.
			if (err instanceof PaymentRefusedError) {
				// Only close the dialog this request belongs to (it is not dismissable
				// while pending, but never trust that to protect a newer target).
				if (refundTarget?.id === variables.paymentId) refundTarget = null;
				invalidatePaymentCaches(queryClient, organization.slug);
			}
		}
	}));
</script>

<div class="space-y-3">
	<p class="text-sm text-muted-foreground">{m['orgAdmin.members.payments.description']()}</p>

	<div class="flex flex-col gap-2 sm:flex-row sm:items-end">
		<div class="flex-1">
			<Label for="payments-search" class="sr-only">
				{m['orgAdmin.members.payments.searchLabel']()}
			</Label>
			<Input
				id="payments-search"
				type="search"
				bind:value={search}
				aria-describedby="payments-search-hint"
				placeholder={m['orgAdmin.members.payments.searchPlaceholder']()}
				class="max-w-sm"
			/>
		</div>

		<div>
			<Label for="payments-status" class="sr-only">
				{m['orgAdmin.members.payments.filter.statusLabel']()}
			</Label>
			<select id="payments-status" bind:value={statusFilter} class={SELECT_CLASS}>
				<option value="all">{m['orgAdmin.members.payments.filter.allStatuses']()}</option>
				<option value="succeeded">{m['orgAdmin.members.payments.status.succeeded']()}</option>
				<option value="pending">{m['orgAdmin.members.payments.status.pending']()}</option>
				<option value="failed">{m['orgAdmin.members.payments.status.failed']()}</option>
				<option value="refunded">{m['orgAdmin.members.payments.status.refunded']()}</option>
				<option value="voided">{m['orgAdmin.members.payments.status.voided']()}</option>
			</select>
		</div>

		<ShowVoidedToggle
			id="payments-show-voided"
			checked={showVoided}
			onChange={(c) => (showVoided = c)}
		/>

		{#if plans.length > 0}
			<div>
				<Label for="payments-plan" class="sr-only">
					{m['orgAdmin.members.payments.filter.planLabel']()}
				</Label>
				<select id="payments-plan" bind:value={planFilter} class={SELECT_CLASS}>
					<option value="all">{m['orgAdmin.members.payments.filter.allPlans']()}</option>
					{#each plans as plan (plan.id)}
						<option value={plan.id}>{plan.tier_name} · {plan.name}</option>
					{/each}
				</select>
			</div>
		{/if}
	</div>

	<p id="payments-search-hint" class="text-xs text-muted-foreground">
		{m['orgAdmin.members.payments.searchHint']()}
	</p>

	{#if paymentsQuery.isLoading}
		<p class="flex items-center gap-2 text-sm text-muted-foreground" role="status">
			<Loader2 class="h-4 w-4 animate-spin" aria-hidden="true" />
			{m['orgAdmin.members.payments.loading']()}
		</p>
	{:else if paymentsQuery.isError}
		<div role="alert" class="space-y-2">
			<p class="text-sm text-destructive">{m['orgAdmin.members.payments.error']()}</p>
			<Button variant="outline" size="sm" onclick={() => paymentsQuery.refetch()}>
				{m['orgAdmin.members.payments.retry']()}
			</Button>
		</div>
	{:else if payments.length === 0}
		<p class="text-sm text-muted-foreground" role="status">
			{#if hasFilters}
				{m['orgAdmin.members.payments.emptyFiltered']()}
			{:else}
				{m['orgAdmin.members.payments.empty']()}
			{/if}
		</p>
	{:else}
		<p class="text-sm text-muted-foreground" role="status">
			<!-- Hand-selected singular/plural, the house pattern (see
			     `subscribe.billing.expiry.one/other` and `subscriptions.period.*`):
			     a lone row read "1 payments" before this. -->
			{totalCount === 1
				? m['orgAdmin.members.payments.resultCount.one']({ count: totalCount })
				: m['orgAdmin.members.payments.resultCount.other']({ count: totalCount })}
		</p>

		<!-- Wide viewports: the full reconciliation table. -->
		<div class="hidden overflow-x-auto md:block">
			<table class="w-full text-sm">
				<caption class="sr-only">{m['orgAdmin.members.payments.tableCaption']()}</caption>
				<thead class="border-b">
					<tr>
						<th
							scope="col"
							class="px-3 py-2 text-left text-xs font-extrabold uppercase tracking-[0.12em] text-muted-foreground"
						>
							{m['orgAdmin.members.payments.col.member']()}
						</th>
						<th
							scope="col"
							class="px-3 py-2 text-left text-xs font-extrabold uppercase tracking-[0.12em] text-muted-foreground"
						>
							{m['orgAdmin.members.payments.col.plan']()}
						</th>
						<th
							scope="col"
							class="px-3 py-2 text-left text-xs font-extrabold uppercase tracking-[0.12em] text-muted-foreground"
						>
							{m['orgAdmin.members.payments.col.amount']()}
						</th>
						<th
							scope="col"
							class="px-3 py-2 text-left text-xs font-extrabold uppercase tracking-[0.12em] text-muted-foreground"
						>
							{m['orgAdmin.members.payments.col.status']()}
						</th>
						<th
							scope="col"
							class="px-3 py-2 text-left text-xs font-extrabold uppercase tracking-[0.12em] text-muted-foreground"
						>
							{m['orgAdmin.members.payments.col.date']()}
						</th>
						<th
							scope="col"
							class="px-3 py-2 text-right text-xs font-extrabold uppercase tracking-[0.12em] text-muted-foreground"
						>
							{m['orgAdmin.members.payments.col.actions']()}
						</th>
					</tr>
				</thead>
				<tbody>
					{#each payments as payment (payment.id)}
						<SubscriptionPaymentsRow
							{payment}
							onRefund={(p) => (refundTarget = p)}
							onEdit={(p) => (editTarget = p)}
							onVoid={(p) => (voidTarget = p)}
						/>
					{/each}
				</tbody>
			</table>
		</div>

		<!-- Narrow viewports: the same rows as cards. A six-column ledger cannot
		     usefully overflow sideways on a phone. Only one of the two is ever
		     visible (`hidden md:block` / `md:hidden`). -->
		<ul class="grid gap-2 md:hidden" aria-label={m['orgAdmin.members.payments.tableCaption']()}>
			{#each payments as payment (payment.id)}
				<SubscriptionPaymentsCard
					{payment}
					onRefund={(p) => (refundTarget = p)}
					onEdit={(p) => (editTarget = p)}
					onVoid={(p) => (voidTarget = p)}
				/>
			{/each}
		</ul>

		{#if showOnlineRefundNote}
			<p class="text-xs text-muted-foreground">
				{m['orgAdmin.members.payments.onlineRefundNote']()}
			</p>
		{/if}

		{#if totalPages > 1}
			<nav
				class="flex items-center justify-between"
				aria-label={m['orgAdmin.members.payments.title']()}
			>
				<p class="text-sm text-muted-foreground">
					{m['orgAdmin.members.payments.pageOf']({ page: pageNum, total: totalPages })}
				</p>
				<div class="flex gap-2">
					<Button variant="outline" size="sm" disabled={pageNum <= 1} onclick={() => pageNum--}>
						{m['membershipRequestsTab.previous']()}
					</Button>
					<Button
						variant="outline"
						size="sm"
						disabled={pageNum >= totalPages}
						onclick={() => pageNum++}
					>
						{m['membershipRequestsTab.next']()}
					</Button>
				</div>
			</nav>
		{/if}
	{/if}

	<!-- Outside the loading/empty branches: a refund started on the last row of a
	     filtered page must survive the refetch that follows it. -->
	<RefundPaymentDialog
		payment={refundTarget}
		open={!!refundTarget}
		onClose={() => (refundTarget = null)}
		onSubmit={(p) => {
			if (refundTarget?.id) {
				refundMut.mutate({ paymentId: refundTarget.id, notes: p.notes ?? '' });
			}
		}}
		isSubmitting={refundMut.isPending}
	/>
	<PaymentEditDialog
		slug={organization.slug}
		payment={editTarget}
		open={!!editTarget}
		onClose={() => (editTarget = null)}
	/>
	<PaymentVoidDialog
		slug={organization.slug}
		payment={voidTarget}
		open={!!voidTarget}
		onClose={() => (voidTarget = null)}
	/>
</div>
