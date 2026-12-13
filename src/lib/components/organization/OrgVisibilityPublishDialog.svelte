<script lang="ts">
	import * as m from '$lib/paraglide/messages.js';
	import { Dialog, DialogContent, DialogDescription, DialogTitle } from '$lib/components/ui/dialog';
	import { Button } from '$lib/components/ui/button';
	import type { OrgVisibility } from '$lib/utils/org-visibility-error';
	import { ORG_VISIBILITY_LABELS } from '$lib/utils/org-visibility-copy';
	import type { createOrgVisibilityPrompt } from './org-visibility-prompt.svelte';

	interface Props {
		prompt: ReturnType<typeof createOrgVisibilityPrompt>;
	}

	const { prompt }: Props = $props();

	const labels = ORG_VISIBILITY_LABELS;
	const informing = $derived(prompt.mode === 'inform');
	const helps: Record<OrgVisibility, () => string> = {
		public: () => m['orgVisibilityPrompt.optionPublicHelp'](),
		unlisted: () => m['orgVisibilityPrompt.optionUnlistedHelp'](),
		'members-only': () => m['orgVisibilityPrompt.optionMembersOnlyHelp'](),
		'staff-only': () => m['orgVisibilityPrompt.optionStaffOnlyHelp']()
	};

	const FOCUSABLE =
		'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
	const FOCUS_RETRY_FRAMES = 30;
	const DIALOG_TESTID = 'org-visibility-dialog';

	// The prompt opens in code, so the dialog has no trigger to give focus back to.
	// Remember what had focus when it opened and restore it on close (WCAG 2.4.3).
	let opener: Element | null = null;
	$effect.pre(() => {
		if (prompt.open && opener === null) opener = document.activeElement;
	});

	function usable(el: Element | null): el is HTMLElement {
		return (
			el instanceof HTMLElement &&
			el !== document.body &&
			el.isConnected &&
			!(el as HTMLButtonElement).disabled
		);
	}

	/** First focusable element in an open dialog other than this one (the host's own dialog). */
	function fallbackTarget(): HTMLElement | null {
		const hosts = document.querySelectorAll<HTMLElement>('[role="dialog"]');
		for (const host of Array.from(hosts).reverse()) {
			if (host.dataset.testid === DIALOG_TESTID) continue;
			const target = host.querySelector<HTMLElement>(FOCUSABLE);
			if (target) return target;
		}
		return null;
	}

	/**
	 * The remembered element may be `disabled` for a moment while the host's mutation
	 * settles, so retry for a few frames before falling back to the host dialog.
	 */
	function restoreFocus(target: Element | null, frame = 0): void {
		if (usable(target)) {
			target.focus();
			return;
		}
		if (frame < FOCUS_RETRY_FRAMES && target?.isConnected) {
			requestAnimationFrame(() => restoreFocus(target, frame + 1));
			return;
		}
		fallbackTarget()?.focus();
	}

	function handleCloseAutoFocus(event: Event): void {
		event.preventDefault();
		const target = opener;
		opener = null;
		restoreFocus(target);
	}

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
	<DialogContent
		class="max-h-[90vh] max-w-md overflow-y-auto"
		data-testid={DIALOG_TESTID}
		onCloseAutoFocus={handleCloseAutoFocus}
	>
		<DialogTitle class="text-lg font-bold text-foreground">
			{informing ? m['orgVisibilityPrompt.informTitle']() : m['orgVisibilityPrompt.title']()}
		</DialogTitle>
		<DialogDescription class="text-sm text-muted-foreground">
			{#if informing}
				{m['orgVisibilityPrompt.informBody']({ minimum: labels[prompt.requiredMin]() })}
			{:else}
				{m['orgVisibilityPrompt.body']()}
			{/if}
		</DialogDescription>

		{#if informing}
			<div class="mt-4 flex justify-end border-t border-border pt-4">
				<Button type="button" onclick={cancel} autofocus data-testid="org-visibility-close">
					{m['orgVisibilityPrompt.close']()}
				</Button>
			</div>
		{:else}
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
				<Button
					type="button"
					variant="outline"
					onclick={cancel}
					data-testid="org-visibility-cancel"
				>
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
		{/if}
	</DialogContent>
</Dialog>
