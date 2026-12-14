<script lang="ts">
	import * as m from '$lib/paraglide/messages.js';
	import type { TicketTierDetailSchema } from '$lib/api/generated/types.gen';
	import { Button } from '$lib/components/ui/button';
	import PricingCard from '$lib/components/common/PricingCard.svelte';
	import StatusBadge from '$lib/components/common/StatusBadge.svelte';
	import MarkdownContent from '$lib/components/common/MarkdownContent.svelte';
	import {
		Edit,
		Building2,
		LayoutGrid,
		Armchair,
		ChevronUp,
		ChevronDown,
		Pause,
		Play,
		Ticket
	} from '@lucide/svelte';
	import { formatDateTime } from '$lib/utils/date';
	import { formatMoney, MONEY_RANGE_SEPARATOR } from '$lib/utils/format';
	import ComplianceCallout from '$lib/components/compliance/ComplianceCallout.svelte';
	import { countryName } from '$lib/utils/compliance';
	import { exceedsEventCapacity } from './event-capacity';
	import AdminWarningList from '$lib/components/admin-warnings/AdminWarningList.svelte';
	import { compactWarnings, withAction } from '$lib/utils/admin-warnings/types';
	import { tierFreeWithPrice, tierOnlineWithoutStripe } from '$lib/utils/admin-warnings/tier';

	interface Props {
		tier: TicketTierDetailSchema;
		onEdit: () => void;
		onMoveUp?: () => void;
		onMoveDown?: () => void;
		/** Flip `sales_paused` without opening the form; absent = no button. */
		onTogglePause?: () => void;
		pausePending?: boolean;
		/** `event.compliance.online_payment === 'blocked'` (#1001). */
		onlineBlocked?: boolean;
		/** `event.compliance.venue_country`, for the banner copy. */
		venueCountry?: string;
		/** Effective event capacity (null = uncapped); flags a quantity above it. */
		eventCapacity?: number | null;
		/**
		 * Whether the organization can take online payments. Defaults to `true`, so a caller
		 * that does not know the state never shows the "no Stripe" warning (#1314, D1).
		 */
		organizationStripeConnected?: boolean;
	}

	const {
		tier,
		onEdit,
		onMoveUp,
		onMoveDown,
		onTogglePause,
		pausePending = false,
		onlineBlocked = false,
		venueCountry = '',
		eventCapacity = null,
		organizationStripeConnected = true
	}: Props = $props();

	const overCapacity = $derived(exceedsEventCapacity(tier.total_quantity, eventCapacity));

	// Admin setting warnings (#1314). The card has no field to jump to, so the fix opens the editor.
	const settingWarnings = $derived.by(() => {
		const edit = {
			label: () => m['adminWarnings.fixEditTier'](),
			run: onEdit,
			srContext: () => tier.name
		};
		const d1 = tierOnlineWithoutStripe({
			payment_method: tier.payment_method,
			organizationStripeConnected
		});
		const d2 = tierFreeWithPrice({ payment_method: tier.payment_method, price: tier.price });
		return compactWarnings([d1 && withAction(d1, edit), d2 && withAction(d2, edit)]);
	});

	// A tier created before the country gate (or switched to card while the
	// venue was elsewhere) can't sell anymore: say so and offer the way out.
	const showOnlineBlockedBanner = $derived(onlineBlocked && tier.payment_method === 'online');

	// Platform names live on the org-level connection list, not on the tier;
	// the key is stable and there is one platform today.
	const PLATFORM_NAMES: Record<string, string> = { eventbrite: 'Eventbrite' };
	function platformName(provider: string): string {
		return PLATFORM_NAMES[provider] ?? provider;
	}

	const priceDisplay = $derived.by(() => {
		const currency = tier.currency || 'EUR';
		if (tier.payment_method === 'free') return m['tierForm.free']();
		if (tier.price_type === 'pwyc') {
			const min = formatMoney(tier.pwyc_min || 1, currency);
			const max = tier.pwyc_max ? formatMoney(tier.pwyc_max, currency) : m['pwycModal.anyAmount']();
			return `${min}${MONEY_RANGE_SEPARATOR}${max}`;
		}
		return formatMoney(tier.price || 0, currency);
	});

	const priceTypeDisplay = $derived.by(() => {
		if (tier.payment_method === 'free') return m['tierForm.free']();
		return tier.price_type === 'pwyc' ? m['tierForm.payWhatYouCan']() : m['tierForm.fixedPrice']();
	});

	// Group tier (#1770): N people per ticket. `total_*` and `total_available` count PLACES.
	const groupSize = $derived(tier.people_per_ticket ?? 1);
	const isGroupTier = $derived(groupSize > 1);
	const groupsLeft = $derived(
		isGroupTier && typeof tier.groups_available === 'number' ? tier.groups_available : null
	);

	const quantityDisplay = $derived.by(() => {
		// `?? 0` is safe here and only here: this is a staff-only admin surface, and
		// organization owners/staff bypass `visibility_settings` entirely (#825), so
		// `total_available` is never withheld from this reader. On any guest-facing
		// surface the same expression would render a hidden count as zero.
		const available = String(tier.total_available ?? 0);
		// `total_quantity` is optional in the schema: missing means unlimited, like null.
		const total = tier.total_quantity ?? null;
		// The admin listing clamps `total_available` by the event's remaining
		// capacity and says so via `capped_by_event` (backend #1209). Create/update
		// responses always report false, so this only shows on listed tiers.
		if (tier.capped_by_event) {
			return total === null
				? m['tierCard.remainingEventCapUnlimited']({ available })
				: m['tierCard.remainingEventCap']({ available, total: String(total) });
		}
		if (total === null) return m['tierCard.unlimited']();
		if (isGroupTier) {
			return m['groupTickets.admin.placesRemainingOf']({ available, total: String(total) });
		}
		return m['tierCard.remainingOf']({ available, total: String(total) });
	});

	const paymentMethodDisplay = $derived.by(() => {
		const methods: Record<string, string> = {
			free: m['tierForm.free'](),
			online: m['tierForm.onlineStripe'](),
			offline: m['eventTicketsAdmin.paymentOffline'](),
			at_the_door: m['tierForm.atTheDoor']()
		};
		const pm = tier.payment_method ?? 'online';
		return methods[pm] || pm.replace(/_/g, ' ');
	});

	const visibilityDisplay = $derived.by(() => {
		const labels: Record<string, string> = {
			public: m['eventBadges.public'](),
			unlisted: m['eventBadges.unlisted'](),
			private: m['eventBadges.private'](),
			'members-only': m['eventBadges.membersOnly'](),
			'staff-only': m['tierForm.staffOnly'](),
			'attendees-only': m['eventBadges.attendeesOnly']()
		};
		const v = tier.visibility ?? 'public';
		if (labels[v]) return labels[v];
		// An unmapped value: show it readable, as the removed CSS `capitalize` did.
		return v.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
	});

	const purchasableByDisplay = $derived.by(() => {
		const options: Record<string, string> = {
			public: m['tierForm.anyone'](),
			members: m['tierForm.membersOnly'](),
			invited: m['tierForm.invitedOnly'](),
			invited_and_members: m['tierForm.invitedAndMembers'](),
			non_members: m['tierForm.nonMembersOnly']()
		};
		const pb = tier.purchasable_by ?? 'public';
		// Exclusions make a non_members tier narrower than "all non-members": name them.
		const excluded = (tier.excluded_membership_tiers ?? []).map((t) => t.name).filter(Boolean);
		if (pb === 'non_members' && excluded.length > 0) {
			return m['tierForm.nonMembersExcluding']({ tiers: excluded.join(', ') });
		}
		return options[pb] || pb.replace(/_/g, ' ');
	});

	const salesWindowDisplay = $derived.by(() => {
		const start = tier.sales_start_at ? formatDateTime(tier.sales_start_at) : null;
		const end = tier.sales_end_at ? formatDateTime(tier.sales_end_at) : null;
		if (!start && !end) return m['tierCard.salesAlways']();
		if (!start) return m['tierCard.salesUntil']({ date: end ?? '' });
		if (!end) return m['tierCard.salesFrom']({ date: start });
		return `${start} - ${end}`;
	});

	const seatAssignmentDisplay = $derived.by(() => {
		const modes: Record<string, string> = {
			none: m['tierCard.seatAssignment.none'](),
			best_available: m['tierCard.seatAssignment.bestAvailable'](),
			user_choice: m['tierCard.seatAssignment.userChoice']()
		};
		return modes[tier.seat_assignment_mode] || modes.none;
	});

	const maxTicketsDisplay = $derived.by(() => {
		if (tier.max_tickets_per_user === null || tier.max_tickets_per_user === undefined) {
			return m['tierCard.maxTickets.inherit']();
		}
		return String(tier.max_tickets_per_user);
	});
</script>

{#snippet badges()}
	{#if tier.name === 'General Admission'}
		<StatusBadge tone="info" size="sm" label={m['tierCard.default']()} />
	{/if}
	{#if isGroupTier}
		<StatusBadge
			tone="neutral"
			size="sm"
			data-testid="tier-group-size"
			label={m['groupTickets.admin.groupsOf']({ size: groupSize })}
		/>
	{/if}
	{#if tier.sales_paused}
		<StatusBadge tone="warning" size="sm" label={m['tierCard.salesPaused']()} />
	{/if}
	{#if overCapacity}
		<StatusBadge tone="warning" size="sm" label={m['tierCard.overEventCapacity']()} />
	{/if}
{/snippet}

{#snippet meta()}
	<!-- Tier details. The price is ALSO promoted to the card's display number
	     above, but it keeps its labelled `<dt>` row here: this is an organizer's
	     config summary, where every configured field is expected to be readable
	     as a labelled pair, and dropping the label orphaned `tierCard.price` /
	     `tierCard.type`. The display number is the emphasis; the grid is the
	     record. -->
	<dl class="grid grid-cols-2 gap-x-6 gap-y-3 text-sm">
		<!-- Price & Type -->
		<div>
			<dt class="text-muted-foreground">{m['tierCard.price']()}</dt>
			<dd class="font-bold">{priceDisplay}</dd>
		</div>
		<div>
			<dt class="text-muted-foreground">{m['tierCard.type']()}</dt>
			<dd class="font-bold">{priceTypeDisplay}</dd>
		</div>

		<!-- Payment Method -->
		<div>
			<dt class="text-muted-foreground">{m['tierCard.paymentMethod']()}</dt>
			<dd class="font-bold">{paymentMethodDisplay}</dd>
		</div>

		<!-- Quantity -->
		<div>
			<dt class="text-muted-foreground">{m['tierCard.quantity']()}</dt>
			<dd class="font-bold">
				{quantityDisplay}
				{#if groupsLeft !== null}
					<span class="mt-0.5 block text-xs font-normal text-muted-foreground">
						{m['groupTickets.buy.groupsLeft']({ count: groupsLeft })}
					</span>
				{/if}
				<!-- Inside the <dd>: a <dl> group may only hold dt/dd. -->
				{#if overCapacity}
					<span
						class="mt-0.5 block text-xs font-normal text-highlight-foreground dark:text-highlight"
						data-testid="tier-over-capacity"
					>
						{m['tierCard.overEventCapacityNote']({ capacity: String(eventCapacity) })}
					</span>
				{/if}
			</dd>
		</div>

		<!-- Sold elsewhere (per connected platform, from external_sales) -->
		{#if tier.external_sales && tier.external_sales.length > 0}
			<div>
				<dt class="text-muted-foreground">{m['tierCard.soldElsewhere']()}</dt>
				<dd class="font-bold">
					{tier.external_sales
						.map((s) =>
							m['tierCard.soldOn']({ platform: platformName(s.provider), count: s.quantity_sold })
						)
						.join(', ')}
				</dd>
			</div>
		{/if}

		<!-- Visibility -->
		<div>
			<dt class="text-muted-foreground">{m['tierCard.visibility']()}</dt>
			<dd class="font-bold">{visibilityDisplay}</dd>
		</div>

		<!-- Available To -->
		<div>
			<dt class="text-muted-foreground">{m['tierCard.availableTo']()}</dt>
			<dd class="font-bold">{purchasableByDisplay}</dd>
		</div>

		<!-- Sales Window (full width) -->
		<div class="col-span-2">
			<dt class="text-muted-foreground">{m['tierCard.salesWindow']()}</dt>
			<dd class="font-bold">{salesWindowDisplay}</dd>
		</div>

		<!-- Seat Assignment -->
		<div>
			<dt class="text-muted-foreground">
				<span class="flex items-center gap-1">
					<Armchair class="h-3 w-3" aria-hidden="true" />
					{m['tierCard.seatAssignment.label']()}
				</span>
			</dt>
			<dd class="font-bold">{seatAssignmentDisplay}</dd>
		</div>

		<!-- Max Tickets Per User -->
		<div>
			<dt class="text-muted-foreground">
				{m['tierCard.maxTicketsPerUser']()}
			</dt>
			<dd class="font-bold">{maxTicketsDisplay}</dd>
		</div>

		<!-- Venue/Sector (if configured) -->
		{#if tier.venue || tier.sector}
			<div class="col-span-2">
				<dt class="text-muted-foreground">
					<span class="flex items-center gap-1">
						<Building2 class="h-3 w-3" aria-hidden="true" />
						{m['tierCard.venueAndSector']()}
					</span>
				</dt>
				<dd class="flex flex-wrap items-center gap-2 font-bold">
					{#if tier.venue}
						<span class="flex items-center gap-1">
							<Building2 class="h-4 w-4 text-primary" aria-hidden="true" />
							{tier.venue.name}
						</span>
					{/if}
					{#if tier.venue && tier.sector}
						<span class="text-muted-foreground">/</span>
					{/if}
					{#if tier.sector}
						<span class="flex items-center gap-1">
							<LayoutGrid class="h-4 w-4 text-primary" aria-hidden="true" />
							{tier.sector.name}
							{#if tier.sector.code}
								<span class="text-xs font-normal text-muted-foreground">({tier.sector.code})</span>
							{/if}
						</span>
					{/if}
				</dd>
			</div>
		{/if}
	</dl>

	<!-- Manual Payment Instructions -->
	{#if tier.manual_payment_instructions}
		<div class="mt-3 rounded-md border border-border bg-muted/50 p-2">
			<p class="text-xs font-bold text-muted-foreground">
				{m['tierCard.paymentInstructions']()}
			</p>
			<MarkdownContent content={tier.manual_payment_instructions} class="mt-1 text-sm" />
		</div>
	{/if}
{/snippet}

{#snippet actions()}
	<!-- Row on mobile (the card is a single column there), rail on sm+ -->
	<div class="flex flex-row items-center gap-1 sm:flex-col">
		{#if onMoveUp || onMoveDown}
			<div class="flex flex-row sm:flex-col">
				<Button
					variant="ghost"
					size="icon"
					class="h-7 w-7"
					onclick={onMoveUp}
					disabled={!onMoveUp}
					aria-label={m['tierCard.moveUp']({ name: tier.name })}
				>
					<ChevronUp class="h-4 w-4" />
				</Button>
				<Button
					variant="ghost"
					size="icon"
					class="h-7 w-7"
					onclick={onMoveDown}
					disabled={!onMoveDown}
					aria-label={m['tierCard.moveDown']({ name: tier.name })}
				>
					<ChevronDown class="h-4 w-4" />
				</Button>
			</div>
		{/if}
		{#if onTogglePause}
			<Button
				variant="ghost"
				size="icon"
				onclick={onTogglePause}
				disabled={pausePending}
				aria-label={tier.sales_paused
					? m['tierCard.resumeSalesFor']({ name: tier.name })
					: m['tierCard.pauseSalesFor']({ name: tier.name })}
				title={tier.sales_paused ? m['tierCard.resumeSales']() : m['tierCard.pauseSales']()}
			>
				{#if tier.sales_paused}
					<Play class="h-4 w-4" />
				{:else}
					<Pause class="h-4 w-4" />
				{/if}
			</Button>
		{/if}
		<Button
			variant="ghost"
			size="icon"
			onclick={onEdit}
			aria-label={m['tierCard.edit']({ name: tier.name })}
		>
			<Edit class="h-4 w-4" />
		</Button>
	</div>
{/snippet}

<PricingCard
	name={tier.name}
	icon={Ticket}
	price={priceDisplay}
	priceNote={priceTypeDisplay}
	{badges}
	{meta}
	{actions}
>
	{#if showOnlineBlockedBanner}
		<ComplianceCallout tone="blocked" testId="tier-online-blocked-banner">
			<p>
				{m['compliance.tier.legacyOnlineBanner']({
					country: countryName(venueCountry) || m['compliance.thisCountry']()
				})}
			</p>
			<!-- The tier name rides along as sr-only text AFTER the visible label, so the
			     accessible name always starts with the visible words (WCAG 2.5.3) in
			     every locale. -->
			<Button variant="outline" size="sm" onclick={onEdit}>
				{m['compliance.tier.changePaymentMethod']()}
				<span class="sr-only">({tier.name})</span>
			</Button>
		</ComplianceCallout>
	{/if}
	<AdminWarningList
		warnings={settingWarnings}
		entityId={tier.id ?? undefined}
		label={m['adminWarnings.listLabelNamed']({ name: tier.name })}
		testId="tier-card-warnings"
	/>
	{#if tier.description}
		<MarkdownContent content={tier.description} class="text-sm text-muted-foreground" />
	{/if}
</PricingCard>
