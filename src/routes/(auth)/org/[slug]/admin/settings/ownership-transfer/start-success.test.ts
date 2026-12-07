import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/svelte';
import { tick } from 'svelte';
import * as m from '$lib/paraglide/messages.js';

/**
 * After a successful start or owner cancel, the control the user activated unmounts
 * (the start form, or the status card with its cancel button). Keyboard focus must
 * move to the result message, not fall back to the page body.
 *
 * The rerender stands in for SvelteKit's `update()` reloading the page data. The
 * client-side path through `enhance` itself is covered by the E2E ownership-transfer
 * journey (j33), not here.
 */
vi.mock('$app/forms', () => ({ enhance: () => ({ destroy: vi.fn() }) }));

import Page from './+page.svelte';

const ORG = { id: 'org-1', name: 'Acme', slug: 'acme' };
const TRANSFER = {
	id: 't-1',
	organization: ORG,
	status: 'pending_confirmation',
	recipient_email: 'new@example.com',
	previous_owner_role: 'stay_staff',
	disconnect_integrations: false,
	created_at: '2026-12-06T10:00:00Z'
};

function props(transfer: unknown, form: unknown) {
	return {
		data: { organization: ORG, transfer, loadError: null, totpActive: false },
		form
	} as never;
}

describe('ownership transfer page: focus after a successful action', () => {
	it('moves focus to the result after a start', async () => {
		const view = render(Page, { props: props(null, null) });
		screen.getByRole('button', { name: /start the transfer/i }).focus();

		await view.rerender(props(TRANSFER, { action: 'start', started: true }));
		await tick();

		expect(screen.getByTestId('transfer-status-card')).toBeTruthy();
		expect(screen.queryByRole('button', { name: /start the transfer/i })).toBeNull();
		const message = screen.getByText(m['ownershipTransfer.owner.started']());
		expect(document.activeElement).toBe(message);
	});

	it('moves focus to the result after an owner cancel', async () => {
		const view = render(Page, { props: props(TRANSFER, null) });

		await view.rerender(props(null, { action: 'cancel', cancelled: true }));
		await tick();

		expect(screen.queryByTestId('transfer-status-card')).toBeNull();
		const message = screen.getByText(m['ownershipTransfer.owner.cancelled']());
		expect(document.activeElement).toBe(message);
	});

	it('does not take focus for a failed start', async () => {
		const view = render(Page, { props: props(null, null) });
		const button = screen.getByRole('button', { name: /start the transfer/i });
		button.focus();

		await view.rerender(props(null, { action: 'start', error: 'Refused.' }));
		await tick();

		expect(document.activeElement).toBe(button);
	});
});
