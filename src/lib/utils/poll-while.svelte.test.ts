import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync } from 'svelte';
import { SvelteMap } from 'svelte/reactivity';
import { createPollWhile } from './poll-while.svelte';

function setHidden(hidden: boolean) {
	Object.defineProperty(document, 'hidden', { configurable: true, value: hidden });
}

describe('createPollWhile', () => {
	let cleanup: () => void;
	// A reactive flag without runes in this plain .ts file.
	const flag = new SvelteMap<string, boolean>();
	const tick = vi.fn();

	function mount() {
		let poll!: ReturnType<typeof createPollWhile>;
		cleanup = $effect.root(() => {
			poll = createPollWhile(() => flag.get('on') ?? false, tick, {
				intervalMs: 1000,
				windowMs: 5000
			});
		});
		flushSync();
		return poll;
	}

	beforeEach(() => {
		vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
		flag.set('on', true);
		tick.mockReset();
	});
	afterEach(() => {
		cleanup?.();
		setHidden(false);
		vi.useRealTimers();
	});

	it('ticks on every interval', () => {
		mount();
		vi.advanceTimersByTime(3000);
		expect(tick).toHaveBeenCalledTimes(3);
	});

	it('skips ticks while the tab is hidden', () => {
		mount();
		setHidden(true);
		vi.advanceTimersByTime(3000);
		expect(tick).not.toHaveBeenCalled();
		setHidden(false);
		vi.advanceTimersByTime(1000);
		expect(tick).toHaveBeenCalledTimes(1);
	});

	it('stops at the window and reports expired and stopped', () => {
		const poll = mount();
		expect(poll.expired).toBe(false);
		vi.advanceTimersByTime(5000);
		expect(poll.expired).toBe(true);
		expect(poll.stopped).toBe(true);
		const before = tick.mock.calls.length;
		vi.advanceTimersByTime(10_000);
		expect(tick).toHaveBeenCalledTimes(before);
	});

	it('restart polls again; stopped stays true, expired resets', () => {
		const poll = mount();
		vi.advanceTimersByTime(5000);
		const before = tick.mock.calls.length;
		poll.restart();
		flushSync();
		expect(poll.expired).toBe(false);
		expect(poll.stopped).toBe(true);
		vi.advanceTimersByTime(2000);
		expect(tick).toHaveBeenCalledTimes(before + 2);
	});

	it('clears the interval and resets when active turns false', () => {
		const poll = mount();
		vi.advanceTimersByTime(5000);
		expect(poll.stopped).toBe(true);
		flag.set('on', false);
		flushSync();
		expect(poll.stopped).toBe(false);
		const before = tick.mock.calls.length;
		vi.advanceTimersByTime(10_000);
		expect(tick).toHaveBeenCalledTimes(before);
	});

	it('clears the interval on unmount', () => {
		mount();
		cleanup();
		vi.advanceTimersByTime(3000);
		expect(tick).not.toHaveBeenCalled();
	});
});
