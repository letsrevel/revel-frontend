import { render, screen } from '@testing-library/svelte';
import { userEvent } from '@testing-library/user-event';
import { describe, it, expect, vi, afterEach } from 'vitest';
import StaleEventBar from './StaleEventBar.svelte';

describe('StaleEventBar', () => {
	afterEach(() => vi.unstubAllGlobals());

	it('is an alert that says to copy edits first and offers a Reload button', () => {
		render(StaleEventBar);
		const alert = screen.getByRole('alert');
		expect(alert.textContent).toContain('This event was changed elsewhere.');
		expect(alert.textContent).toContain('Copy anything you want to keep');
		expect(screen.getByRole('button', { name: 'Reload' })).toBeTruthy();
	});

	it('Reload reloads the page', async () => {
		const reload = vi.fn();
		vi.stubGlobal('location', { ...window.location, reload });
		render(StaleEventBar);
		await userEvent.click(screen.getByRole('button', { name: 'Reload' }));
		expect(reload).toHaveBeenCalledOnce();
	});
});
