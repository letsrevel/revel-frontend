<script lang="ts">
	import * as m from '$lib/paraglide/messages.js';
	import { createQuery, createMutation, useQueryClient } from '@tanstack/svelte-query';
	import {
		organizationadminmembersListStaff,
		organizationadminmembersRemoveStaff,
		organizationadminmembersUpdateStaffPermissions
	} from '$lib/api/generated/sdk.gen';
	import type {
		OrganizationStaffSchema,
		PermissionMap,
		OrganizationAdminDetailSchema
	} from '$lib/api/generated/types.gen';
	import { authStore } from '$lib/stores/auth.svelte';
	import { Input } from '$lib/components/ui/input';
	import { Search, UserCog, Loader2 } from '@lucide/svelte';
	import StaffCard from '$lib/components/members/StaffCard.svelte';
	import PermissionsEditor from '$lib/components/members/PermissionsEditor.svelte';
	import EmptyState from '$lib/components/common/EmptyState.svelte';
	import ConfirmDialog from '$lib/components/common/ConfirmDialog.svelte';
	import { createConfirm } from '$lib/components/common/confirm.svelte';

	interface Props {
		organization: OrganizationAdminDetailSchema;
		/** Platform flag `org_webhooks` (lets the permissions editor offer `manage_webhooks`). */
		webhooksEnabled?: boolean;
		isOwner: boolean;
	}

	const { organization, isOwner, webhooksEnabled = false }: Props = $props();

	const accessToken = $derived(authStore.accessToken);
	const queryClient = useQueryClient();

	// One confirm dialog for every row.
	const confirmation = createConfirm();

	function staffDisplayName(staff: OrganizationStaffSchema): string {
		return (
			staff.user.preferred_name ||
			(staff.user.first_name && staff.user.last_name
				? `${staff.user.first_name} ${staff.user.last_name}`
				: staff.user.first_name || staff.user.email || m['manageMemberModal.unknownUser']())
		);
	}

	async function handleRemoveStaff(staff: OrganizationStaffSchema): Promise<void> {
		const confirmed = await confirmation.ask({
			title: m['staffCard.removeTitle'](),
			message: m['staffCard.removeConfirm']({ name: staffDisplayName(staff) }),
			confirmLabel: m['confirmDialog.remove'](),
			destructive: true
		});
		if (confirmed) removeStaffMutation.mutate(staff);
	}

	// Search state
	let staffSearch = $state('');

	// Permissions editor state
	let selectedStaff = $state<OrganizationStaffSchema | null>(null);
	let permissionsEditorOpen = $state(false);

	// Fetch staff
	const staffQuery = createQuery(() => ({
		queryKey: ['organization', organization.slug, 'staff', staffSearch],
		queryFn: async () => {
			const response = await organizationadminmembersListStaff({
				path: { slug: organization.slug },
				query: { search: staffSearch || undefined, page_size: 100 },
				headers: { Authorization: `Bearer ${accessToken}` }
			});

			if (response.error) {
				throw new Error('Failed to fetch staff');
			}

			return response.data;
		},
		enabled: !!accessToken
	}));

	// Remove staff mutation
	const removeStaffMutation = createMutation(() => ({
		mutationFn: async (staff: OrganizationStaffSchema) => {
			const userId = staff.user.id;
			if (!userId) {
				throw new Error('User ID not found in staff data');
			}

			const response = await organizationadminmembersRemoveStaff({
				path: { slug: organization.slug, user_id: userId },
				headers: { Authorization: `Bearer ${accessToken}` }
			});

			if (response.error) {
				throw new Error(m['orgAdmin.members.errors.removeStaff']());
			}

			return response.data;
		},
		onSuccess: () => {
			queryClient.invalidateQueries({
				queryKey: ['organization', organization.slug, 'staff']
			});
		},
		onError: (error: Error) => {
			alert(m['orgAdmin.members.staffRemoveFailed']({ error: error.message }));
		}
	}));

	// Update staff permissions mutation
	const updatePermissionsMutation = createMutation(() => ({
		mutationFn: async ({
			slug,
			staff,
			permissions
		}: {
			// The organization at submit time: the prop can change while the save is pending.
			slug: string;
			staff: OrganizationStaffSchema;
			permissions: PermissionMap;
		}) => {
			const userId = staff.user.id;
			if (!userId) {
				throw new Error('User ID not found in staff data');
			}

			const response = await organizationadminmembersUpdateStaffPermissions({
				path: { slug, user_id: userId },
				body: { default: permissions },
				headers: { Authorization: `Bearer ${accessToken}` }
			});

			if (response.error) {
				throw new Error(m['orgAdmin.members.errors.updatePermissions']());
			}

			return response.data;
		},
		onSuccess: async (saved, { slug }) => {
			const queryKey = ['organization', slug, 'staff'];
			// Write the saved row into every cached list (one per search term), so
			// that the editor cannot open on the old permissions and save them back.
			// An older request still in flight must not overwrite it.
			await queryClient.cancelQueries({ queryKey });
			queryClient.setQueriesData<{ results: OrganizationStaffSchema[] }>(
				{ queryKey },
				(list) =>
					list && {
						...list,
						results: list.results.map((s) => (s.user.id === saved.user.id ? saved : s))
					}
			);
			queryClient.invalidateQueries({ queryKey });
			permissionsEditorOpen = false;
			selectedStaff = null;
		},
		onError: (error: Error) => {
			alert(m['orgAdmin.members.staffPermissionsFailed']({ error: error.message }));
		}
	}));

	// Derived data
	const staff = $derived(staffQuery.data?.results || []);

	// Handlers
	function handleEditPermissions(s: OrganizationStaffSchema) {
		selectedStaff = s;
		permissionsEditorOpen = true;
	}

	function handleSavePermissions(permissions: PermissionMap) {
		if (selectedStaff) {
			updatePermissionsMutation.mutate({
				slug: organization.slug,
				staff: selectedStaff,
				permissions
			});
		}
	}

	function handleClosePermissionsEditor() {
		permissionsEditorOpen = false;
		selectedStaff = null;
	}
</script>

<!-- Search -->
<div class="relative">
	<Search class="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
	<Input
		type="search"
		placeholder={m['orgAdmin.members.search.staff']()}
		bind:value={staffSearch}
		class="pl-10"
		aria-label={m['orgAdmin.members.search.staff']()}
	/>
</div>

<!-- Owner Notice -->
{#if isOwner}
	<div class="rounded-lg border border-info bg-info/10 p-3 sm:p-4">
		<p class="text-xs leading-relaxed text-foreground sm:text-sm">
			{m['orgAdmin.members.ownerNotice']()}
		</p>
	</div>
{/if}

<!-- Staff List -->
{#if staffQuery.isLoading}
	<div class="flex items-center justify-center py-12">
		<Loader2 class="h-8 w-8 animate-spin text-muted-foreground" />
	</div>
{:else if staffQuery.isError}
	<div class="rounded-lg border border-destructive/50 bg-destructive/10 p-4 text-center">
		<p class="text-sm text-destructive">{m['orgAdmin.members.errors.loadStaff']()}</p>
	</div>
{:else if staff.length === 0}
	<EmptyState
		icon={UserCog}
		title={m['orgAdmin.members.empty.staff.title']()}
		body={staffSearch
			? m['orgAdmin.members.empty.staff.withSearch']()
			: m['orgAdmin.members.empty.staff.noSearch']()}
	/>
{:else}
	<div class="grid grid-cols-1 gap-4 md:grid-cols-2">
		{#each staff as staffMember (staffMember.user.email)}
			<StaffCard
				staff={staffMember}
				canRemove={isOwner}
				canEditPermissions={isOwner}
				onRemove={handleRemoveStaff}
				onEditPermissions={handleEditPermissions}
				isRemoving={removeStaffMutation.isPending}
			/>
		{/each}
	</div>
{/if}

<!-- Permissions Editor Dialog -->
<PermissionsEditor
	staff={selectedStaff}
	open={permissionsEditorOpen}
	onClose={handleClosePermissionsEditor}
	onSave={handleSavePermissions}
	isSaving={updatePermissionsMutation.isPending}
	{webhooksEnabled}
/>

<ConfirmDialog {...confirmation.dialogProps} />
