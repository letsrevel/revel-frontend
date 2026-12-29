<script lang="ts">
	import QRCode from 'qrcode';
	import * as m from '$lib/paraglide/messages.js';

	interface Props {
		/** The scan contract, encoded exactly as received. */
		code: string;
	}
	const { code }: Props = $props();

	let dataUrl = $state<string | null>(null);
	let failed = $state(false);

	$effect(() => {
		const payload = code;
		let cancelled = false;
		dataUrl = null;
		failed = false;
		QRCode.toDataURL(payload, {
			width: 256,
			margin: 2,
			color: { dark: '#000000', light: '#FFFFFF' }
		})
			.then((url) => {
				if (!cancelled) dataUrl = url;
			})
			// The error is not logged: it can carry the code.
			.catch(() => {
				if (!cancelled) failed = true;
			});
		return () => {
			cancelled = true;
		};
	});
</script>

{#if failed}
	<p role="alert" class="text-sm text-destructive">{m['dayMember.qrFailed']()}</p>
{:else if dataUrl}
	<!-- bg-white, not a token: scanners need a white quiet zone in dark mode too. -->
	<div class="rounded-lg border bg-white p-3">
		<img src={dataUrl} alt={m['dayMember.qrAlt']()} class="h-64 w-64 max-w-full" />
	</div>
	<p class="text-center text-sm text-muted-foreground">{m['dayMember.qrHint']()}</p>
{/if}
