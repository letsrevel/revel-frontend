import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi, afterEach } from 'vitest';
import SearchInput from './SearchInput.svelte';

describe('SearchInput', () => {
	afterEach(() => {
		vi.useRealTimers();
	});

	it('calls onSearch after the debounce', async () => {
		vi.useFakeTimers();
		const onSearch = vi.fn();
		render(SearchInput, { props: { value: '', onSearch, debounceMs: 300 } });
		await userEvent
			.setup({ advanceTimers: vi.advanceTimersByTime })
			.type(screen.getByRole('searchbox'), ' jazz ');
		vi.advanceTimersByTime(300);
		expect(onSearch).toHaveBeenCalledWith('jazz');
	});

	it('never calls onSearch when unmounted with a pending timer', async () => {
		vi.useFakeTimers();
		const onSearch = vi.fn();
		const { unmount } = render(SearchInput, { props: { value: '', onSearch, debounceMs: 300 } });
		await userEvent
			.setup({ advanceTimers: vi.advanceTimersByTime })
			.type(screen.getByRole('searchbox'), 'jazz');
		unmount();
		vi.advanceTimersByTime(1000);
		expect(onSearch).not.toHaveBeenCalled();
	});

	it('applies the pending search on unmount when flushOnDestroy is set', async () => {
		vi.useFakeTimers();
		const onSearch = vi.fn();
		const { unmount } = render(SearchInput, {
			props: { value: '', onSearch, debounceMs: 300, flushOnDestroy: true }
		});
		await userEvent
			.setup({ advanceTimers: vi.advanceTimersByTime })
			.type(screen.getByRole('searchbox'), 'jazz');
		unmount();
		expect(onSearch).toHaveBeenCalledTimes(1);
		expect(onSearch).toHaveBeenCalledWith('jazz');
		vi.advanceTimersByTime(1000);
		expect(onSearch).toHaveBeenCalledTimes(1);
	});
});
