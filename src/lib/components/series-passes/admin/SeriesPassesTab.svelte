<script lang="ts">
	import { tick } from 'svelte';
	import * as m from '$lib/paraglide/messages.js';
	import type { EventInListSchema, SeriesPassAdminSchema } from '$lib/api/generated/types.gen';
	import { seriespassadminListSeriesPasses, seriespassadminDeleteSeriesPass } from '$lib/api';
	import { seriesPassQueryKeys, invalidateAdminPasses } from '$lib/queries/series-passes';
	import { createQuery, createMutation, useQueryClient } from '@tanstack/svelte-query';
	import { Button } from '$lib/components/ui/button';
	import ConfirmDialog from '$lib/components/common/ConfirmDialog.svelte';
	import SeriesPassForm from './SeriesPassForm.svelte';
	import SeriesPassHoldersDialog from './SeriesPassHoldersDialog.svelte';
	import SeriesPassCoverageDialog from './SeriesPassCoverageDialog.svelte';
	import { formatPrice } from '$lib/utils/format';
	import { getPaymentMethodLabel } from '$lib/utils/ticket-helpers';
	import { purchasableByLabel } from './pass-purchase-rules';
	import { coveredEventsFromLinks } from './pass-covered-events';
	import { formatDateTime } from '$lib/utils/date';
	import { extractErrorMessage } from '$lib/utils/errors';
	import { Plus, Users, Pencil, Trash2, Loader2, Ticket, CalendarRange } from '@lucide/svelte';
	import { toast } from 'svelte-sonner';
	import AdminWarningList from '$lib/components/admin-warnings/AdminWarningList.svelte';
	import { compactWarnings, withAction, type AdminWarning } from '$lib/utils/admin-warnings/types';
	import {
		passVisibleInRestrictedOrg,
		passSalesEndBeforeStart,
		passSalesStartTooLate,
		passFewUpcomingEvents,
		passOnlineWithoutStripe,
		passDiscountCoversPrice,
		passCoveredEventNotOpen,
		passCoversHiddenEvent,
		passLinkSkipsAccessChecks
	} from '$lib/utils/admin-warnings/series-pass';

	interface Props {
		seriesId: string;
		accessToken: string | null;
		canEdit: boolean;
		/** Upcoming, non-template occurrences — coverage candidates for new passes. */
		upcomingEvents: EventInListSchema[];
		/** Organization visibility; unset = unknown (no visibility warning). */
		organizationVisibility?: string | null;
		/** Unset = assume connected (no payment warning). */
		organizationStripeConnected?: boolean;
		organizationName?: string | null;
		/** Injected clock (epoch ms) for the warning rules. */
		now?: number;
	}

	const {
		seriesId,
		accessToken,
		canEdit,
		upcomingEvents,
		organizationVisibility,
		organizationStripeConnected = true,
		organizationName,
		now
	}: Props = $props();

	const queryClient = useQueryClient();

	const passesQuery = createQuery(() => ({
		queryKey: seriesPassQueryKeys.adminList(seriesId),
		queryFn: async () => {
			const response = await seriespassadminListSeriesPasses({
				path: { series_id: seriesId },
				headers: { Authorization: `Bearer ${accessToken}` }
			});
			if (response.error || !response.data) {
				throw new Error('Failed to load series passes');
			}
			return response.data;
		},
		// Refetch whenever the tab is shown: the pass warnings (#1314) read each covered
		// event's status and visibility, which change on other pages (event editor, events
		// list, cancel dialog) without touching this query key.
		staleTime: 0,
		enabled: !!accessToken
	}));

	const passes = $derived(passesQuery.data ?? []);

	// A refetch without data goes back to "loading". The flag keeps the focused retry button
	// on the page. After a success the button is gone: the heading gets the focus, unless
	// the user moved it elsewhere in the meantime.
	let retrying = $state(false);
	let headingEl = $state<HTMLHeadingElement | null>(null);
	async function retryLoad(): Promise<void> {
		if (retrying) return;
		retrying = true;
		await passesQuery.refetch();
		retrying = false;
		await tick();
		if (passesQuery.data && document.activeElement === document.body) headingEl?.focus();
	}

	// undefined = form closed, null = create mode, object = edit mode.
	let formPass = $state<SeriesPassAdminSchema | null | undefined>(undefined);
	let passForHolders = $state<SeriesPassAdminSchema | null>(null);
	let passToDelete = $state<SeriesPassAdminSchema | null>(null);
	let passForCoverage = $state<SeriesPassAdminSchema | null>(null);

	function passWarnings(pass: SeriesPassAdminSchema): AdminWarning[] {
		const base = {
			is_active: pass.is_active,
			coveredEvents: coveredEventsFromLinks(pass.tier_links),
			now: now ?? Date.now()
		};
		const e2 = passFewUpcomingEvents(base);
		return compactWarnings([
			passVisibleInRestrictedOrg({
				...base,
				organizationVisibility,
				visibility: pass.visibility
			}),
			passSalesEndBeforeStart({
				...base,
				sales_start_at: pass.sales_start_at,
				sales_end_at: pass.sales_end_at
			}),
			passSalesStartTooLate({
				...base,
				sales_start_at: pass.sales_start_at,
				sales_end_at: pass.sales_end_at
			}),
			e2 && canEdit
				? withAction(e2, {
						label: () => m['adminWarnings.fixPassCoverage'](),
						srContext: () => pass.name,
						run: () => {
							passForCoverage = pass;
						}
					})
				: e2,
			passOnlineWithoutStripe({
				...base,
				payment_method: pass.payment_method,
				organizationStripeConnected
			}),
			passDiscountCoversPrice({
				...base,
				price: pass.price,
				pro_rata_discount: pass.pro_rata_discount
			}),
			passCoveredEventNotOpen(base),
			passCoversHiddenEvent({ ...base, purchasable_by: pass.purchasable_by }),
			passLinkSkipsAccessChecks({ ...base, purchasable_by: pass.purchasable_by })
		]);
	}

	const deleteMutation = createMutation(() => ({
		mutationFn: async (passId: string) => {
			const response = await seriespassadminDeleteSeriesPass({
				path: { series_id: seriesId, pass_id: passId },
				headers: { Authorization: `Bearer ${accessToken}` }
			});
			if (response.error) {
				throw new Error(extractErrorMessage(response.error, m['seriesPassAdmin.deleteFailed']()));
			}
			return response.data;
		},
		onSuccess: async () => {
			await invalidateAdminPasses(queryClient, seriesId);
			toast.success(m['seriesPassAdmin.deleteSuccess']());
			passToDelete = null;
		},
		onError: (error) => {
			toast.error(error instanceof Error ? error.message : m['seriesPassAdmin.deleteFailed']());
			passToDelete = null;
		}
	}));
</script>

<section aria-labelledby="passes-heading" class="space-y-4">
	<div class="flex flex-wrap items-center justify-between gap-3">
		<div>
			<h2
				id="passes-heading"
				bind:this={headingEl}
				tabindex="-1"
				class="text-lg font-semibold focus:outline-none"
			>
				{m['seriesPassAdmin.tabHeading']()}
			</h2>
			<p class="text-sm text-muted-foreground">{m['seriesPassAdmin.tabDescription']()}</p>
		</div>
		{#if canEdit}
			<Button onclick={() => (formPass = null)}>
				<Plus class="mr-1.5 h-4 w-4" aria-hidden="true" />
				{m['seriesPassAdmin.newPassButton']()}
			</Button>
		{/if}
	</div>

	{#if (passesQuery.isError || retrying) && !passesQuery.data}
		<div class="space-y-2">
			{#if !retrying}
				<p role="alert" class="text-sm text-destructive">{m['seriesPassAdmin.loadFailed']()}</p>
			{/if}
			<Button
				variant="outline"
				size="sm"
				onclick={retryLoad}
				aria-disabled={retrying}
				class={retrying ? 'cursor-not-allowed opacity-50' : ''}
			>
				{m['seriesPass.retry']()}
			</Button>
			<!-- The status region is always mounted, so that its text is announced. A second
			     failure inserts a new alert. -->
			<p role="status" class="text-sm text-muted-foreground">
				{retrying ? m['seriesPass.loading']() : ''}
			</p>
		</div>
	{:else if passesQuery.isLoading}
		<div class="flex items-center justify-center py-10" role="status">
			<Loader2 class="h-6 w-6 animate-spin text-muted-foreground" aria-hidden="true" />
			<span class="sr-only">{m['seriesPass.loading']()}</span>
		</div>
	{:else if passes.length === 0}
		<div class="rounded-md border border-dashed p-8 text-center">
			<Ticket class="mx-auto mb-3 h-10 w-10 text-muted-foreground" aria-hidden="true" />
			<h3 class="mb-1 font-medium">{m['seriesPassAdmin.emptyTitle']()}</h3>
			<p class="text-sm text-muted-foreground">{m['seriesPassAdmin.emptyDescription']()}</p>
		</div>
	{:else}
		<ul class="space-y-3">
			{#each passes as pass (pass.id)}
				<li class="rounded-lg border bg-card p-4">
					<div class="flex flex-wrap items-start justify-between gap-3">
						<div class="min-w-0 flex-1">
							<h3 class="font-semibold">{pass.name}</h3>
							<div class="mt-1 space-y-0.5 text-sm text-muted-foreground">
								<div>
									<span class="font-medium">{m['seriesPassAdmin.priceLabel']()}:</span>
									{formatPrice(pass.price, pass.currency, m['seriesPass.free']())}
									· {m['seriesPassAdmin.proRataShort']({
										amount: formatPrice(
											pass.pro_rata_discount,
											pass.currency,
											formatPrice(0, pass.currency, '—')
										)
									})}
								</div>
								<div>
									<span class="font-medium">{m['seriesPassAdmin.paymentMethodLabel']()}:</span>
									{getPaymentMethodLabel(pass.payment_method)}
								</div>
								<div>
									<span class="font-medium">{m['seriesPassAdmin.purchasableByLabel']()}:</span>
									<span data-testid="pass-purchasable-by">
										{purchasableByLabel(pass.purchasable_by)}
									</span>
								</div>
								<div>
									<span class="font-medium">{m['seriesPassAdmin.coverageColumn']()}:</span>
									{m['seriesPassAdmin.coverageCount']({ count: pass.tier_links.length })}
									· {m['seriesPassAdmin.holdersCount']({ count: pass.holder_count })}
								</div>
								{#if pass.sales_start_at || pass.sales_end_at}
									<div>
										<span class="font-medium">{m['seriesPassAdmin.salesWindowLabel']()}:</span>
										{pass.sales_start_at ? formatDateTime(pass.sales_start_at) : '—'}
										→ {pass.sales_end_at ? formatDateTime(pass.sales_end_at) : '—'}
									</div>
								{/if}
							</div>
						</div>

						{#if canEdit}
							<div class="flex flex-wrap gap-2">
								<Button size="sm" variant="outline" onclick={() => (passForCoverage = pass)}>
									<CalendarRange class="mr-1 h-3.5 w-3.5" aria-hidden="true" />
									{m['seriesPassAdmin.coverageButton']()}
								</Button>
								<Button size="sm" variant="outline" onclick={() => (passForHolders = pass)}>
									<Users class="mr-1 h-3.5 w-3.5" aria-hidden="true" />
									{m['seriesPassAdmin.holdersButton']()}
								</Button>
								<Button size="sm" variant="outline" onclick={() => (formPass = pass)}>
									<Pencil class="mr-1 h-3.5 w-3.5" aria-hidden="true" />
									{m['seriesPassAdmin.editButton']()}
								</Button>
								<Button
									size="sm"
									variant="outline"
									class="text-destructive hover:bg-destructive hover:text-destructive-foreground"
									onclick={() => (passToDelete = pass)}
								>
									<Trash2 class="mr-1 h-3.5 w-3.5" aria-hidden="true" />
									{m['seriesPassAdmin.deleteButton']()}
								</Button>
							</div>
						{/if}
					</div>
					<AdminWarningList
						class="mt-3"
						warnings={passWarnings(pass)}
						entityId={pass.id ?? undefined}
						baselineReady={!passesQuery.isLoading}
						label={m['adminWarnings.listLabelNamed']({ name: pass.name })}
						testId="series-pass-warnings-{pass.id}"
					/>
				</li>
			{/each}
		</ul>
	{/if}
</section>

{#if formPass !== undefined}
	<SeriesPassForm
		{seriesId}
		{accessToken}
		pass={formPass}
		{upcomingEvents}
		{organizationVisibility}
		{organizationStripeConnected}
		{now}
		onClose={() => (formPass = undefined)}
	/>
{/if}

{#if passForCoverage}
	<SeriesPassCoverageDialog
		{seriesId}
		pass={passForCoverage}
		{accessToken}
		{upcomingEvents}
		onClose={() => (passForCoverage = null)}
	/>
{/if}

{#if passForHolders}
	<SeriesPassHoldersDialog
		{seriesId}
		pass={passForHolders}
		{accessToken}
		{organizationName}
		onClose={() => (passForHolders = null)}
	/>
{/if}

<ConfirmDialog
	isOpen={!!passToDelete}
	title={m['seriesPassAdmin.deleteTitle']()}
	message={m['seriesPassAdmin.deleteMessage']({ name: passToDelete?.name ?? '' })}
	confirmText={m['seriesPassAdmin.deleteConfirm']()}
	cancelText={m['seriesPass.cancelButton']()}
	variant="danger"
	onConfirm={() => passToDelete?.id && deleteMutation.mutate(passToDelete.id)}
	onCancel={() => (passToDelete = null)}
/>
