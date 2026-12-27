<script lang="ts">
	// Test stand-in for DetailsSections. Its buttons play what the real sections do
	// through the props the editor passes down (#1400).
	import type { ImageUpdate } from './types';
	interface Props {
		onEtag?: (etag: string) => void;
		onUpdateImages?: ImageUpdate;
		heldEtag?: string | null;
		onSlugConflict?: () => void;
		onSlugPendingChange?: (pending: boolean) => void;
		disabled?: boolean;
		onUpdate?: (data: Record<string, unknown>) => void;
		onResourcesChange?: (ids: string[]) => void;
		selectedResourceIds?: string[];
		questionnaires?: Array<{ id?: string | null }>;
		seriesQuestionnaires?: Array<{ id?: string | null }>;
		questionnairesReady?: boolean;
	}
	const {
		onEtag,
		onUpdateImages,
		heldEtag,
		onSlugConflict,
		onSlugPendingChange,
		disabled,
		onUpdate,
		onResourcesChange,
		selectedResourceIds,
		questionnaires,
		seriesQuestionnaires,
		questionnairesReady
	}: Props = $props();
</script>

<output data-testid="stub-questionnaires">
	{(questionnaires ?? []).map((q) => q.id).join(',')}
</output>
<output data-testid="stub-series-questionnaires">
	{(seriesQuestionnaires ?? []).map((q) => q.id).join(',')}
</output>
<p data-testid="stub-questionnaires-ready">{String(questionnairesReady)}</p>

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
<button type="button" onclick={() => onUpdate?.({ event_series_id: 's2' })}>Pick series</button>
<button type="button" onclick={() => onUpdate?.({ event_series_id: null })}>Clear series</button>
<button type="button" onclick={() => onSlugConflict?.()}>Slug conflict</button>
<button type="button" onclick={() => onSlugPendingChange?.(true)}>Slug pending</button>
<p data-testid="held-etag">{heldEtag}</p>
<p data-testid="sections-disabled">{disabled ? 'disabled' : 'enabled'}</p>
<button type="button" onclick={() => onUpdate?.({ name: 'Edited during save' })}>Edit name</button>
<button type="button" onclick={() => onUpdateImages?.({ deleteLogo: true })}>
	Flag logo delete
</button>
<button type="button" onclick={() => onResourcesChange?.(['r1'])}>Select resource</button>
<button type="button" onclick={() => onResourcesChange?.([...(selectedResourceIds ?? []), 'r2'])}>
	Add resource r2
</button>
<output data-testid="stub-resources">{(selectedResourceIds ?? []).join(',')}</output>
