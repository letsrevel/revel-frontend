<script lang="ts">
	import * as m from '$lib/paraglide/messages.js';
	import { createQuery } from '@tanstack/svelte-query';
	import { organizationadminsubscriptionsListOrganizationPlans } from '$lib/api/generated/sdk.gen';
	import type {
		OrganizationAdminDetailSchema,
		PlanSchema,
		OrganizationMemberSchema,
		MembershipRecordSchema,
		RecordSubscriptionCreateSchema,
		SubscriptionCreateSchema
	} from '$lib/api/generated/types.gen';
	import { authStore } from '$lib/stores/auth.svelte';
	import { Dialog, DialogContent, DialogHeader, DialogTitle } from '$lib/components/ui/dialog';
	import { Button } from '$lib/components/ui/button';
	import { Label } from '$lib/components/ui/label';
	import { Input } from '$lib/components/ui/input';
	import { Checkbox } from '$lib/components/ui/checkbox';
	import { Textarea } from '$lib/components/ui/textarea';
	import { Loader2 } from '@lucide/svelte';
	import MemberCombobox from './MemberCombobox.svelte';
	import { currencyOptions } from '$lib/utils/currencies';
	import { formatPlanPrice } from '$lib/utils/subscriptions';
	import { groupPlansByTier } from '$lib/utils/plan-change';
	import { getUserDisplayName } from '$lib/utils/user-display';
	import DateTimePicker from '$lib/components/forms/DateTimePicker.svelte';

	interface Props {
		organization: OrganizationAdminDetailSchema;
		open: boolean;
		onClose: () => void;
		onSubmit: (payload: SubscriptionCreateSchema) => void;
		isSubmitting?: boolean;
		/**
		 * The backend's refusal of the last submit (e.g. a future payment date, or a
		 * backdated payment whose period has already lapsed). Shown in the form so the
		 * value can be corrected without the dialog closing.
		 */
		submitError?: string | null;
		/**
		 * Opened from one member's sheet: the member is fixed, so the picker is
		 * replaced by their name and cannot be changed.
		 */
		fixedMember?: OrganizationMemberSchema | null;
		/**
		 * Account-less register entry: the entry is fixed, only offline plans of its
		 * tier are offered, and the submit goes to `onSubmitRecord`.
		 */
		fixedRecord?: MembershipRecordSchema | null;
		onSubmitRecord?: (payload: RecordSubscriptionCreateSchema) => void;
	}

	const {
		organization,
		open,
		onClose,
		onSubmit,
		isSubmitting = false,
		submitError = null,
		fixedMember = null,
		fixedRecord = null,
		onSubmitRecord
	}: Props = $props();
	const accessToken = $derived(authStore.accessToken);

	let pickedMember = $state<OrganizationMemberSchema | null>(null);
	const selectedMember = $derived(fixedMember ?? pickedMember);
	const fixedName = $derived(
		fixedMember ? getUserDisplayName(fixedMember.user, m['manageMemberModal.unknownUser']()) : ''
	);
	let planId = $state<string>('');
	let recordInitial = $state(false);
	let amount = $state('0.00');
	let currency = $state<string>('EUR');
	let notes = $state('');
	let occurredAt = $state('');
	let errors = $state<{ user?: string; plan?: string }>({});

	const plansQuery = createQuery(() => ({
		queryKey: ['organization', organization.slug, 'plans', { is_active: true }],
		queryFn: async () => {
			const res = await organizationadminsubscriptionsListOrganizationPlans({
				path: { slug: organization.slug },
				query: { is_active: true },
				headers: { Authorization: `Bearer ${accessToken}` }
			});
			if (res.error) throw new Error('Failed to load plans');
			return res.data as PlanSchema[];
		},
		enabled: open && !!accessToken
	}));

	// Online plans are excluded: the backend refuses staff-created subscriptions on them,
	// because only the member themselves can approve the payment.
	const selectablePlans = $derived(
		fixedRecord
			? (plansQuery.data ?? []).filter(
					(p) => p.payment_method === 'offline' && p.tier_id === fixedRecord.tier_id
				)
			: (plansQuery.data ?? []).filter((p) => p.payment_method !== 'online')
	);
	const recordName = $derived(fixedRecord ? fixedRecord.full_name || fixedRecord.email || '' : '');
	// Derived from the UNfiltered list on purpose — the hint explains why online
	// plans are missing, so it must key off their existence, not their absence.
	const hasOnlinePlans = $derived(
		(plansQuery.data ?? []).some((p) => p.payment_method === 'online')
	);

	// An offline plan without a recorded first payment holds the person as an
	// awaiting-payment member; they only become a member once that payment is recorded.
	const selectedPlan = $derived(selectablePlans.find((p) => p.id === planId) ?? null);
	const showAwaitingNote = $derived(
		!!selectedMember &&
			!!selectedPlan &&
			selectedPlan.payment_method === 'offline' &&
			!recordInitial
	);
	const memberDisplayName = $derived(
		selectedMember
			? getUserDisplayName(selectedMember.user, m['manageMemberModal.unknownUser']())
			: ''
	);

	// Group plans by tier (preserves backend order: tier asc, plan asc).
	const plansByTier = $derived(groupPlansByTier(selectablePlans));

	// Sync currency to selected plan's currency
	$effect(() => {
		const p = selectablePlans.find((pl) => pl.id === planId);
		if (p) currency = p.currency;
	});

	// Reset on close
	$effect(() => {
		if (!open) {
			pickedMember = null;
			planId = '';
			recordInitial = false;
			amount = '0.00';
			currency = 'EUR';
			notes = '';
			occurredAt = '';
			errors = {};
		}
	});

	function validate(): boolean {
		errors = {};
		if (!fixedRecord && (!selectedMember || !selectedMember.user.id)) {
			errors.user = m['orgAdmin.members.subscriptions.create.errors.userRequired']();
			return false;
		}
		if (!planId) {
			errors.plan = m['orgAdmin.members.subscriptions.create.errors.planRequired']();
			return false;
		}
		return true;
	}

	function handleSubmit(e: Event) {
		e.preventDefault();
		if (!validate()) return;
		if (fixedRecord) {
			const body: RecordSubscriptionCreateSchema = { plan_id: planId };
			if (recordInitial) {
				body.initial_payment_amount = amount;
				body.initial_payment_currency =
					currency as RecordSubscriptionCreateSchema['initial_payment_currency'];
				body.initial_payment_notes = notes;
				if (occurredAt) body.initial_payment_occurred_at = occurredAt;
			}
			onSubmitRecord?.(body);
			return;
		}
		const userId = selectedMember?.user.id;
		if (!userId) return;
		const payload: SubscriptionCreateSchema = {
			user_id: userId,
			plan_id: planId
		};
		if (recordInitial) {
			payload.initial_payment_amount = amount;
			payload.initial_payment_currency =
				currency as SubscriptionCreateSchema['initial_payment_currency'];
			payload.initial_payment_notes = notes;
			// Empty = "now" on the backend, so the field is omitted rather than sent blank.
			if (occurredAt) payload.initial_payment_occurred_at = occurredAt;
		}
		onSubmit(payload);
	}
</script>

<!-- Not dismissible while the create is in flight: an Esc/overlay close would drop the
     backend's answer (and its error) on the floor. -->
<Dialog
	bind:open={
		() => open,
		(v: boolean) => {
			if (!v && !isSubmitting) onClose();
		}
	}
>
	<DialogContent class="max-h-[90vh] overflow-y-auto sm:max-w-md">
		<DialogHeader>
			<DialogTitle>{m['orgAdmin.members.subscriptions.create.title']()}</DialogTitle>
		</DialogHeader>

		<form onsubmit={handleSubmit} class="space-y-4">
			<div class="space-y-1">
				<Label>
					{fixedRecord
						? m['accountlessSubs.entryLabel']()
						: m['orgAdmin.members.subscriptions.create.user']()}
				</Label>
				{#if fixedRecord}
					<p class="text-sm font-medium" data-testid="subscription-fixed-record">{recordName}</p>
				{:else if fixedMember}
					<p class="text-sm font-medium" data-testid="subscription-fixed-member">{fixedName}</p>
				{:else}
					<MemberCombobox
						{organization}
						value={selectedMember}
						onSelect={(member) => (pickedMember = member)}
					/>
				{/if}
				{#if errors.user}<p class="text-sm text-destructive">{errors.user}</p>{/if}
			</div>

			<div class="space-y-1">
				<Label for="sub-plan">{m['orgAdmin.members.subscriptions.create.plan']()}</Label>
				<select
					id="sub-plan"
					bind:value={planId}
					class="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm transition-colors focus:border-ring focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2"
				>
					<option value="" disabled>—</option>
					{#each plansByTier as group (group.tierId)}
						<optgroup label={group.tierName}>
							{#each group.plans as p (p.id)}
								<option value={p.id ?? ''}>{p.name} — {formatPlanPrice(p)}</option>
							{/each}
						</optgroup>
					{/each}
				</select>
				{#if errors.plan}<p class="text-sm text-destructive">{errors.plan}</p>{/if}
				{#if fixedRecord && plansQuery.isSuccess && selectablePlans.length === 0}
					<p class="text-sm text-muted-foreground">{m['accountlessSubs.noPlans']()}</p>
				{/if}
				{#if hasOnlinePlans && !fixedRecord}
					<p class="text-xs text-muted-foreground">
						{m['orgAdmin.members.subscriptions.create.onlineExcluded']()}
					</p>
				{/if}
			</div>

			{#if fixedRecord}
				<p class="text-sm text-muted-foreground" data-testid="subscription-accountless-note">
					{m['accountlessSubs.createNote']()}
				</p>
			{:else if showAwaitingNote}
				<p class="text-sm text-muted-foreground" data-testid="subscription-awaiting-note">
					{m['orgAdmin.members.subscriptions.create.offlineBecomesMember']({
						name: memberDisplayName
					})}
				</p>
			{/if}

			<div class="flex items-center gap-2">
				<Checkbox
					id="sub-initial"
					checked={recordInitial}
					onCheckedChange={(c) => (recordInitial = c === true)}
				/>
				<Label for="sub-initial">
					{m['orgAdmin.members.subscriptions.create.recordInitial']()}
				</Label>
			</div>

			{#if recordInitial}
				<div class="grid grid-cols-2 gap-3">
					<div class="space-y-1">
						<Label for="sub-amt">{m['orgAdmin.members.subscriptions.create.amount']()}</Label>
						<Input id="sub-amt" type="number" min="0" step="0.01" bind:value={amount} />
					</div>
					<div class="space-y-1">
						<Label for="sub-cur">{m['orgAdmin.members.subscriptions.create.currency']()}</Label>
						<select
							id="sub-cur"
							bind:value={currency}
							class="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm transition-colors focus:border-ring focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2"
						>
							{#each currencyOptions() as opt (opt.value)}
								<option value={opt.value}>{opt.label}</option>
							{/each}
						</select>
					</div>
				</div>
				<div class="space-y-1">
					<DateTimePicker
						id="sub-occurred"
						bind:value={occurredAt}
						describedBy="sub-occurred-hint"
						label={m['orgAdmin.members.subscriptions.create.occurredAt']()}
					/>
					<p id="sub-occurred-hint" class="text-xs text-muted-foreground">
						{m['orgAdmin.members.subscriptions.create.occurredAtHint']()}
					</p>
				</div>
				<div class="space-y-1">
					<Label for="sub-notes">{m['orgAdmin.members.subscriptions.create.notes']()}</Label>
					<Textarea id="sub-notes" bind:value={notes} rows={2} />
				</div>
			{/if}

			{#if submitError}
				<p role="alert" class="text-sm text-destructive">{submitError}</p>
			{/if}

			<div class="flex flex-wrap justify-end gap-2">
				<Button type="button" variant="outline" onclick={onClose} disabled={isSubmitting}>
					{m['tierForm.cancel']()}
				</Button>
				<Button type="submit" disabled={isSubmitting}>
					{#if isSubmitting}<Loader2 class="mr-2 h-4 w-4 animate-spin" />{/if}
					{m['orgAdmin.members.subscriptions.create.submit']()}
				</Button>
			</div>
		</form>
	</DialogContent>
</Dialog>
