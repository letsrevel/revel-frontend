<script lang="ts">
	import {
		createStandardTiersLoader,
		createInviteMemberMutation
	} from '$lib/components/tickets/ticket-member-admin.svelte';
	import type { PageData } from './$types';
	import { page } from '$app/stores';
	import { goto, invalidateAll } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { createMutation, useQueryClient } from '@tanstack/svelte-query';
	import { toast } from 'svelte-sonner';
	import {
		eventadminrsvpsUpdateRsvp,
		eventadminrsvpsDeleteRsvp,
		eventadminrsvpsCreateRsvp,
		eventadminticketsExportAttendees
	} from '$lib/api';
	import { authStore } from '$lib/stores/auth.svelte';
	import { staffViewDisplayName } from '$lib/utils/user-display';
	import {
		blacklistBodyForHolder,
		requestCreateBlacklistEntry
	} from '$lib/utils/blacklist-request';
	import { rsvpCreateErrorReason } from '$lib/components/attendees/rsvp-create-error';
	import {
		bannedHolderMessage,
		warnBannedHolder
	} from '$lib/components/tickets/banned-holder-warning';
	import { StaffSaveError, toastStaffSaveError } from '$lib/utils/staff-save-error';
	import { extractApiErrorDetail } from '$lib/utils/api-error-detail';
	import { Users, ChevronLeft, ChevronRight, UserPlus } from '@lucide/svelte';
	import { Button } from '$lib/components/ui/button';
	import ConfirmDialog from '$lib/components/common/ConfirmDialog.svelte';
	import ExportButton from '$lib/components/common/ExportButton.svelte';
	import MakeMemberModal from '$lib/components/members/MakeMemberModal.svelte';
	import PageHeader from '$lib/components/common/PageHeader.svelte';
	import EmptyState from '$lib/components/common/EmptyState.svelte';
	import AttendeeStats from '$lib/components/attendees/AttendeeStats.svelte';
	import AttendeeFilters from '$lib/components/attendees/AttendeeFilters.svelte';
	import AttendeeTable from '$lib/components/attendees/AttendeeTable.svelte';
	import AttendeeCardList from '$lib/components/attendees/AttendeeCardList.svelte';
	import { acceptsNewYes } from '$lib/utils/rsvp-availability';
	import EditRsvpDialog from '$lib/components/attendees/EditRsvpDialog.svelte';
	import CreateRsvpDialog from '$lib/components/attendees/CreateRsvpDialog.svelte';
	import StoredCheckboxAnswersDialog from '$lib/components/common/StoredCheckboxAnswersDialog.svelte';
	import { loadRsvpAnswers } from '$lib/utils/stored-checkbox-answers';
	import type {
		BlacklistCreateSchema,
		RsvpDetailSchema,
		StaffRsvpSchema
	} from '$lib/api/generated/types.gen';
	import * as m from '$lib/paraglide/messages.js';

	const { data }: { data: PageData } = $props();

	const organization = $derived($page.data.organization);
	const accessToken = $derived(authStore.accessToken);
	const queryClient = useQueryClient();

	// Filter state
	let searchQuery = $state(data.filters.search || '');
	let searchInput = $state(searchQuery); // For debouncing
	let activeStatusFilters = $state<string[]>(data.filters.status ?? []);

	// Modal states
	let editingRsvp = $state<RsvpDetailSchema | null>(null);
	let showEditModal = $state(false);
	let selectedStatus = $state<'yes' | 'maybe' | 'no'>('yes');
	let selectedNote = $state('');

	// Delete confirmation state
	let deletingRsvp = $state<RsvpDetailSchema | null>(null);
	let showDeleteDialog = $state(false);

	// The RSVP whose stored checkbox answers are open
	let rsvpForAnswers = $state<RsvpDetailSchema | null>(null);

	// Make member modal state
	let showMakeMemberModal = $state(false);
	let userToMakeMember = $state<{ id: string; displayName: string; email?: string } | null>(null);
	const tiersLoader = createStandardTiersLoader({
		getSlug: () => organization.slug,
		getAccessToken: () => accessToken
	});
	const membershipTiers = $derived(tiersLoader.tiers);
	const tiersLoading = $derived(tiersLoader.loading);

	// Blacklist confirmation state
	let rsvpToBlacklist = $state<RsvpDetailSchema | null>(null);
	let showBlacklistDialog = $state(false);

	// Create RSVP (on behalf of a member) modal state
	let showCreateRsvpModal = $state(false);
	const takesNewYes = $derived(acceptsNewYes(data.event));

	// Computed: Has multiple pages
	const hasMultiplePages = $derived(!!data.nextPage || !!data.previousPage);

	// Computed: Stats (always shown)
	const stats = $derived.by(() => {
		const yesCount = data.rsvps.filter((r) => r.status === 'yes').length;
		const maybeCount = data.rsvps.filter((r) => r.status === 'maybe').length;
		const noCount = data.rsvps.filter((r) => r.status === 'no').length;

		return { yesCount, maybeCount, noCount, total: data.totalCount };
	});

	/** The organization at the start of a change: staff can leave the page before the answer. */
	const startedIn = (): string => data.organization.name;

	/** Report a saved RSVP: the banned warning replaces the success toast. */
	function reportSaved(
		saved: StaffRsvpSchema | undefined,
		organizationName: string | undefined
	): void {
		if (saved?.holder_banned) {
			warnBannedHolder(
				bannedHolderMessage('rsvp', organizationName),
				staffViewDisplayName(saved.user)
			);
		} else {
			toast.success(m['attendeesAdmin.createSuccess']());
		}
	}

	// Update RSVP mutation
	const updateRsvpMutation = createMutation(() => ({
		mutationFn: async ({
			rsvpId,
			status,
			note
		}: {
			rsvpId: string;
			status: 'yes' | 'maybe' | 'no';
			note: string;
		}) => {
			const response = await eventadminrsvpsUpdateRsvp({
				path: { event_id: data.event.id, rsvp_id: rsvpId },
				body: { status, note },
				headers: { Authorization: `Bearer ${accessToken}` }
			});

			if (response.error) {
				throw new StaffSaveError(extractApiErrorDetail(response.error), response.response);
			}

			return response.data;
		},
		onMutate: startedIn,
		onSuccess: (saved, _variables, organizationName) => {
			showEditModal = false;
			editingRsvp = null;
			reportSaved(saved, organizationName);
			// Not a page reload: that would remove a lasting warning.
			invalidateAll();
		},
		onError: (error: Error) => {
			if (toastStaffSaveError(error, m['attendeesAdmin.error_failedToUpdate']())) invalidateAll();
		}
	}));

	// Delete RSVP mutation
	const deleteRsvpMutation = createMutation(() => ({
		mutationFn: async (rsvpId: string) => {
			const response = await eventadminrsvpsDeleteRsvp({
				path: { event_id: data.event.id, rsvp_id: rsvpId },
				headers: { Authorization: `Bearer ${accessToken}` }
			});

			if (response.error) {
				throw new StaffSaveError(extractApiErrorDetail(response.error), response.response);
			}

			return response.data;
		},
		onSuccess: () => {
			showDeleteDialog = false;
			deletingRsvp = null;
			toast.success(m['attendeesAdmin.deleteSuccess']());
			invalidateAll();
		},
		onError: (error: Error) => {
			if (toastStaffSaveError(error, m['attendeesAdmin.error_failedToDelete']())) invalidateAll();
		}
	}));

	// Invite-as-member mutation (shared with the tickets page)
	const addMemberMutation = createInviteMemberMutation({
		getSlug: () => organization.slug,
		getAccessToken: () => accessToken,
		getName: () => userToMakeMember?.displayName || '',
		onDone: () => {
			showMakeMemberModal = false;
			userToMakeMember = null;
		}
	});

	// Blacklist user mutation
	const blacklistMutation = createMutation(() => ({
		mutationFn: async (body: BlacklistCreateSchema) => {
			return requestCreateBlacklistEntry({
				slug: organization.slug,
				accessToken,
				body,
				fallbackMessage: m['attendeesAdmin.blacklistError']()
			});
		},
		onSuccess: () => {
			const userName = rsvpToBlacklist ? staffViewDisplayName(rsvpToBlacklist.user) : '';
			showBlacklistDialog = false;
			rsvpToBlacklist = null;
			toast.success(m['attendeesAdmin.blacklistSuccess']({ name: userName }));
			invalidateAll();
			// Blacklisting revokes org membership, which cancels the user's subscription
			// and stops Stripe billing server-side. `invalidateAll()` only reruns load
			// functions, so the org admin's cached subscription list + revenue metrics
			// would otherwise still show them as an active payer.
			queryClient.invalidateQueries({
				queryKey: ['organization', organization.slug, 'subscriptions']
			});
		},
		onError: (error: Error) => {
			toast.error(error.message);
		}
	}));

	// Create RSVP on behalf of a member mutation
	const createRsvpMutation = createMutation(() => ({
		mutationFn: async ({
			userId,
			status,
			note
		}: {
			userId: string;
			status: 'yes' | 'maybe' | 'no';
			note: string;
		}) => {
			const response = await eventadminrsvpsCreateRsvp({
				path: { event_id: data.event.id },
				body: { user_id: userId, status, note },
				headers: { Authorization: `Bearer ${accessToken}` }
			});

			if (response.error) {
				throw new StaffSaveError(rsvpCreateErrorReason(response.error), response.response);
			}

			return response.data;
		},
		onMutate: startedIn,
		onSuccess: (saved, _variables, organizationName) => {
			showCreateRsvpModal = false;
			reportSaved(saved, organizationName);
			invalidateAll();
		},
		onError: (error: Error) => {
			if (toastStaffSaveError(error, m['attendeesAdmin.createError']())) invalidateAll();
		}
	}));

	/**
	 * Handle create RSVP submit
	 */
	function handleCreateRsvp(userId: string, status: 'yes' | 'maybe' | 'no', note: string) {
		createRsvpMutation.mutate({ userId, status, note });
	}

	/**
	 * Open make member modal
	 */
	async function openMakeMemberModal(rsvp: RsvpDetailSchema) {
		const user = rsvp.user;
		if (!user?.id) {
			toast.error(m['attendeesAdmin.userIdNotAvailable']());
			return;
		}

		// Check if already a member
		if (rsvp.membership) {
			toast.info(m['makeMemberAction.alreadyMember']());
			return;
		}

		// Set user info
		userToMakeMember = {
			id: user.id,
			displayName: staffViewDisplayName(user),
			email: user.email ?? undefined
		};

		await tiersLoader.ensureLoaded();

		showMakeMemberModal = true;
	}

	/**
	 * Handle make member confirm
	 */
	function handleMakeMemberConfirm(userId: string, tierId: string) {
		addMemberMutation.mutate({ userId, tierId });
	}

	/**
	 * Open blacklist confirmation dialog
	 */
	function openBlacklistDialog(rsvp: RsvpDetailSchema) {
		if (!blacklistBodyForHolder(rsvp.user)) {
			toast.error(m['attendeesAdmin.userIdNotAvailable']());
			return;
		}
		rsvpToBlacklist = rsvp;
		showBlacklistDialog = true;
	}

	/**
	 * Confirm blacklist
	 */
	function confirmBlacklist() {
		const body = blacklistBodyForHolder(rsvpToBlacklist?.user);
		if (body) blacklistMutation.mutate(body);
	}

	/**
	 * Cancel blacklist
	 */
	function cancelBlacklist() {
		showBlacklistDialog = false;
		rsvpToBlacklist = null;
	}

	/**
	 * Apply filters and navigate to update URL
	 */
	function applyFilters() {
		// eslint-disable-next-line svelte/prefer-svelte-reactivity -- not reactive state: local URL builder, mutated synchronously then discarded via goto()
		const params = new URLSearchParams();

		if (searchQuery) params.set('search', searchQuery);
		if (activeStatusFilters.length) params.set('status', activeStatusFilters.join(','));

		// eslint-disable-next-line svelte/no-navigation-without-resolve -- same-route query-only update; the relative "?"+params string preserves the current pathname (resolve() cannot express search params)
		goto(`?${params.toString()}`, { replaceState: true, keepFocus: true });
	}

	/**
	 * Handle search input with debounce
	 */
	function handleSearch(value: string) {
		// SearchInput debounces internally, so apply filters immediately.
		searchInput = value;
		searchQuery = value;
		applyFilters();
	}

	/**
	 * Filter by status
	 */
	function filterByStatus(status: string | null) {
		if (status === null) {
			activeStatusFilters = [];
		} else if (activeStatusFilters.includes(status)) {
			activeStatusFilters = activeStatusFilters.filter((s) => s !== status);
		} else {
			activeStatusFilters = [...activeStatusFilters, status];
		}
		applyFilters();
	}

	/**
	 * Navigate to page
	 */
	function goToPage(page: number) {
		// eslint-disable-next-line svelte/prefer-svelte-reactivity -- not reactive state: local URL builder, mutated synchronously then discarded via goto()
		const params = new URLSearchParams(window.location.search);
		params.set('page', page.toString());
		// eslint-disable-next-line svelte/no-navigation-without-resolve -- same-route query-only update; the relative "?"+params string preserves the current pathname (resolve() cannot express search params)
		goto(`?${params.toString()}`, { keepFocus: true });
	}

	/**
	 * Open edit modal
	 */
	function openEditModal(rsvp: RsvpDetailSchema) {
		editingRsvp = rsvp;
		selectedStatus = rsvp.status;
		selectedNote = rsvp.note ?? '';
		showEditModal = true;
	}

	/**
	 * Close edit modal
	 */
	function closeEditModal() {
		showEditModal = false;
		editingRsvp = null;
	}

	/**
	 * Submit RSVP update
	 */
	function submitRsvpUpdate() {
		if (!editingRsvp) return;

		updateRsvpMutation.mutate({
			rsvpId: editingRsvp.id,
			status: selectedStatus,
			note: selectedNote
		});
	}

	/**
	 * Open delete dialog
	 */
	function openDeleteDialog(rsvp: RsvpDetailSchema) {
		deletingRsvp = rsvp;
		showDeleteDialog = true;
	}

	/**
	 * Confirm delete
	 */
	function confirmDelete() {
		if (!deletingRsvp) return;
		deleteRsvpMutation.mutate(deletingRsvp.id);
	}

	/**
	 * Cancel delete
	 */
	function cancelDelete() {
		showDeleteDialog = false;
		deletingRsvp = null;
	}

	async function handleExportAttendees(): Promise<string> {
		const response = await eventadminticketsExportAttendees({
			path: { event_id: data.event.id },
			headers: { Authorization: `Bearer ${accessToken}` }
		});
		if (response.error || !response.data?.id) {
			throw new Error('Export failed');
		}
		return response.data.id;
	}
</script>

<svelte:head>
	<title
		>{m['attendeesAdmin.headTitle']({ eventName: data.event.name })} | {organization.name} | Revel</title
	>
	<meta
		name="description"
		content={m['attendeesAdmin.headDescription']({ eventName: data.event.name })}
	/>
	<meta name="robots" content="noindex, nofollow" />
</svelte:head>

<div class="space-y-6">
	<!-- Header -->
	<div>
		<a
			href={resolve('/(auth)/org/[slug]/admin/events', { slug: organization.slug })}
			class="mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
		>
			<ChevronLeft class="h-4 w-4" aria-hidden="true" />
			{m['attendeesAdmin.backToEvents']()}
		</a>
		{#snippet headerActions()}
			<!-- The backend refuses every new RSVP on a cancelled or finished event (#1597). -->
			{#if takesNewYes}
				<Button variant="outline" size="sm" onclick={() => (showCreateRsvpModal = true)}>
					<UserPlus class="h-4 w-4" aria-hidden="true" />
					{m['attendeesAdmin.createButton']()}
				</Button>
			{/if}
			<a
				href={resolve('/(auth)/org/[slug]/admin/events/[event_id]/edit', {
					slug: organization.slug,
					event_id: data.event.id
				})}
				class="inline-flex items-center gap-2 rounded-md border border-input bg-background px-3 py-2 text-sm font-medium transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
			>
				{m['eventEditor.editEvent']()}
			</a>
			{#if data.event.waitlist_open}
				<a
					href={resolve('/(auth)/org/[slug]/admin/events/[event_id]/waitlist', {
						slug: organization.slug,
						event_id: data.event.id
					})}
					class="inline-flex items-center gap-2 rounded-md border border-input bg-background px-3 py-2 text-sm font-medium transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
				>
					{m['eventActionSidebar.manageWaitlist']()}
				</a>
			{/if}
			<ExportButton
				label={m['exportButton.exportAttendees']()}
				onExport={handleExportAttendees}
				{accessToken}
			/>
		{/snippet}
		<PageHeader
			volume="studio"
			kicker={organization.name}
			title={m['attendeesAdmin.pageTitle']()}
			subtitle={data.event.name}
			actions={headerActions}
		/>
	</div>

	<!-- Stats (always shown) -->
	<AttendeeStats {stats} totalCount={data.totalCount} {hasMultiplePages} />

	<!-- Filters & Search -->
	<AttendeeFilters
		{searchInput}
		{activeStatusFilters}
		totalCount={data.totalCount}
		onSearch={handleSearch}
		onStatusFilter={filterByStatus}
	/>

	<!-- Attendees list -->
	{#if data.rsvps.length === 0}
		<EmptyState
			icon={Users}
			title={m['attendeesAdmin.noRsvpsHeading']()}
			body={activeStatusFilters.length || searchQuery
				? m['attendeesAdmin.noRsvpsFiltered']()
				: m['attendeesAdmin.noRsvpsEmpty']()}
			level={2}
		/>
	{:else}
		<AttendeeTable
			rsvps={data.rsvps}
			addMemberPending={addMemberMutation.isPending}
			{tiersLoading}
			onMakeMember={openMakeMemberModal}
			onEdit={openEditModal}
			onDelete={openDeleteDialog}
			onBlacklist={openBlacklistDialog}
			onShowAnswers={(rsvp) => (rsvpForAnswers = rsvp)}
		/>

		<AttendeeCardList
			rsvps={data.rsvps}
			addMemberPending={addMemberMutation.isPending}
			{tiersLoading}
			onMakeMember={openMakeMemberModal}
			onEdit={openEditModal}
			onDelete={openDeleteDialog}
			onBlacklist={openBlacklistDialog}
			onShowAnswers={(rsvp) => (rsvpForAnswers = rsvp)}
		/>

		<!-- Pagination -->
		{#if data.previousPage || data.nextPage}
			<div class="flex items-center justify-between border-t border-border pt-4">
				<div class="text-sm text-muted-foreground">
					{m['attendeesAdmin.paginationShowing']({
						from: (data.currentPage - 1) * data.pageSize + 1,
						to: Math.min(data.currentPage * data.pageSize, data.totalCount),
						total: data.totalCount
					})}
				</div>
				<div class="flex gap-2">
					<Button
						variant="outline"
						size="sm"
						disabled={!data.previousPage}
						onclick={() => goToPage(data.currentPage - 1)}
					>
						<ChevronLeft class="h-4 w-4" aria-hidden="true" />
						{m['attendeesAdmin.paginationPrevious']()}
					</Button>
					<Button
						variant="outline"
						size="sm"
						disabled={!data.nextPage}
						onclick={() => goToPage(data.currentPage + 1)}
					>
						{m['attendeesAdmin.paginationNext']()}
						<ChevronRight class="h-4 w-4" aria-hidden="true" />
					</Button>
				</div>
			</div>
		{/if}
	{/if}
</div>

<!-- Edit RSVP Modal -->
<EditRsvpDialog
	bind:open={showEditModal}
	rsvp={editingRsvp}
	bind:selectedStatus
	bind:selectedNote
	isPending={updateRsvpMutation.isPending}
	allowYes={takesNewYes}
	onSubmit={submitRsvpUpdate}
	onCancel={closeEditModal}
/>

<!-- Stored checkbox answers (read-only) -->
{#if rsvpForAnswers}
	{@const rsvpId = rsvpForAnswers.id}
	<StoredCheckboxAnswersDialog
		name={staffViewDisplayName(rsvpForAnswers.user)}
		queryKey={['event-admin', data.event.id, 'rsvp-checkbox-answers', rsvpId]}
		load={() => loadRsvpAnswers({ eventId: data.event.id, id: rsvpId, accessToken })}
		onClose={() => (rsvpForAnswers = null)}
	/>
{/if}

<!-- Delete Confirmation Dialog -->
<ConfirmDialog
	isOpen={showDeleteDialog}
	title={m['attendeesAdmin.deleteDialogTitle']()}
	message={deletingRsvp
		? m['attendeesAdmin.deleteDialogMessage']({ name: staffViewDisplayName(deletingRsvp.user) })
		: ''}
	confirmText={m['attendeesAdmin.deleteDialogConfirm']()}
	cancelText={m['attendeesAdmin.deleteDialogCancel']()}
	variant="danger"
	onConfirm={confirmDelete}
	onCancel={cancelDelete}
/>

<!-- Make Member Modal -->
<MakeMemberModal
	user={userToMakeMember}
	tiers={membershipTiers}
	open={showMakeMemberModal}
	onClose={() => {
		showMakeMemberModal = false;
		userToMakeMember = null;
	}}
	onConfirm={handleMakeMemberConfirm}
	isProcessing={addMemberMutation.isPending}
/>

<!-- Create RSVP (on behalf of a member) Modal -->
<CreateRsvpDialog
	bind:open={showCreateRsvpModal}
	{organization}
	eventId={data.event.id}
	{accessToken}
	isPending={createRsvpMutation.isPending}
	onSubmit={handleCreateRsvp}
	onCancel={() => (showCreateRsvpModal = false)}
/>

<!-- Blacklist Confirmation Dialog -->
<ConfirmDialog
	isOpen={showBlacklistDialog}
	title={m['attendeesAdmin.blacklistDialogTitle']()}
	message={rsvpToBlacklist
		? m['attendeesAdmin.blacklistDialogMessageWithSubscription']({
				name: staffViewDisplayName(rsvpToBlacklist.user)
			})
		: ''}
	confirmText={m['attendeesAdmin.blacklistDialogConfirm']()}
	cancelText={m['attendeesAdmin.blacklistDialogCancel']()}
	variant="danger"
	onConfirm={confirmBlacklist}
	onCancel={cancelBlacklist}
/>
