<script lang="ts">
	import { canBlacklistHolder } from '$lib/utils/blacklist-request';
	import * as m from '$lib/paraglide/messages.js';
	import {
		staffViewDisplayName,
		isUnknownHolder,
		isErasedHolder,
		secondaryEmail
	} from '$lib/utils/user-display';
	import UnknownHolderBadge from '$lib/components/common/UnknownHolderBadge.svelte';
	import ErasedHolderBadge from '$lib/components/common/ErasedHolderBadge.svelte';
	import { getRsvpStatusTone, getRsvpStatusLabel } from '$lib/utils/status-colors';
	import { formatDateTime } from '$lib/utils/date';
	import { Edit, Trash2, UserPlus, MoreVertical, Ban, ListChecks } from '@lucide/svelte';
	import * as DropdownMenu from '$lib/components/ui/dropdown-menu';
	import { Badge } from '$lib/components/ui/badge';
	import StatusBadge from '$lib/components/common/StatusBadge.svelte';
	import UserAvatar from '$lib/components/common/UserAvatar.svelte';
	import RsvpNoteCell from './RsvpNoteCell.svelte';
	import type { RsvpDetailSchema } from '$lib/api/generated/types.gen';

	interface Props {
		rsvps: RsvpDetailSchema[];
		addMemberPending: boolean;
		tiersLoading: boolean;
		onMakeMember: (rsvp: RsvpDetailSchema) => void;
		onEdit: (rsvp: RsvpDetailSchema) => void;
		onDelete: (rsvp: RsvpDetailSchema) => void;
		onBlacklist: (rsvp: RsvpDetailSchema) => void;
		/** Read the stored checkbox answers of an RSVP. Omit to hide the action. */
		onShowAnswers?: (rsvp: RsvpDetailSchema) => void;
	}

	const {
		rsvps,
		addMemberPending,
		tiersLoading,
		onMakeMember,
		onEdit,
		onDelete,
		onBlacklist,
		onShowAnswers
	}: Props = $props();
</script>

<!-- Mobile cards -->
<div class="space-y-4 md:hidden">
	{#each rsvps as rsvp (rsvp.id)}
		<div class="rounded-lg border border-border bg-card p-4">
			<div class="space-y-3">
				<div class="flex items-start justify-between gap-2">
					<div class="flex min-w-0 flex-1 items-start gap-3">
						<UserAvatar
							profilePictureUrl={rsvp.user.profile_picture_url}
							previewUrl={rsvp.user.profile_picture_preview_url}
							thumbnailUrl={rsvp.user.profile_picture_thumbnail_url}
							displayName={staffViewDisplayName(rsvp.user)}
							firstName={rsvp.user.first_name}
							lastName={rsvp.user.last_name}
							size="md"
							clickable={true}
						/>
						<div class="min-w-0 break-words" data-testid="rsvp-attendee">
							<div class="flex flex-wrap items-center gap-x-2 gap-y-1">
								<p class="min-w-0 font-medium">{staffViewDisplayName(rsvp.user)}</p>
								{#if rsvp.user.pronouns}
									<span class="min-w-0 text-xs text-muted-foreground">({rsvp.user.pronouns})</span>
								{/if}
								{#if rsvp.membership}
									<Badge variant="secondary" class="text-xs">
										{rsvp.membership.tier?.name || m['memberBadge.member']()}
									</Badge>
								{/if}
							</div>
							{#if secondaryEmail(rsvp.user)}
								<p class="text-sm text-muted-foreground">{secondaryEmail(rsvp.user)}</p>
							{/if}
							{#if isErasedHolder(rsvp.user)}
								<ErasedHolderBadge class="mt-1" />
							{:else if isUnknownHolder(rsvp.user)}
								<UnknownHolderBadge class="mt-1" />
							{/if}
						</div>
					</div>
					<StatusBadge
						tone={getRsvpStatusTone(rsvp.status)}
						label={getRsvpStatusLabel(rsvp.status)}
						class="shrink-0"
					/>
				</div>

				<p class="text-xs text-muted-foreground">
					{m['attendeesAdmin.mobileRsvpdOn']({ date: formatDateTime(rsvp.created_at) })}
				</p>

				{#if rsvp.note}
					<p class="text-xs">
						<span class="font-medium">{m['attendeesAdmin.noteLabel']()}:</span>
						<RsvpNoteCell note={rsvp.note} />
					</p>
				{/if}

				<div class="flex flex-wrap gap-2 border-t border-border pt-3">
					{#if !rsvp.membership && rsvp.user?.id && !isErasedHolder(rsvp.user)}
						<button
							type="button"
							onclick={() => onMakeMember(rsvp)}
							disabled={addMemberPending || tiersLoading}
							class="inline-flex flex-1 items-center justify-center gap-1 rounded-md bg-secondary px-3 py-2 text-sm font-medium text-secondary-foreground transition-colors hover:bg-secondary/80 disabled:opacity-50"
						>
							<UserPlus class="h-4 w-4" aria-hidden="true" />
							{m['makeMemberAction.button']()}
						</button>
					{/if}
					{#if onShowAnswers && rsvp.has_checkbox_answers}
						<button
							type="button"
							onclick={() => onShowAnswers(rsvp)}
							class="inline-flex flex-1 items-center justify-center gap-1 rounded-md bg-secondary px-3 py-2 text-sm font-medium text-secondary-foreground transition-colors hover:bg-secondary/80"
							aria-label={m['checkboxes.answersOpenFor']({
								name: staffViewDisplayName(rsvp.user)
							})}
						>
							<ListChecks class="h-4 w-4" aria-hidden="true" />
							{m['checkboxes.answersTitle']()}
						</button>
					{/if}
					<button
						type="button"
						onclick={() => onEdit(rsvp)}
						class="inline-flex flex-1 items-center justify-center gap-1 rounded-md bg-secondary px-3 py-2 text-sm font-medium text-secondary-foreground transition-colors hover:bg-secondary/80"
						aria-label={m['attendeesAdmin.editRsvpAriaLabel']({
							name: staffViewDisplayName(rsvp.user)
						})}
					>
						<Edit class="h-4 w-4" aria-hidden="true" />
						{m['attendeesAdmin.actionEdit']()}
					</button>
					<button
						type="button"
						onclick={() => onDelete(rsvp)}
						class="inline-flex flex-1 items-center justify-center gap-1 rounded-md bg-destructive px-3 py-2 text-sm font-medium text-destructive-foreground transition-colors hover:bg-destructive/90"
						aria-label={m['attendeesAdmin.deleteRsvpAriaLabel']({
							name: staffViewDisplayName(rsvp.user)
						})}
					>
						<Trash2 class="h-4 w-4" aria-hidden="true" />
						{m['attendeesAdmin.actionDelete']()}
					</button>
					<!-- More actions dropdown for mobile -->
					{#if canBlacklistHolder(rsvp.user)}
						<DropdownMenu.Root>
							<DropdownMenu.Trigger>
								{#snippet child({ props })}
									<button
										{...props}
										class="inline-flex items-center justify-center rounded-md bg-secondary p-2 text-muted-foreground transition-colors hover:bg-secondary/80 hover:text-foreground"
										aria-label={m['attendeesAdmin.moreActionsForAriaLabel']({
											name: staffViewDisplayName(rsvp.user)
										})}
									>
										<MoreVertical class="h-4 w-4" aria-hidden="true" />
									</button>
								{/snippet}
							</DropdownMenu.Trigger>
							<DropdownMenu.Content align="end">
								<DropdownMenu.Item
									onclick={() => onBlacklist(rsvp)}
									class="text-destructive focus:text-destructive"
								>
									<Ban class="mr-2 h-4 w-4" aria-hidden="true" />
									{m['attendeesAdmin.blacklistUser']()}
								</DropdownMenu.Item>
							</DropdownMenu.Content>
						</DropdownMenu.Root>
					{/if}
				</div>
			</div>
		</div>
	{/each}
</div>
