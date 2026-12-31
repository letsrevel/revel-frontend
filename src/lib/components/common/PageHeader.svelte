<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { HTMLAttributes } from 'svelte/elements';
	import { cn } from '$lib/utils';

	interface Props extends Omit<HTMLAttributes<HTMLElement>, 'children'> {
		/** Already-translated strings — i18n stays at the call site. */
		title: string;
		kicker?: string;
		subtitle?: string;
		/**
		 * Extra attributes for the SUBTITLE node — the documented way to make it a
		 * live region (`{ 'aria-live': 'polite' }`), which `restProps` cannot do
		 * because those land on `<header>` and would announce the whole header.
		 * `class` is excluded on purpose: the subtitle's colour is the `onBand`
		 * contract above, and a caller-supplied `class` would silently win over it.
		 *
		 * Passing this also makes the subtitle node render UNCONDITIONALLY. An
		 * `aria-live` region only announces changes that happen while it is already
		 * in the DOM — a region that appears together with its first text is a
		 * plain insertion and is silent in every screen reader. Callers whose
		 * subtitle can be empty (a result count with no results) therefore need the
		 * empty node to exist, and asking each of them to remember that is how the
		 * announcement got lost the first time. Callers that pass no attrs keep the
		 * old `{#if subtitle}` behaviour exactly.
		 */
		subtitleAttrs?: Omit<HTMLAttributes<HTMLParagraphElement>, 'children' | 'class'>;
		/**
		 * Extra attributes for the H1 — the documented way to make the title a
		 * focus target (`{ id, tabindex: -1 }`) for pages that move focus after
		 * an async load (the OAuth consent screen). `class` is excluded for the
		 * same reason as `subtitleAttrs`: the volume classes are the contract.
		 */
		titleAttrs?: Omit<HTMLAttributes<HTMLHeadingElement>, 'children' | 'class'>;
		/**
		 * 'celebration' = display scale (public/user surfaces); 'studio' =
		 * admin/dense; 'poster' = celebration one notch louder, for the handful
		 * of hero screens that carry a color-block band (uplift prototype).
		 * 'poster' is celebration in every other respect — same kicker, same
		 * decoration slot — so it inherits the decorative-only rule below.
		 */
		volume?: 'celebration' | 'studio' | 'poster';
		/**
		 * The header sits on a SATURATED color-block band whose own
		 * `*-foreground` pair is already audit-enforced (e.g. `bg-secondary
		 * text-secondary-foreground`). Kicker and subtitle then inherit that
		 * foreground instead of carrying their own accent/muted colours.
		 *
		 * This exists because the default kicker's `text-primary` does NOT
		 * survive a saturated band: on the light periwinkle `--secondary` it
		 * measures **4.12:1**, below AA for the kicker's 14px extrabold text
		 * (4.60:1 in dark, which passes — the prop covers both so the two modes
		 * don't drift). Inheriting takes it to the band's own pair: 9.00:1
		 * light / 8.23:1 dark. The subtitle's `text-muted-foreground` does clear
		 * AA on that band (5.35 / 5.46) but goes full-strength too, so the whole
		 * header reads as one block of band copy.
		 *
		 * The h1 never carried a colour class, so it already inherits.
		 */
		onBand?: boolean;
		/**
		 * Inline content beside the title at every volume (e.g. a StatusBadge).
		 * Unlike `decoration` it is NOT aria-hidden, so it may carry real text.
		 */
		titleAddon?: Snippet;
		/** Right-aligned on sm+, wraps under the title on mobile. */
		actions?: Snippet;
		/** Celebration-only decorative slot (e.g. a brand Sticker). Ignored in studio. */
		decoration?: Snippet;
		class?: string;
	}
	const {
		title,
		kicker,
		subtitle,
		subtitleAttrs,
		titleAttrs,
		volume = 'studio',
		onBand = false,
		actions,
		titleAddon,
		decoration,
		class: className = '',
		...restProps
	}: Props = $props();
</script>

<header
	class={cn('flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between', className)}
	{...restProps}
>
	<div class="min-w-0">
		{#if kicker}
			<p
				class={cn(
					'text-sm font-extrabold uppercase tracking-[0.12em]',
					onBand ? 'text-current' : 'text-primary'
				)}
			>
				{kicker}
			</p>
		{/if}
		<div class="flex flex-wrap items-center gap-x-3 gap-y-1">
			<h1
				{...titleAttrs}
				class={cn(
					// A long word (German) must break, not overflow a narrow screen.
					'mt-1 min-w-0 [overflow-wrap:anywhere]',
					volume === 'poster' && 'text-4xl font-black leading-[1.08] sm:text-5xl',
					volume === 'celebration' && 'text-3xl font-black leading-[1.12] sm:text-4xl',
					volume === 'studio' && 'text-2xl font-extrabold tracking-tight sm:text-3xl'
				)}
			>
				{title}
			</h1>
			{#if titleAddon}{@render titleAddon()}{/if}
			{#if decoration && volume !== 'studio'}
				<span aria-hidden="true">{@render decoration()}</span>
			{/if}
		</div>
		{#if subtitle || subtitleAttrs}
			<!-- Spread BEFORE class: the type excludes `class`, but only for literal
			     objects — an aliased object could smuggle one past tsc, and a spread
			     placed after `class` would replace the whole attribute (and with it
			     the onBand color contract). Source order makes that impossible. -->
			<p
				{...subtitleAttrs}
				class={cn('mt-2 max-w-prose', onBand ? 'text-current' : 'text-muted-foreground')}
			>
				{subtitle}
			</p>
		{/if}
	</div>
	{#if actions}
		<div class="flex shrink-0 flex-wrap items-center gap-2">{@render actions()}</div>
	{/if}
</header>
