import { fireEvent, render, screen } from '@testing-library/svelte';
import { describe, it, expect, vi } from 'vitest';
import { QueryClient } from '@tanstack/svelte-query';
import QueryClientTestWrapper from '$lib/test-utils/QueryClientTestWrapper.svelte';
import ResourceModal from './ResourceModal.svelte';

// The component's own selector for the controls it cycles through.
const FOCUSABLE =
	'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [contenteditable="true"], [tabindex]:not([tabindex="-1"])';

function renderModal(): { onClose: ReturnType<typeof vi.fn>; unmount: () => void } {
	const onClose = vi.fn();
	const { unmount } = render(QueryClientTestWrapper, {
		props: {
			client: new QueryClient(),
			component: ResourceModal,
			componentProps: {
				organizationSlug: 'acme',
				organizationId: 'org-1',
				initialEventIds: ['ev1'],
				onClose,
				onSuccess: vi.fn()
			}
		}
	});
	return { onClose, unmount };
}

function controls(): HTMLElement[] {
	const content = screen.getByRole('document');
	return Array.from(content.querySelectorAll<HTMLElement>(FOCUSABLE));
}

describe('ResourceModal keyboard focus', () => {
	it('moves focus into the dialog when it opens', () => {
		renderModal();
		expect(screen.getByRole('document').contains(document.activeElement)).toBe(true);
	});

	it('wraps Tab from the last control to the first, and Shift+Tab back', async () => {
		renderModal();
		const items = controls();
		const first = items[0];
		const last = items[items.length - 1];

		last.focus();
		await fireEvent.keyDown(last, { key: 'Tab' });
		expect(document.activeElement).toBe(first);

		await fireEvent.keyDown(first, { key: 'Tab', shiftKey: true });
		expect(document.activeElement).toBe(last);
	});

	it('leaves Tab and Escape to a nested dialog (portaled outside the form)', async () => {
		const { onClose } = renderModal();
		const nested = document.createElement('div');
		nested.setAttribute('role', 'dialog');
		const field = document.createElement('input');
		nested.appendChild(field);
		document.body.appendChild(nested);
		field.focus();

		await fireEvent.keyDown(field, { key: 'Tab' });
		expect(document.activeElement).toBe(field);

		await fireEvent.keyDown(field, { key: 'Escape' });
		expect(onClose).not.toHaveBeenCalled();
		nested.remove();
	});

	it('closes on Escape from inside the form', async () => {
		const { onClose } = renderModal();
		await fireEvent.keyDown(controls()[0], { key: 'Escape' });
		expect(onClose).toHaveBeenCalledTimes(1);
	});

	it('returns focus to the opener when it closes', () => {
		const opener = document.createElement('button');
		opener.textContent = 'Add Resource';
		document.body.appendChild(opener);
		opener.focus();

		const { unmount } = renderModal();
		expect(document.activeElement).not.toBe(opener);
		unmount();

		expect(document.activeElement).toBe(opener);
		opener.remove();
	});
});
