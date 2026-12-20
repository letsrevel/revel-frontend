<script lang="ts">
	// Test-only host: runs createInvitationWaiver inside a component context.
	import { createInvitationWaiver } from './invitation-waiver.svelte';

	const { token, enabled }: { token: string | null; enabled: boolean } = $props();

	const waiver = createInvitationWaiver({
		getEventId: () => 'evt-1',
		getAccessToken: () => token,
		getEnabled: () => enabled
	});
</script>

<p data-testid="waiver">{waiver.waivesPurchase ? 'yes' : 'no'}</p>
