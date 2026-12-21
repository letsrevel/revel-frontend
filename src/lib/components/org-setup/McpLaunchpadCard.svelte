<script lang="ts">
	import { resolve } from '$app/paths';
	import { Sparkles } from '@lucide/svelte';
	import * as m from '$lib/paraglide/messages.js';

	interface Props {
		orgSlug: string;
	}
	const { orgSlug }: Props = $props();
</script>

<section
	aria-labelledby="mcp-launchpad-title"
	class="flex items-start gap-3 rounded-xl border bg-card p-4"
>
	<Sparkles class="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
	<div class="space-y-1 text-sm">
		<h2 id="mcp-launchpad-title" class="font-bold">{m['mcp.launchpad.title']()}</h2>
		<p class="text-muted-foreground">{m['mcp.launchpad.body']()}</p>
		<a
			href="{resolve('/(auth)/org/[slug]/admin/integrations', { slug: orgSlug })}#ai-assistants"
			class="inline-flex min-h-[44px] items-center rounded-sm font-medium underline underline-offset-2 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
		>
			{m['mcp.launchpad.cta']()}
		</a>
	</div>
</section>
