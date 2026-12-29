<script lang="ts">
	/**
	 * An info button with a tooltip. The plain `ui/tooltip` ignores touch and closes
	 * on a click, so this one also opens by tap, click, Enter and Space. The text is
	 * always the button's description: a screen reader reads it without opening it.
	 */
	import { Info } from '@lucide/svelte';
	import { Tooltip as TooltipPrimitive } from 'bits-ui';
	import * as Tooltip from '$lib/components/ui/tooltip';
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

<Tooltip.Provider delayDuration={200}>
	<Tooltip.Root bind:open disableCloseOnTriggerClick>
		<Tooltip.Trigger>
			{#snippet child({ props })}
				<button
					{...props}
					type="button"
					aria-label={label}
					aria-describedby={textId}
					onclick={() => (open = true)}
					class={cn(
						'inline-flex size-8 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
						className
					)}
				>
					<Info class="h-4 w-4" aria-hidden="true" />
				</button>
			{/snippet}
		</Tooltip.Trigger>
		<span id={textId} class="sr-only">{text}</span>
		<!-- In <body>: a dialog with its own scroll area would clip it. Above a dialog (z-50).
		     Hidden from screen readers, which already have the text above. -->
		<TooltipPrimitive.Portal>
			<Tooltip.Content
				class="z-[60] max-w-[min(20rem,calc(100vw-2rem))]"
				collisionPadding={16}
				aria-hidden="true"
				data-testid="info-tip"
			>
				{text}
			</Tooltip.Content>
		</TooltipPrimitive.Portal>
	</Tooltip.Root>
</Tooltip.Provider>
