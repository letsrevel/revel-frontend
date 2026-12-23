import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/svelte';
import { readAttributionFromUrl, withUtmParams } from '$lib/utils/attribution';
import PoweredByLine from './PoweredByLine.svelte';

describe('PoweredByLine', () => {
	it('links to the home page without any campaign tag', () => {
		render(PoweredByLine);

		const link = screen.getByRole('link', { name: 'See how it works' });
		expect(link.closest('p')).toHaveTextContent('Powered by Revel. Organizing something yourself?');
		const url = new URL(link.getAttribute('href') ?? '', 'https://letsrevel.io');
		expect(url.pathname).toBe('/');
		expect(url.search).toBe('?from=powered-by');
		// Ticket attribution reads `utm_*` only: the link must add nothing to it,
		// also when the event page itself was reached from an organizer campaign.
		expect(readAttributionFromUrl(url)).toBeNull();
		const current = new URL('https://letsrevel.io/events/o/e');
		expect(readAttributionFromUrl(new URL(withUtmParams(url.search, current), current))).toBeNull();
	});
});
