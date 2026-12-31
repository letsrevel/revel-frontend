<script lang="ts">
	import { Dialog, DialogContent, DialogTitle } from '$lib/components/ui/dialog';
	import ImageCropperModal from '../ImageCropperModal.svelte';

	interface Props {
		onOuterOpenChange: (open: boolean) => void;
		onCancel: () => void;
	}

	const { onOuterOpenChange, onCancel }: Props = $props();
	let cropping = $state(false);
	const file = new File(['x'], 'photo.jpg', { type: 'image/jpeg' });
</script>

<Dialog open onOpenChange={onOuterOpenChange}>
	<DialogContent data-testid="outer-dialog">
		<!-- i18n-ignore -->
		<DialogTitle>Settings</DialogTitle>
		<button type="button" onclick={() => (cropping = true)}>
			<!-- i18n-ignore -->
			Pick
		</button>
		{#if cropping}
			<ImageCropperModal
				{file}
				onSave={() => (cropping = false)}
				onCancel={() => {
					cropping = false;
					onCancel();
				}}
			/>
		{/if}
	</DialogContent>
</Dialog>
