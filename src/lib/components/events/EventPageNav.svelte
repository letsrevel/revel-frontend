<script lang="ts">
	import * as m from '$lib/paraglide/messages.js';
	import { cn } from '$lib/utils/cn';

	interface FaqGroupLike {
		entries?: { question: string; answer: string }[] | null;
	}

	interface Props {
		/** `mobile` = compact chip row under the action card; `desktop` = card in the sticky sidebar. */
		variant: 'mobile' | 'desktop';
		schedule?: unknown[] | null;
		faqGroups?: FaqGroupLike[];
		resources?: unknown[] | null;
		/** The viewer owns a ticket: link to it. */
		hasMyTicket?: boolean;
		/** The name of that link: the name of the ticket region. */
		myTicketLabel?: string;
		/** The ticket tier list renders: link "Tickets". */
		hasTiers?: boolean;
		class?: string;
	}

	let {
		variant,
		schedule = [],
		faqGroups = [],
		resources = [],
		hasMyTicket = false,
		myTicketLabel = m['eventPageNav.yourTicket'](),
		hasTiers = false,
		class: className
	}: Props = $props();

	// Same visibility rule as FaqSection: question and answer both non-blank.
	const hasFaq = $derived(
		faqGroups.some((g) =>
			(g.entries ?? []).some((e) => e.question.trim() !== '' && e.answer.trim() !== '')
		)
	);

	// Anchors are the section heading ids (or a wrapper id for the ticket card).
	const links = $derived(
		[
			{
				id: 'schedule-heading',
				label: m['eventPageNav.schedule'](),
				show: (schedule ?? []).length > 0
			},
			{ id: 'faq-heading', label: m['eventPageNav.faq'](), show: hasFaq },
			{
				id: 'event-resources-heading',
				label: m['eventPageNav.resources'](),
				show: (resources ?? []).length > 0
			},
			{ id: 'my-ticket', label: myTicketLabel, show: hasMyTicket },
			{ id: 'ticket-tiers', label: m['eventPageNav.tickets'](), show: hasTiers }
		].filter((l) => l.show)
	);

	function go(event: MouseEvent, id: string): void {
		const target = document.getElementById(id);
		if (!target) return;
		event.preventDefault();
		const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
		target.style.scrollMarginTop = '5rem';
		target.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
		if (!target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1');
		target.focus({ preventScroll: true });
	}
</script>

{#if links.length >= 2}
	<nav
		aria-label={m['eventPageNav.label']()}
		data-testid="event-page-nav-{variant}"
		class={cn(
			variant === 'desktop' ? 'rounded-lg border border-border bg-card p-4' : 'mt-4 lg:hidden',
			className
		)}
	>
		{#if variant === 'desktop'}
			<p class="mb-2 text-sm font-extrabold uppercase tracking-[0.12em] text-primary">
				{m['eventPageNav.label']()}
			</p>
		{/if}
		<ul class={variant === 'desktop' ? 'space-y-1' : 'flex flex-wrap gap-2'}>
			{#each links as link (link.id)}
				<li>
					<a
						href="#{link.id}"
						onclick={(e) => go(e, link.id)}
						class={cn(
							'inline-block rounded-md text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
							variant === 'desktop'
								? 'w-full px-2 py-1.5 text-foreground hover:bg-accent'
								: 'border border-border bg-card px-3 py-2 text-foreground hover:bg-accent'
						)}
					>
						{link.label}
					</a>
				</li>
			{/each}
		</ul>
	</nav>
{/if}
