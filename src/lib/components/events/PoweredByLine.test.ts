import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/svelte';
import { readAttributionFromUrl } from '$lib/utils/attribution';
import PoweredByLine from './PoweredByLine.svelte';

// The event page was reached from an organizer campaign.
vi.mock('$app/state', () => ({
	page: { url: new URL('https://letsrevel.io/events/o/e?utm_source=newsletter') }
}));

describe('PoweredByLine', () => {
	it('links to the home page without any campaign tag', () => {
		render(PoweredByLine);

		const link = screen.getByRole('link', { name: 'See how it works' });
		expect(link.closest('p')).toHaveTextContent('Powered by Revel. Organizing something yourself?');
		const url = new URL(link.getAttribute('href') ?? '', 'https://letsrevel.io');
		expect(url.pathname).toBe('/');
		expect(url.search).toBe('?from=powered-by');
		// Ticket attribution reads `utm_*` only: the link must add nothing to it, and
		// must not carry the page's campaign tags to the home page.
		expect(readAttributionFromUrl(url)).toBeNull();
	});
});
