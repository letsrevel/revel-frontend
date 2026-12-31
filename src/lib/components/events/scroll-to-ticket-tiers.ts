/** Scrolls the inline ticket-tier list into view (non-cart fallback). */
export function scrollToTicketTiers(): void {
	const target = document.getElementById('ticket-tiers');
	if (!target) return;
	const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
	target.style.scrollMarginTop = '5rem';
	target.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
}
