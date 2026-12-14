<script lang="ts">
	/** Sticky cart summary (#853): count + running total + one Buy button
	 * (reads Claim when the cart is free).
	 * z-40 keeps it under bits-ui dialog overlays (z-50). */
	import * as m from '$lib/paraglide/messages.js';
	import { Button } from '$lib/components/ui/button';
	import { formatMoney } from '$lib/utils/format';
	import { LoaderCircle } from '@lucide/svelte';
	import OfferExpiryCountdown from '$lib/components/events/waitlist/OfferExpiryCountdown.svelte';

	interface Props {
		count: number;
		/** Count people (group tiers in the cart) instead of tickets. */
		countAsPeople?: boolean;
		totalDisplay: string | null;
		currency: string | null;
		isFree: boolean;
		isPending: boolean;
		onBuy: () => void;
		/** Sheet entry point for the discount code (PR 2). Bar renders no link
		 * when omitted — callers that never mount the sheet stay unaffected. */
		onDiscountClick?: () => void;
		/** Event-wide seat-hold expiry (#853 PR 3) — omitted/null renders no
		 * countdown (no seated group in the cart, or holds not seeded yet). */
		holdExpiresAt?: string | null;
	}

	const {
		count,
		countAsPeople = false,
		totalDisplay,
		currency,
		isFree,
		isPending,
		onBuy,
		onDiscountClick,
		holdExpiresAt = null
	}: Props = $props();
</script>

<div
	class="fixed inset-x-0 bottom-0 z-40 border-t-2 bg-card pb-[env(safe-area-inset-bottom)] shadow-poster"
	role="region"
	aria-label={m['cart.summaryRegion']()}
	data-testid="cart-summary-bar"
>
	<div class="container mx-auto flex items-center justify-between gap-4 px-6 py-3 md:px-8">
		<div class="min-w-0">
			<p class="text-sm font-bold" aria-live="polite">
				{countAsPeople
					? m['groupTickets.buy.peopleCount']({ count })
					: m['cart.ticketCount']({ count })}
				{#if isFree}
					<span class="text-muted-foreground">· {m['cart.free']()}</span>
				{:else if totalDisplay !== null}
					<span class="text-muted-foreground">· {formatMoney(totalDisplay, currency)}</span>
				{/if}
			</p>
			{#if onDiscountClick}
				<button
					type="button"
					onclick={onDiscountClick}
					class="text-xs font-semibold text-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
				>
					{m['cart.discountLink']()}
				</button>
			{/if}
			{#if holdExpiresAt}
				<p class="text-xs text-muted-foreground">
					{m['cart.seatsHeld']()} · <OfferExpiryCountdown expiresAt={holdExpiresAt} compact />
				</p>
			{/if}
		</div>
		<Button onclick={onBuy} disabled={isPending || count === 0} class="min-w-28">
			{#if isPending}
				<LoaderCircle class="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
			{/if}
			{isFree ? m['cartSheet.claim']() : m['cart.buy']()}
		</Button>
	</div>
</div>
