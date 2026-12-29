<script lang="ts">
	/**
	 * An info button with a short text: hover, tap, click, Enter or Space opens it.
	 * A popover, not `ui/tooltip`: that one ignores touch, and any scroll closes it,
	 * also the one of a phone that hides its keyboard after the tap. The next Escape
	 * would then close the dialog around it. The text is always the button's
	 * description, so a screen reader reads it without opening it.
	 */
	import { Info } from '@lucide/svelte';
	import * as Popover from '$lib/components/ui/popover';
	import { cn } from '$lib/utils/cn';

	interface Props {
		/** The name of the button. */
		label: string;
		text: string;
		class?: string;
	}
	const { label, text, class: className }: Props = $props();

	const uid = $props.id();
	const textId = `${uid}-text`;
	let open = $state(false);
</script>

<Popover.Root bind:open>
	<Popover.Trigger openOnHover openDelay={200} onblur={() => (open = false)}>
		{#snippet child({ props })}
			<!-- The popover says "dialog" and "expanded", but there is nothing to reach in it. -->
			<button
				{...props}
				type="button"
				aria-label={label}
				aria-describedby={textId}
				aria-haspopup={undefined}
				aria-expanded={undefined}
				aria-controls={undefined}
				class={cn(
					'inline-flex size-8 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
					className
				)}
			>
				<Info class="h-4 w-4" aria-hidden="true" />
			</button>
		{/snippet}
	</Popover.Trigger>
	<span id={textId} class="sr-only">{text}</span>
	<!-- Above a dialog (z-50). The focus never moves here, also not by a press on the text.
	     So nothing gives it back: the reader may already be in another field. -->
	<Popover.Content
		role="tooltip"
		side="top"
		align="center"
		trapFocus={false}
		onOpenAutoFocus={(event) => event.preventDefault()}
		onCloseAutoFocus={(event) => event.preventDefault()}
		onmousedown={(event) => event.preventDefault()}
		hideWhenDetached
		collisionPadding={16}
		class="z-[60] w-auto max-w-[min(20rem,calc(100vw-2rem))] px-3 py-1.5 text-sm"
		data-testid="info-tip"
	>
		{text}
	</Popover.Content>
</Popover.Root>
