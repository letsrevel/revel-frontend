<script lang="ts">
	import * as m from '$lib/paraglide/messages.js';
	import { Input } from '$lib/components/ui/input';
	import { Label } from '$lib/components/ui/label';
	import { TriangleAlert } from '@lucide/svelte';
	import { exceedsEventCapacity } from './event-capacity';
	import TierFormExcludedTiersSection from './TierFormExcludedTiersSection.svelte';
	import { extractFieldErrors } from '$lib/utils/errors';
	import { allowsMembershipRestrictions, excludedTiersError } from './tier-membership-links';
	import AdminWarningList from '$lib/components/admin-warnings/AdminWarningList.svelte';
	import { compactWarnings, withFix } from '$lib/utils/admin-warnings/types';
	import { tierPublicButRestricted } from '$lib/utils/admin-warnings/tier';
	import type { MembershipTierSchema, PurchasableBy } from '$lib/api/generated/types.gen';

	interface Props {
		totalQuantity: string;
		salesStartAt: string;
		salesEndAt: string;
		salesStartReadback: string;
		salesEndReadback: string;
		visibility: 'public' | 'private' | 'members-only' | 'staff-only';
		purchasableBy: PurchasableBy;
		restrictVisibilityToLinkedInvitations: boolean;
		restrictPurchaseToLinkedInvitations: boolean;
		restrictedToMembershipTiersIds: string[];
		/** `non_members` only: exclude just members of these tiers (empty = all active members). */
		excludedMembershipTiersIds: string[];
		/** The last save error; its exclusion-list message is shown next to the picker. */
		saveError?: unknown;
		membershipTiers: MembershipTierSchema[];
		membershipTiersStatus?: 'ready' | 'loading' | 'error';
		/** Exclusions already stored on the tier being edited (names for ids no longer listed). */
		knownExcludedTiers?: MembershipTierSchema[];
		/** Organizer kill switch: hides the tier from checkout until resumed, sales window untouched. */
		salesPaused: boolean;
		/** Effective event capacity (null = uncapped). */
		eventCapacity?: number | null;
		/** A day-membership grant is set: member-only audiences are illegal, so their options are disabled. */
		grantsMembership?: boolean;
		isPending: boolean;
		/** Saved tier id; unset for a new tier (no dismiss button on its hints). */
		tierId?: string;
	}

	let {
		totalQuantity = $bindable(),
		salesStartAt = $bindable(),
		salesEndAt = $bindable(),
		salesStartReadback,
		salesEndReadback,
		visibility = $bindable(),
		purchasableBy = $bindable(),
		restrictVisibilityToLinkedInvitations = $bindable(),
		restrictPurchaseToLinkedInvitations = $bindable(),
		restrictedToMembershipTiersIds = $bindable(),
		excludedMembershipTiersIds = $bindable(),
		saveError = null,
		membershipTiers,
		membershipTiersStatus = 'ready',
		knownExcludedTiers = [],
		salesPaused = $bindable(),
		eventCapacity = null,
		grantsMembership = false,
		isPending,
		tierId
	}: Props = $props();

	// Parsed exactly as TierForm saves it (`parseInt`), so the warning describes
	// the value that will be stored. Empty = unlimited (NaN), which never warns.
	const parsedQuantity = $derived(parseInt(String(totalQuantity ?? '')));
	const overCapacity = $derived(exceedsEventCapacity(parsedQuantity, eventCapacity));
	// A backend error on total_quantity (e.g. not a multiple of the group size, #1770) shows
	// in TierFormGroupSection as #total-quantity-error; the input points to it (WCAG 3.3.1).
	const quantityInvalid = $derived(
		extractFieldErrors(saveError).some((e) => e.field === 'total_quantity')
	);
	const quantityDescribedBy = $derived(
		[
			'total-quantity-hint',
			overCapacity ? 'total-quantity-capacity-warning' : '',
			quantityInvalid ? 'total-quantity-error' : ''
		]
			.filter(Boolean)
			.join(' ')
	);

	// Backend rule: a non-members tier cannot be members-only visible. Disable whichever
	// option would create the conflict and say why (hint below the purchasable-by select).
	const nonMembersVisibilityConflict = $derived(
		purchasableBy === 'non_members' || visibility === 'members-only'
	);
	const describedByIds = $derived(
		[
			purchasableBy !== 'public' ? 'purchasable-by-staff-hint' : '',
			nonMembersVisibilityConflict ? 'purchasable-by-conflict-hint' : '',
			grantsMembership ? 'purchasable-by-grants-hint' : ''
		]
			.filter(Boolean)
			.join(' ')
	);

	// Admin setting warning (#1314, D3). The text says to hide the tier: link the visibility select.
	const audienceWarnings = $derived(
		compactWarnings([
			(() => {
				const d3 = tierPublicButRestricted({ visibility, purchasable_by: purchasableBy });
				return d3 && withFix(d3, 'visibility', () => m['adminWarnings.fixVisibility']());
			})()
		])
	);

	// Restrictions only exist under members / invited_and_members; drop a stale selection
	// when the audience changes (TierForm then sends [] so the backend clears the links).
	$effect(() => {
		if (!allowsMembershipRestrictions(purchasableBy) && restrictedToMembershipTiersIds.length > 0) {
			restrictedToMembershipTiersIds = [];
		}
	});

	// Exclusions only exist under non_members; drop a stale selection otherwise
	// (TierForm then sends [] on update so the backend clears the stored list).
	$effect(() => {
		if (purchasableBy !== 'non_members' && excludedMembershipTiersIds.length > 0) {
			excludedMembershipTiersIds = [];
		}
	});
</script>

<!-- Total Quantity -->
<div>
	<Label for="total-quantity">{m['tierForm.totalTickets']()}</Label>
	<Input
		id="total-quantity"
		type="number"
		min="1"
		bind:value={totalQuantity}
		placeholder={m['tierForm.unlimitedPlaceholder']()}
		disabled={isPending}
		aria-invalid={quantityInvalid || undefined}
		aria-describedby={quantityDescribedBy}
	/>
	<p id="total-quantity-hint" class="mt-1 text-xs text-muted-foreground">
		{m['tierForm.unlimitedTickets']()}
	</p>
	{#if overCapacity}
		<p
			id="total-quantity-capacity-warning"
			class="mt-1 flex items-start gap-1.5 text-xs text-highlight-foreground dark:text-highlight"
			data-testid="tier-capacity-warning"
		>
			<TriangleAlert class="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
			<span>
				{m['tierForm.overEventCapacity']({
					capacity: String(eventCapacity),
					quantity: String(parsedQuantity)
				})}
			</span>
		</p>
	{/if}
</div>

<!-- Pause sales (kill switch, independent of the sales window) -->
<label class="flex cursor-pointer items-start gap-2">
	<input
		type="checkbox"
		bind:checked={salesPaused}
		disabled={isPending}
		class="mt-0.5 h-4 w-4 rounded border-input text-primary focus:ring-2 focus:ring-primary"
	/>
	<div>
		<span class="text-sm font-medium">{m['tierForm.pauseSales']()}</span>
		<p class="text-xs text-muted-foreground">{m['tierForm.pauseSalesHelp']()}</p>
	</div>
</label>

<!-- Sales Period -->
<div class="grid grid-cols-2 gap-4">
	<div>
		<Label for="sales-start">{m['tierForm.salesStart']()}</Label>
		<Input id="sales-start" type="datetime-local" bind:value={salesStartAt} disabled={isPending} />
		{#if salesStartReadback}
			<p class="mt-1 text-xs text-muted-foreground">
				{m['dateTimePicker.selectedDate']({ value: salesStartReadback })}
			</p>
		{/if}
	</div>
	<div>
		<Label for="sales-end">{m['tierForm.salesEnd']()}</Label>
		<Input id="sales-end" type="datetime-local" bind:value={salesEndAt} disabled={isPending} />
		{#if salesEndReadback}
			<p class="mt-1 text-xs text-muted-foreground">
				{m['dateTimePicker.selectedDate']({ value: salesEndReadback })}
			</p>
		{/if}
	</div>
</div>

<!-- Visibility -->
<div>
	<Label for="visibility">{m['tierForm.visibility']()}</Label>
	<select
		id="visibility"
		bind:value={visibility}
		disabled={isPending}
		class="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm transition-colors focus:border-ring focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2"
	>
		<option value="public">{m['tierForm.public']()}</option>
		<option value="private">{m['tierForm.private']()}</option>
		<option value="members-only" disabled={purchasableBy === 'non_members'}>
			{m['tierForm.membersOnly']()}
		</option>
		<option value="staff-only">{m['tierForm.staffOnly']()}</option>
	</select>

	{#if visibility === 'private'}
		<label class="mt-2 flex cursor-pointer items-start gap-2">
			<input
				type="checkbox"
				bind:checked={restrictVisibilityToLinkedInvitations}
				disabled={isPending}
				class="mt-0.5 h-4 w-4 rounded border-input text-primary focus:ring-2 focus:ring-primary"
			/>
			<div>
				<span class="text-sm font-medium">{m['tierForm.onlyShowLinkedInvitees']()}</span>
				<p class="text-xs text-muted-foreground">
					{m['tierForm.onlyShowLinkedInviteesHelp']()}
				</p>
			</div>
		</label>
	{/if}
</div>

<!-- Purchasable By -->
<div>
	<Label for="purchasable-by">{m['tierForm.whoCanPurchase']()}</Label>
	<select
		id="purchasable-by"
		bind:value={purchasableBy}
		disabled={isPending}
		aria-describedby={describedByIds || undefined}
		class="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm transition-colors focus:border-ring focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2"
	>
		<option value="public">{m['tierForm.anyone']()}</option>
		<option value="members" disabled={grantsMembership}>{m['tierForm.membersOnly']()}</option>
		<option value="invited">{m['tierForm.invitedOnly']()}</option>
		<option value="invited_and_members" disabled={grantsMembership}>
			{m['tierForm.invitedAndMembers']()}
		</option>
		<option value="non_members" disabled={visibility === 'members-only'}>
			{m['tierForm.nonMembersOnly']()}
		</option>
	</select>
	{#if purchasableBy !== 'public'}
		<p id="purchasable-by-staff-hint" class="mt-1 text-xs text-muted-foreground">
			{m['tierForm.limitsSkipStaff']()}
		</p>
	{/if}
	{#if nonMembersVisibilityConflict}
		<p
			id="purchasable-by-conflict-hint"
			class="mt-1 text-xs text-muted-foreground"
			data-testid="purchasable-by-conflict-hint"
		>
			{m['tierForm.nonMembersNeedsVisible']()}
		</p>
	{/if}

	{#if grantsMembership}
		<p
			id="purchasable-by-grants-hint"
			class="mt-1 text-xs text-muted-foreground"
			data-testid="purchasable-by-grants-hint"
		>
			{m['tierForm.grants.audienceLocked']()}
		</p>
	{/if}

	{#if purchasableBy === 'invited' || purchasableBy === 'invited_and_members'}
		<label class="mt-2 flex cursor-pointer items-start gap-2">
			<input
				type="checkbox"
				bind:checked={restrictPurchaseToLinkedInvitations}
				disabled={isPending}
				class="mt-0.5 h-4 w-4 rounded border-input text-primary focus:ring-2 focus:ring-primary"
			/>
			<div>
				<span class="text-sm font-medium">{m['tierForm.onlyAllowPurchaseLinkedInvitees']()}</span>
				<p class="text-xs text-muted-foreground">
					{m['tierForm.onlyAllowPurchaseLinkedInviteesHelp']()}
				</p>
			</div>
		</label>
	{/if}
</div>

<AdminWarningList
	warnings={audienceWarnings}
	entityId={tierId}
	fallbackFocusId="visibility"
	testId="tier-audience-warnings"
/>

<!-- Excluded membership tiers (non_members only) -->
{#if purchasableBy === 'non_members'}
	<TierFormExcludedTiersSection
		{membershipTiers}
		status={membershipTiersStatus}
		{knownExcludedTiers}
		bind:selectedIds={excludedMembershipTiersIds}
		error={excludedTiersError(extractFieldErrors(saveError))}
		{isPending}
	/>
{/if}

<!-- Restricted to Membership Tiers -->
{#if (purchasableBy === 'members' || purchasableBy === 'invited_and_members') && membershipTiers.length > 0}
	<div>
		<Label for="restricted-tiers">{m['tierForm.restrictToMembershipTiers']()}</Label>
		<p class="mb-2 text-xs text-muted-foreground">
			{m['tierForm.restrictToMembershipTiersHelp']()}
		</p>
		<div class="space-y-2 rounded-md border border-input bg-background p-3">
			{#each membershipTiers as tier (tier.id ?? tier.name)}
				{#if tier.id}
					<label class="flex cursor-pointer items-start gap-2">
						<input
							type="checkbox"
							checked={restrictedToMembershipTiersIds.includes(tier.id)}
							onchange={(e) => {
								const checked = e.currentTarget.checked;
								if (checked && tier.id && !restrictedToMembershipTiersIds.includes(tier.id)) {
									restrictedToMembershipTiersIds = [...restrictedToMembershipTiersIds, tier.id];
								} else if (!checked && tier.id) {
									restrictedToMembershipTiersIds = restrictedToMembershipTiersIds.filter(
										(id) => id !== tier.id
									);
								}
							}}
							disabled={isPending}
							class="mt-0.5 h-4 w-4 rounded border-input text-primary focus:ring-2 focus:ring-primary"
						/>
						<div class="flex-1">
							<span class="text-sm font-medium">{tier.name}</span>
							{#if tier.description}
								<p class="text-xs text-muted-foreground">{tier.description}</p>
							{/if}
						</div>
					</label>
				{/if}
			{/each}
		</div>
	</div>
{/if}
