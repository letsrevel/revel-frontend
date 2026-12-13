<script lang="ts">
	import OrgVisibilityPublishDialog from './OrgVisibilityPublishDialog.svelte';
	import {
		createOrgVisibilityPrompt,
		type OrgVisibilityPrompt
	} from './org-visibility-prompt.svelte';

	interface Props {
		onReady: (prompt: OrgVisibilityPrompt) => void;
	}

	const { onReady }: Props = $props();

	const prompt = createOrgVisibilityPrompt();
	onReady(prompt);
</script>

<button type="button" data-testid="host-button">Host</button>
<OrgVisibilityPublishDialog {prompt} />
