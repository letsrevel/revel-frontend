<script lang="ts">
	import * as m from '$lib/paraglide/messages.js';
	import FaqEditor from '$lib/components/faq/FaqEditor.svelte';
	import type { FaqDraft } from '$lib/components/faq/faq-draft.svelte';
	import EditorSection from './EditorSection.svelte';

	interface Props {
		faq: FaqDraft;
		disabled?: boolean;
	}

	const { faq, disabled = false }: Props = $props();
</script>

<EditorSection
	id="section-faq"
	title={m['eventEditor.sectionFaq']()}
	subtitle={m['eventEditor.subtitleFaq']()}
>
	<FaqEditor bind:rows={faq.rows} attempted={faq.attempted} idPrefix="event-faq" {disabled} />
</EditorSection>
