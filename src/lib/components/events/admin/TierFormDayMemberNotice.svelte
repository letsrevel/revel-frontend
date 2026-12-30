<script lang="ts">
	import { resolve } from '$app/paths';
	import * as m from '$lib/paraglide/messages.js';
	import MarkdownContent from '$lib/components/common/MarkdownContent.svelte';
	import { Button } from '$lib/components/ui/button';
	import { formatDate } from '$lib/utils/date';
	import {
		NOTICE_CHECKBOX_ID,
		NOTICE_SECTION_ID,
		type TierDayMembers
	} from './tier-day-members.svelte';

	interface Props {
		dayMembers: TierDayMembers;
		organizationName: string;
		organizationSlug: string;
		isPending: boolean;
	}

	const { dayMembers, organizationName, organizationSlug, isPending }: Props = $props();

	const requiredId = `${NOTICE_CHECKBOX_ID}-error`;
	const changedId = `${NOTICE_CHECKBOX_ID}-changed`;
	const describedBy = $derived(
		[dayMembers.changed ? changedId : '', dayMembers.tickMissing ? requiredId : '']
			.filter(Boolean)
			.join(' ') || undefined
	);

	let checkbox = $state<HTMLInputElement | null>(null);
	// After a refused save the organizer must tick again: take them to the box
	// once the new notice is there.
	let focusPending = false;
	$effect(() => {
		if (!dayMembers.changed) {
			focusPending = false;
			return;
		}
		if (dayMembers.fetching || isPending) {
			focusPending = true;
		} else if (focusPending && checkbox) {
			focusPending = false;
			checkbox.focus();
		}
	});
</script>

{#if dayMembers.showNotice}
	<div
		id={NOTICE_SECTION_ID}
		tabindex="-1"
		class="space-y-3 rounded-lg border border-border bg-muted/30 p-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
		data-testid="day-member-notice"
	>
		{#if dayMembers.confirmedAt}
			<p class="text-sm" data-testid="day-member-notice-confirmed">
				{m['dayMember.adminNoticeConfirmed']({ date: formatDate(dayMembers.confirmedAt) })}
			</p>
		{:else}
			<h3 class="text-sm font-bold">{m['dayMember.adminNoticeTitle']()}</h3>
			{#if dayMembers.changed}
				<p id={changedId} class="text-sm text-destructive" role="alert">
					{m['dayMember.adminNoticeChanged']()}
				</p>
			{/if}
			{#if dayMembers.notice}
				<MarkdownContent
					content={dayMembers.notice.text}
					ariaLabel={m['dayMember.adminNoticeTitle']()}
					linksInNewTab
				/>
				<label class="flex min-h-[44px] cursor-pointer items-center gap-3 text-sm font-medium">
					<input
						bind:this={checkbox}
						id={NOTICE_CHECKBOX_ID}
						type="checkbox"
						checked={dayMembers.ticked}
						onchange={(event) => dayMembers.setTicked(event.currentTarget.checked)}
						disabled={isPending || dayMembers.fetching}
						aria-invalid={dayMembers.tickMissing ? true : undefined}
						aria-describedby={describedBy}
						class="h-5 w-5 shrink-0 rounded border-input accent-primary focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2"
					/>
					<span>
						{m['dayMember.adminNoticeConfirm']({ organization: organizationName })}
					</span>
				</label>
			{:else if dayMembers.loadFailed}
				<div class="space-y-2">
					<p class="text-sm text-destructive" role="alert">
						{m['dayMember.adminNoticeLoadError']()}
					</p>
					<Button
						type="button"
						variant="outline"
						class="min-h-[44px]"
						onclick={() => dayMembers.retry()}
						disabled={dayMembers.fetching}
					>
						{m['dayMember.retry']()}
					</Button>
				</div>
			{:else}
				<p class="text-sm text-muted-foreground" role="status">
					{m['dayMember.adminNoticeLoading']()}
				</p>
			{/if}
			{#if dayMembers.tickMissing}
				<p id={requiredId} class="text-sm text-destructive" role="alert">
					{m['dayMember.adminNoticeRequired']()}
				</p>
			{/if}
		{/if}

		{#if dayMembers.contactRequired}
			<div role="alert">
				<p class="text-sm text-destructive">{m['dayMember.adminContactRequired']()}</p>
				<!-- A new tab: the values typed in this form must survive. -->
				<a
					href={resolve('/(auth)/org/[slug]/admin/settings', { slug: organizationSlug })}
					target="_blank"
					rel="noopener"
					class="inline-flex min-h-[44px] items-center text-sm font-medium underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
				>
					{m['dayMember.adminContactLink']()}
				</a>
			</div>
		{/if}
	</div>
{/if}
