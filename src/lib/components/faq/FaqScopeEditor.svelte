<script lang="ts">
	import { onMount } from 'svelte';
	import * as m from '$lib/paraglide/messages.js';
	import { toast } from 'svelte-sonner';
	import { Button } from '$lib/components/ui/button';
	import { Alert } from '$lib/components/ui/alert';
	import { refusalMessage } from '$lib/components/events/admin/editor/save-errors';
	import type { FaqEntry } from '$lib/api/generated/types.gen';
	import FaqEditor from './FaqEditor.svelte';
	import { FaqDraft } from './faq-draft.svelte';
	import {
		decideMountReload,
		sameEntries,
		saveWithConflictRetry,
		type ScopeReloadFn,
		type ScopeSaveFn
	} from './faq-scope-save';

	interface Props {
		initialEntries: FaqEntry[];
		initialEtag: string | null;
		/** Wraps the SDK call of the parent (series or organization). */
		save: ScopeSaveFn;
		reload: ScopeReloadFn;
		/** Prefix for element ids, so the editor can share a page with other forms. */
		idPrefix: string;
		disabled?: boolean;
		/** The server read of the FAQ failed, so initialEntries and initialEtag are not real. */
		loadFailed?: boolean;
	}

	const {
		initialEntries,
		initialEtag,
		save,
		reload,
		idPrefix,
		disabled = false,
		loadFailed = false
	}: Props = $props();

	// Seeded once: later edits live in the draft, and a save or a reload replaces the baseline.
	/* svelte-ignore state_referenced_locally */
	const faq = new FaqDraft(initialEntries);
	/* svelte-ignore state_referenced_locally */
	let baseline = $state<FaqEntry[]>(initialEntries);
	/* svelte-ignore state_referenced_locally */
	let etag = $state<string | null>(initialEtag);
	// While true, the stored FAQ is unknown: editing and saving would replace it blind.
	/* svelte-ignore state_referenced_locally */
	let unloaded = $state(loadFailed);
	let busy = $state(false);
	let conflict = $state(false);
	let errorMessage = $state<string | null>(null);

	// An unfinished row counts as a change too, so Save can show what is missing.
	const changed = $derived(!sameEntries(faq.entries, baseline) || !faq.valid);

	// A save or an explicit Reload that starts before the mount reload resolves must not be
	// overwritten by it: the mount result is then older than the state they set.
	let writes = 0;

	// The props can be stale (a remount after a save, a client-side return to the page).
	onMount(() => {
		const writesAtMount = writes;
		void (async () => {
			try {
				const fresh = await reload();
				if (!fresh || writes !== writesAtMount) return;
				if (unloaded) {
					faq.reset(fresh.entries);
					baseline = fresh.entries;
					etag = fresh.etag;
					unloaded = false;
					return;
				}
				const decision = decideMountReload({
					server: fresh.entries,
					baseline,
					draft: faq.entries,
					draftPristine: faq.valid && faq.rows.length === baseline.length,
					saveRan: busy
				});
				if (decision === 'reset') {
					faq.reset(fresh.entries);
					baseline = fresh.entries;
					etag = fresh.etag;
				} else if (decision === 'adopt-etag') {
					etag = fresh.etag;
				}
			} catch {
				// A failed refresh is not shown: the save flow handles a stale state.
			}
		})();
	});

	async function handleSave(): Promise<void> {
		if (busy || disabled || unloaded) return;
		errorMessage = null;
		if (!faq.valid) {
			faq.attempted = true;
			errorMessage = m['faq.admin.incompleteError']();
			return;
		}
		busy = true;
		writes++;
		try {
			const sent = faq.entries;
			const outcome = await saveWithConflictRetry({ entries: sent, etag, baseline, save, reload });
			if (outcome.kind === 'saved') {
				baseline = outcome.entries;
				etag = outcome.etag;
				// Show what is stored (the server may have cleaned the text), so Save turns off.
				faq.reset(outcome.entries);
				conflict = false;
				faq.attempted = false;
				toast.success(m['faq.admin.saved']());
			} else if (outcome.kind === 'conflict') {
				conflict = true;
			} else {
				errorMessage = refusalMessage(outcome.error, m['faq.admin.saveError']());
				toast.error(errorMessage);
			}
		} finally {
			busy = false;
		}
	}

	async function handleReload(): Promise<void> {
		if (busy) return;
		busy = true;
		writes++;
		try {
			const fresh = await reload();
			faq.reset(fresh.entries);
			baseline = fresh.entries;
			etag = fresh.etag;
			conflict = false;
			errorMessage = null;
			unloaded = false;
		} catch {
			// While unloaded the static alert stays; a toast tells the user this retry failed too.
			if (unloaded) toast.error(m['faq.admin.loadFailed']());
			else errorMessage = m['faq.admin.saveError']();
		} finally {
			busy = false;
		}
	}
</script>

<section class="rounded-lg border border-border bg-card p-6">
	<FaqEditor
		bind:rows={faq.rows}
		attempted={faq.attempted}
		{idPrefix}
		disabled={disabled || busy || unloaded}
	/>

	<div class="mt-6 space-y-3">
		{#if unloaded}
			<Alert variant="warning" data-testid="{idPrefix}-load-failed">
				<p class="text-sm">{m['faq.admin.loadFailed']()}</p>
				<Button
					type="button"
					variant="outline"
					size="sm"
					class="mt-3"
					disabled={busy}
					onclick={handleReload}
				>
					{m['faq.admin.reload']()}
				</Button>
			</Alert>
		{/if}
		{#if conflict}
			<Alert variant="warning" data-testid="{idPrefix}-conflict">
				<p class="text-sm">{m['faq.admin.conflict']()}</p>
				<Button
					type="button"
					variant="outline"
					size="sm"
					class="mt-3"
					disabled={busy}
					onclick={handleReload}
				>
					{m['faq.admin.reload']()}
				</Button>
			</Alert>
		{/if}
		{#if errorMessage}
			<p class="text-sm text-destructive" role="alert">{errorMessage}</p>
		{/if}
		<Button
			type="button"
			id="{idPrefix}-save"
			disabled={disabled || busy || unloaded || !changed}
			onclick={handleSave}
		>
			{busy ? m['faq.admin.saving']() : m['faq.admin.save']()}
		</Button>
	</div>
</section>
