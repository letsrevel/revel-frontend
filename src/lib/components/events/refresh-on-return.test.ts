import { render } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { tick } from 'svelte';
import Harness from './RefreshOnReturnHarness.test.svelte';

const refresh = vi.fn().mockResolvedValue(undefined);

/** The document came with this navigation type. */
function loadedBy(type: string, name = window.location.href): void {
	// jsdom has no navigation timing.
	Object.defineProperty(performance, 'getEntriesByType', {
		configurable: true,
		value: () => [{ type, name }]
	});
}

function pageShow(persisted: boolean): void {
	const event = new Event('pageshow');
	Object.defineProperty(event, 'persisted', { value: persisted });
	window.dispatchEvent(event);
}

describe('refreshOnReturn', () => {
	beforeEach(() => refresh.mockClear());
	afterEach(() => Reflect.deleteProperty(performance, 'getEntriesByType'));

	it('asks once after a back step, and only when the session is restored', async () => {
		loadedBy('back_forward');
		const { rerender } = render(Harness, { props: { signedIn: false, refresh } });
		await tick();
		expect(refresh).not.toHaveBeenCalled();

		await rerender({ signedIn: true });
		expect(refresh).toHaveBeenCalledTimes(1);

		// The browser gives this event after each load.
		pageShow(false);
		await rerender({ signedIn: false });
		await rerender({ signedIn: true });
		expect(refresh).toHaveBeenCalledTimes(1);
	});

	it('asks once for each return from the back/forward cache', async () => {
		loadedBy('navigate');
		render(Harness, { props: { signedIn: true, refresh } });
		await tick();
		expect(refresh).not.toHaveBeenCalled();

		pageShow(true);
		await tick();
		expect(refresh).toHaveBeenCalledTimes(1);
		pageShow(true);
		await tick();
		expect(refresh).toHaveBeenCalledTimes(2);
	});

	it('does not ask for a guest', async () => {
		loadedBy('back_forward');
		render(Harness, { props: { signedIn: false, refresh } });
		pageShow(true);
		await tick();
		expect(refresh).not.toHaveBeenCalled();
	});

	it('does not ask on another page of the app after a back step', async () => {
		loadedBy('back_forward', `${window.location.origin}/another-page`);
		render(Harness, { props: { signedIn: true, refresh } });
		await tick();
		expect(refresh).not.toHaveBeenCalled();
	});
});
