<script lang="ts">
	import { resolve } from '$app/paths';
	import * as m from '$lib/paraglide/messages.js';
	import { POWERED_BY_FROM } from '$lib/utils/attribution';
</script>

<p class="mt-8 text-center text-sm text-muted-foreground">
	{m['poweredByLine.text']()}
	<!-- eslint-disable svelte/no-navigation-without-resolve -- resolve() plus a query; resolve() cannot express search params -->
	<a
		href={`${resolve('/(public)', {})}?from=${POWERED_BY_FROM}`}
		class="rounded-sm font-semibold text-foreground underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
	>
		{m['poweredByLine.link']()}
	</a>
	<!-- eslint-enable svelte/no-navigation-without-resolve -->
</p>
