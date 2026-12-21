<script lang="ts">
	import { resolve } from '$app/paths';
	import { ShieldCheck } from '@lucide/svelte';
	import * as m from '$lib/paraglide/messages.js';
	import CopyField from '$lib/components/common/CopyField.svelte';
	import SectionHeader from '$lib/components/common/SectionHeader.svelte';
	import { MCP_GUIDE_URL, MCP_VENDOR_HELP, mcpServerUrl } from '$lib/utils/mcp';

	interface Props {
		/** Override for tests; defaults to the API base the app already uses. */
		serverUrl?: string;
	}
	const { serverUrl = mcpServerUrl() }: Props = $props();

	const vendors = $derived([
		{
			id: 'claude',
			name: 'Claude',
			steps: [
				m['mcp.claude.step1'](),
				m['mcp.claude.step2'](),
				m['mcp.claude.step3'](),
				m['mcp.claude.step4']()
			],
			note: m['mcp.claude.note'](),
			help: MCP_VENDOR_HELP.claude
		},
		{
			id: 'chatgpt',
			name: 'ChatGPT',
			steps: [
				m['mcp.chatgpt.step1'](),
				m['mcp.chatgpt.step2'](),
				m['mcp.chatgpt.step3'](),
				m['mcp.chatgpt.step4'](),
				m['mcp.chatgpt.step5']()
			],
			note: m['mcp.chatgpt.note'](),
			help: MCP_VENDOR_HELP.chatgpt
		},
		{
			id: 'gemini',
			name: 'Gemini',
			steps: [
				m['mcp.gemini.step1'](),
				m['mcp.gemini.step2'](),
				m['mcp.gemini.step3'](),
				m['mcp.gemini.step4']()
			],
			note: m['mcp.gemini.note'](),
			help: MCP_VENDOR_HELP.gemini
		}
	]);

	const linkClass =
		'font-medium underline underline-offset-2 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 rounded-sm';
</script>

<section id="ai-assistants" aria-labelledby="ai-assistants-title" class="scroll-mt-24 space-y-4">
	<SectionHeader
		id="ai-assistants-title"
		volume="studio"
		title={m['mcp.title']()}
		subtitle={m['mcp.subtitle']()}
	/>

	<div
		role="note"
		aria-labelledby="mcp-privacy-title"
		class="flex items-start gap-3 rounded-lg border-2 border-highlight bg-card p-4"
	>
		<ShieldCheck class="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
		<div class="space-y-1 text-sm">
			<p id="mcp-privacy-title" class="font-bold">{m['mcp.privacy.title']()}</p>
			<p>{m['mcp.privacy.body']()}</p>
		</div>
	</div>

	<div class="space-y-2 rounded-lg border bg-card p-4">
		<p id="mcp-url-hint" class="text-sm text-muted-foreground">{m['mcp.url.hint']()}</p>
		<CopyField
			value={serverUrl}
			label={m['mcp.url.label']()}
			id="mcp-server-url"
			describedBy="mcp-url-hint"
		/>
	</div>

	<div class="grid gap-4 lg:grid-cols-3">
		{#each vendors as vendor (vendor.id)}
			<article
				aria-labelledby="mcp-vendor-{vendor.id}"
				class="flex flex-col gap-3 rounded-lg border bg-card p-4"
			>
				<h3 id="mcp-vendor-{vendor.id}" class="font-bold">{vendor.name}</h3>
				<ol class="list-decimal space-y-1.5 pl-5 text-sm">
					{#each vendor.steps as step (step)}
						<li>{step}</li>
					{/each}
				</ol>
				<p class="text-sm text-muted-foreground">{vendor.note}</p>
				<p class="mt-auto text-sm text-muted-foreground">
					{m['mcp.availability']()}
					<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- external vendor help page -->
					<a href={vendor.help} target="_blank" rel="noopener noreferrer" class={linkClass}>
						{m['mcp.helpPage']({ vendor: vendor.name })}
					</a>
				</p>
			</article>
		{/each}
	</div>

	<p class="text-sm text-muted-foreground">{m['mcp.other']()}</p>

	<ul class="space-y-1 text-sm">
		<li>
			{m['mcp.can']()}
			<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- external docs page -->
			<a href={MCP_GUIDE_URL} target="_blank" rel="noopener noreferrer" class={linkClass}>
				{m['mcp.guideLink']()}
			</a>
		</li>
		<li>
			{m['mcp.revoke']()}
			<a href={resolve('/(auth)/account/connected-apps', {})} class={linkClass}>
				{m['mcp.revokeLink']()}
			</a>
		</li>
	</ul>
</section>
