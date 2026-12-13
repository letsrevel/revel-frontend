<script lang="ts">
	import * as m from '$lib/paraglide/messages.js';
	import { Dialog, DialogContent, DialogDescription, DialogTitle } from '$lib/components/ui/dialog';
	import { Button } from '$lib/components/ui/button';
	import type { OrgVisibility } from '$lib/utils/org-visibility-error';
	import type { createOrgVisibilityPrompt } from './org-visibility-prompt.svelte';

	interface Props {
		prompt: ReturnType<typeof createOrgVisibilityPrompt>;
	}

	const { prompt }: Props = $props();

	const labels: Record<OrgVisibility, () => string> = {
		public: () => m['orgVisibilityPrompt.optionPublicLabel'](),
		unlisted: () => m['orgVisibilityPrompt.optionUnlistedLabel'](),
		'members-only': () => m['orgVisibilityPrompt.optionMembersOnlyLabel'](),
		'staff-only': () => m['orgVisibilityPrompt.optionStaffOnlyLabel']()
	};
	const helps: Record<OrgVisibility, () => string> = {
		public: () => m['orgVisibilityPrompt.optionPublicHelp'](),
		unlisted: () => m['orgVisibilityPrompt.optionUnlistedHelp'](),
		'members-only': () => m['orgVisibilityPrompt.optionMembersOnlyHelp'](),
		'staff-only': () => m['orgVisibilityPrompt.optionStaffOnlyHelp']()
	};

	let picked = $state<OrgVisibility | null>(null);
	// The first choice is preselected until the organizer picks another one.
	const selected = $derived<OrgVisibility | undefined>(
		picked !== null && prompt.choices.includes(picked) ? picked : prompt.choices[0]
	);

	function cancel(): void {
		picked = null;
		prompt.cancel();
	}

	/** Esc, the close button and an outside click all arrive as `open = false`. */
	function handleOpenChange(open: boolean): void {
		if (!open) cancel();
	}

	function handleConfirm(): void {
		if (!selected) return;
		const value = selected;
		picked = null;
		prompt.choose(value);
	}
</script>

<Dialog open={prompt.open} onOpenChange={handleOpenChange}>
	<DialogContent class="max-h-[90vh] max-w-md overflow-y-auto" data-testid="org-visibility-dialog">
		<DialogTitle class="text-lg font-bold text-foreground">
			{m['orgVisibilityPrompt.title']()}
		</DialogTitle>
		<DialogDescription class="text-sm text-muted-foreground">
			{m['orgVisibilityPrompt.body']()}
		</DialogDescription>

		<fieldset class="mt-2 space-y-2">
			<legend class="sr-only">{m['orgVisibilityPrompt.groupLabel']()}</legend>
			{#each prompt.choices as value (value)}
				<label
					class="flex cursor-pointer items-start gap-3 rounded-md border border-border bg-card p-3 text-sm transition-colors hover:bg-accent has-[:checked]:border-primary has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring has-[:focus-visible]:ring-offset-2"
				>
					<input
						type="radio"
						name="org-visibility"
						class="mt-1 h-4 w-4 shrink-0 accent-primary"
						{value}
						checked={selected === value}
						onchange={() => (picked = value)}
						data-testid="org-visibility-option-{value}"
					/>
					<span class="flex flex-col">
						<span class="font-semibold text-foreground">{labels[value]()}</span>
						<span class="text-muted-foreground">{helps[value]()}</span>
					</span>
				</label>
			{/each}
		</fieldset>

		<div
			class="mt-4 flex flex-col-reverse gap-2 border-t border-border pt-4 sm:flex-row sm:justify-end"
		>
			<Button type="button" variant="outline" onclick={cancel} data-testid="org-visibility-cancel">
				{m['orgVisibilityPrompt.cancel']()}
			</Button>
			<Button
				type="button"
				onclick={handleConfirm}
				disabled={!selected}
				data-testid="org-visibility-confirm"
			>
				{m['orgVisibilityPrompt.confirm']()}
			</Button>
		</div>
	</DialogContent>
</Dialog>
