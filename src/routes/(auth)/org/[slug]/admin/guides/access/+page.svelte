<script lang="ts">
	import * as m from '$lib/paraglide/messages.js';
	import PageHeader from '$lib/components/common/PageHeader.svelte';
	import SectionHeader from '$lib/components/common/SectionHeader.svelte';
	import { canPerformAction } from '$lib/utils/permissions';
	import { buildAccessGuide } from './access-guide';
	import type { PageData } from './$types';

	interface Props {
		data: PageData;
	}

	const { data }: Props = $props();

	// Every staff member can read the guide. Pages that the viewer may not open show a
	// note in place of the link: Members and Blacklist need manage_members, and
	// Integrations is for the owner.
	const sections = $derived(
		buildAccessGuide({
			slug: data.organization.slug,
			isOwner: data.isOwner,
			canManageMembers: canPerformAction(data.permissions, data.organization.id, 'manage_members')
		})
	);

	const linkClass =
		'inline-flex min-h-[44px] items-center rounded-sm text-sm font-medium underline underline-offset-2 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2';
</script>

<svelte:head>
	<title>{m['accessGuide.title']()} | Revel</title>
	<meta name="robots" content="noindex, nofollow" />
</svelte:head>

<div class="mx-auto max-w-3xl space-y-6">
	<PageHeader
		volume="studio"
		kicker={m['verein.guide.kicker']()}
		title={m['accessGuide.title']()}
		subtitle={m['accessGuide.subtitle']()}
	/>

	<nav
		aria-labelledby="access-guide-contents"
		class="rounded-lg border border-border bg-muted/40 p-4"
	>
		<p id="access-guide-contents" class="text-sm font-bold">{m['eventPageNav.label']()}</p>
		<ul class="mt-1 grid gap-x-4 sm:grid-cols-2">
			{#each sections as section (section.id)}
				<li><a class={linkClass} href="#{section.id}">{section.title}</a></li>
			{/each}
		</ul>
	</nav>

	{#each sections as section (section.id)}
		<!-- tabindex=-1: a jump moves the focus here, also in Safari. -->
		<section
			id={section.id}
			aria-labelledby="{section.id}-heading"
			tabindex="-1"
			class="scroll-mt-[calc(var(--admin-sticky-top)+1rem)] space-y-4 rounded-lg border border-border bg-card p-4 focus:outline-none md:p-6"
		>
			<SectionHeader id="{section.id}-heading" level={2} title={section.title} />
			<p class="text-sm leading-relaxed">{section.lead}</p>

			{#each section.groups as group, g (g)}
				<div class="space-y-2">
					{#if group.title}
						<h3 class="font-bold">{group.title}</h3>
					{/if}
					{#if group.lead}
						<p class="text-sm leading-relaxed">{group.lead}</p>
					{/if}
					<ul class="list-disc space-y-2 pl-5 text-sm leading-relaxed">
						{#each group.items as item, i (i)}
							<li>
								{#if item.label}<strong>{item.label}:</strong>{/if}
								{item.text}
							</li>
						{/each}
					</ul>
					{#each group.outro ?? [] as paragraph, p (p)}
						<p class="text-sm leading-relaxed">{paragraph}</p>
					{/each}
				</div>
			{/each}

			<div
				class="border-t border-border pt-3 text-sm"
				data-testid="access-guide-where-{section.id}"
			>
				<p class="text-muted-foreground">
					<span class="font-medium">{m['accessGuide.where']()}:</span>
					{section.path.join(' › ')}
				</p>
				{#if section.href}
					<!-- eslint-disable svelte/no-navigation-without-resolve -- href is built from resolve() in access-guide.ts -->
					<a class={linkClass} href={section.href}>
						{m['accessGuide.openPage']({ page: section.page })}
					</a>
					<!-- eslint-enable svelte/no-navigation-without-resolve -->
				{:else}
					<p class="mt-2 font-medium text-muted-foreground">{section.needs}</p>
				{/if}
			</div>
		</section>
	{/each}
</div>
