<script lang="ts">
	// Test stand-in for DetailsSections. Its buttons play what the real sections do
	// through the props the editor passes down (#1400).
	import type { ImageUpdate } from './types';
	interface Props {
		onEtag?: (etag: string) => void;
		onUpdateImages?: ImageUpdate;
	}
	const { onEtag, onUpdateImages }: Props = $props();
</script>

<button type="button" onclick={() => onEtag?.('"v-slug"')}>Rename slug</button>
<button
	type="button"
	onclick={() => onUpdateImages?.({ logo: new File(['x'], 'logo.png', { type: 'image/png' }) })}
>
	Pick logo
</button>
<button
	type="button"
	onclick={() => onUpdateImages?.({ logo: new File(['yy'], 'other.png', { type: 'image/png' }) })}
>
	Pick other logo
</button>
