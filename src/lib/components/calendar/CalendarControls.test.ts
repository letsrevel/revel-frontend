import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import CalendarControls from './CalendarControls.svelte';

const gotoMock = vi.hoisted(() => vi.fn());
vi.mock('$app/navigation', () => ({ goto: gotoMock }));

describe('CalendarControls', () => {
	beforeEach(() => {
		gotoMock.mockClear();
		window.history.replaceState(
			{},
			'',
			'/events?viewMode=calendar&utm_source=news&utm_medium=mail'
		);
	});

	const props = { view: 'month' as const, year: 2026, month: 7, week: 28, baseUrl: '/events' };

	it('keeps utm_* params when navigating', async () => {
		render(CalendarControls, { props });
		await userEvent.click(screen.getAllByRole('button', { name: /next/i })[0]);
		const target = new URL(gotoMock.mock.calls[0][0] as string, 'http://localhost');
		expect(target.pathname).toBe('/events');
		expect(target.searchParams.get('utm_source')).toBe('news');
		expect(target.searchParams.get('utm_medium')).toBe('mail');
		expect(target.searchParams.get('month')).toBe('8');
	});

	it('adds no utm params when the page has none', async () => {
		window.history.replaceState({}, '', '/events?viewMode=calendar');
		render(CalendarControls, { props });
		await userEvent.click(screen.getAllByRole('button', { name: /next/i })[0]);
		expect(gotoMock.mock.calls[0][0]).not.toContain('utm_');
	});
});
