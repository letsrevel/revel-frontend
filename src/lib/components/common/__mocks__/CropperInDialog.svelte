<script lang="ts">
	import { Dialog, DialogContent, DialogTitle } from '$lib/components/ui/dialog';
	import ImageCropperModal from '../ImageCropperModal.svelte';

	interface Props {
		onOuterOpenChange: (open: boolean) => void;
		onCancel: () => void;
	}

	const { onOuterOpenChange, onCancel }: Props = $props();
	const file = new File(['x'], 'photo.jpg', { type: 'image/jpeg' });
</script>

<Dialog open onOpenChange={onOuterOpenChange}>
	<DialogContent data-testid="outer-dialog">
		<!-- i18n-ignore -->
		<DialogTitle>Settings</DialogTitle>
		<ImageCropperModal {file} onSave={onCancel} {onCancel} />
	</DialogContent>
</Dialog>
