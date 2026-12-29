<script lang="ts">
	import StatusBadge from '$lib/components/common/StatusBadge.svelte';
	import type { Tone } from '$lib/components/common/tones';
	import * as m from '$lib/paraglide/messages.js';

	interface Props {
		state: string;
	}
	const { state }: Props = $props();

	const STATES: Record<string, { tone: Tone; label: () => string }> = {
		waiting: { tone: 'info', label: () => m['dayMember.stateWaiting']() },
		needs_person: { tone: 'warning', label: () => m['dayMember.stateNeedsPerson']() },
		checked_in: { tone: 'success', label: () => m['dayMember.stateCheckedIn']() },
		cancelled: { tone: 'neutral', label: () => m['dayMember.stateCancelled']() }
	};
	const badge = $derived(Object.hasOwn(STATES, state) ? STATES[state] : null);
</script>

{#if badge}
	<StatusBadge tone={badge.tone} label={badge.label()} />
{/if}
