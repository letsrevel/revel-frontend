import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, screen, cleanup } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import EventPageNav from './EventPageNav.svelte';

const faq = [{ entries: [{ question: 'Q?', answer: 'A.' }] }];

afterEach(cleanup);

describe('EventPageNav', () => {
	it('links only to sections that render, in page order', () => {
		render(EventPageNav, {
			variant: 'desktop',
			schedule: [{}],
			faqGroups: faq,
			resources: [],
			hasMyTicket: false,
			hasTiers: true
		});
		const hrefs = screen.getAllByRole('link').map((a) => a.getAttribute('href'));
		expect(hrefs).toEqual(['#schedule-heading', '#faq-heading', '#ticket-tiers']);
	});

	it('uses the ticket wrapper id for a ticket holder', () => {
		render(EventPageNav, {
			variant: 'mobile',
			resources: [{}],
			hasMyTicket: true
		});
		const hrefs = screen.getAllByRole('link').map((a) => a.getAttribute('href'));
		expect(hrefs).toEqual(['#event-resources-heading', '#my-ticket']);
	});

	it('names the ticket link like the ticket region', () => {
		render(EventPageNav, {
			variant: 'desktop',
			schedule: [{}],
			hasMyTicket: true,
			myTicketLabel: 'Ticket for another person'
		});
		expect(screen.getByRole('link', { name: 'Ticket for another person' })).toHaveAttribute(
			'href',
			'#my-ticket'
		);
		expect(screen.queryByRole('link', { name: 'Your ticket' })).toBeNull();
	});

	it('is hidden with fewer than two links', () => {
		render(EventPageNav, { variant: 'desktop', hasTiers: true });
		expect(screen.queryByRole('navigation')).toBeNull();
	});

	it('ignores FAQ entries with blank text', () => {
		render(EventPageNav, {
			variant: 'desktop',
			schedule: [{}],
			faqGroups: [{ entries: [{ question: ' ', answer: 'A' }] }],
			hasTiers: true
		});
		expect(screen.queryByRole('link', { name: /faq/i })).toBeNull();
	});

	it('moves focus to the target heading on click', async () => {
		const h = document.createElement('h2');
		h.id = 'schedule-heading';
		document.body.appendChild(h);
		h.scrollIntoView = vi.fn();
		window.matchMedia ??= ((q: string) => ({ matches: false, media: q })) as never;
		render(EventPageNav, { variant: 'desktop', schedule: [{}], hasTiers: true });
		await userEvent.click(screen.getAllByRole('link')[0]);
		expect(document.activeElement).toBe(h);
		expect(h.getAttribute('tabindex')).toBe('-1');
		h.remove();
	});

	it('scrolls without animation when reduced motion is requested', async () => {
		const h = document.createElement('h2');
		h.id = 'schedule-heading';
		document.body.appendChild(h);
		h.scrollIntoView = vi.fn();
		const original = window.matchMedia;
		window.matchMedia = ((q: string) => ({ matches: true, media: q })) as never;
		render(EventPageNav, { variant: 'desktop', schedule: [{}], hasTiers: true });
		await userEvent.click(screen.getAllByRole('link')[0]);
		expect(h.scrollIntoView).toHaveBeenCalledWith({ behavior: 'auto', block: 'start' });
		window.matchMedia = original;
		h.remove();
	});
});
