import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi } from 'vitest';
import * as m from '$lib/paraglide/messages.js';
import LoadError from './LoadError.svelte';
import { LoadRetry } from './load-retry.svelte';

const retryName = () => m['seriesPass.retry']();

describe('LoadError', () => {
	it('shows the message in an alert, and a button that does not submit forms', async () => {
		const retry = vi.fn().mockResolvedValue(undefined);
		render(LoadError, {
			props: { message: 'Broken', retry: { retrying: false, retry }, class: 'mt-4' }
		});

		expect(screen.getByRole('alert')).toHaveTextContent('Broken');
		expect(screen.getByRole('status').textContent?.trim()).toBe('');
		const button = screen.getByRole('button', { name: retryName() });
		expect(button).toHaveAttribute('type', 'button');
		expect(button).toHaveAttribute('aria-disabled', 'false');
		await userEvent.click(button);
		expect(retry).toHaveBeenCalledOnce();
	});

	it('removes the alert and announces the load while it retries', () => {
		render(LoadError, {
			props: { message: 'Broken', retry: { retrying: true, retry: vi.fn() } }
		});

		expect(screen.queryByRole('alert')).toBeNull();
		expect(screen.getByRole('status')).toHaveTextContent(m['seriesPass.loading']());
		expect(screen.getByRole('button', { name: retryName() })).toHaveAttribute(
			'aria-disabled',
			'true'
		);
	});
});

describe('LoadRetry', () => {
	function fakeQuery() {
		let settle: () => void = () => undefined;
		const query = {
			isError: true,
			data: undefined as string[] | undefined,
			refetch: vi.fn(() => new Promise<void>((resolve) => (settle = resolve)))
		};
		return { query, settle: () => settle() };
	}

	it('is failed only without data', () => {
		const { query } = fakeQuery();
		const load = new LoadRetry(() => query);
		expect(load.failed).toBe(true);
		query.data = [];
		expect(load.failed).toBe(false);
	});

	it('stays failed during the refetch, runs one refetch, then focuses the target', async () => {
		const { query, settle } = fakeQuery();
		const target = document.createElement('h2');
		target.tabIndex = -1;
		document.body.append(target);
		const load = new LoadRetry(
			() => query,
			() => target
		);

		const running = load.retry();
		query.isError = false; // TanStack goes back to "pending" during the refetch.
		void load.retry();
		expect(load.failed).toBe(true);
		expect(query.refetch).toHaveBeenCalledOnce();

		query.data = [];
		settle();
		await running;
		expect(load.retrying).toBe(false);
		expect(load.failed).toBe(false);
		expect(target).toHaveFocus();
		target.remove();
	});
});
