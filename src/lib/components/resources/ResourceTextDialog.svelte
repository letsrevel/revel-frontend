<script lang="ts">
	import {
		Dialog,
		DialogContent,
		DialogHeader,
		DialogTitle
	} from '$lib/components/ui/dialog';
	import MarkdownContent from '$lib/components/common/MarkdownContent.svelte';

	interface Props {
		open: boolean;
		title: string;
		text: string | null | undefined;
	}

	let { open = $bindable(false), title, text }: Props = $props();
</script>

<Dialog bind:open>
	<DialogContent class="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
		<DialogHeader>
			<DialogTitle>{title}</DialogTitle>
		</DialogHeader>
		<MarkdownContent content={text} class="text-foreground" />
	</DialogContent>
</Dialog>
