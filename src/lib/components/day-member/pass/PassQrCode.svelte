<script lang="ts">
	import * as m from '$lib/paraglide/messages.js';

	interface Props {
		/** Made on the server, so that it shows without JavaScript; `null` if that failed. */
		dataUrl: string | null;
	}
	const { dataUrl }: Props = $props();
</script>

{#if !dataUrl}
	<p role="alert" class="text-sm text-destructive">{m['dayMember.qrFailed']()}</p>
{:else}
	<!-- bg-white, not a token: scanners need a white quiet zone in dark mode too. -->
	<div class="rounded-lg border bg-white p-3">
		<img src={dataUrl} alt={m['dayMember.qrAlt']()} class="h-64 w-64 max-w-full" />
	</div>
	<p class="text-center text-sm text-muted-foreground">{m['dayMember.qrHint']()}</p>
{/if}
