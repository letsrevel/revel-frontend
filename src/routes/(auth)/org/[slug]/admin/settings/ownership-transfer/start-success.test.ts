import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/svelte';
import { tick } from 'svelte';
import type { SubmitFunction } from '@sveltejs/kit';

/**
 * The success path of "Start the transfer": the action succeeds, `update()` reloads
 * the page data with the new open transfer, the start form unmounts and the status
 * card replaces it. Nothing in the form's result callback may run against the
 * unmounted form (the E2E run once showed the error page here).
 */
const captured: { submit: SubmitFunction | null } = { submit: null };
vi.mock('$app/forms', () => ({
	enhance: (_form: HTMLFormElement, submit: SubmitFunction) => {
		captured.submit = submit;
		return { destroy: vi.fn() };
	}
}));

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

describe('ownership transfer page: start success', () => {
	it('swaps the form for the status card without touching the unmounted form', async () => {
		const errors: unknown[] = [];
		const onError = (event: ErrorEvent): void => {
			errors.push(event.error);
		};
		window.addEventListener('error', onError);

		const view = render(Page, { props: props(null, null) });
		const submit = captured.submit;
		if (!submit) throw new Error('enhance was not attached');

		const formEl = document.querySelector('form') as HTMLFormElement;
		const after = await submit({
			action: new URL('http://localhost/?/start'),
			formData: new FormData(formEl),
			formElement: formEl,
			controller: new AbortController(),
			submitter: null,
			cancel: vi.fn()
		} as never);
		expect(typeof after).toBe('function');

		// update() = SvelteKit reloading the data: the new open transfer arrives.
		const update = vi.fn(async () => {
			await view.rerender(props(TRANSFER, { action: 'start', started: true }));
			await tick();
		});
		await (after as (opts: unknown) => Promise<void>)({
			action: new URL('http://localhost/?/start'),
			formData: new FormData(),
			formElement: formEl,
			result: { type: 'success', status: 200, data: { action: 'start', started: true } },
			update
		});
		await tick();

		window.removeEventListener('error', onError);
		expect(update).toHaveBeenCalledTimes(1);
		expect(errors).toEqual([]);
		expect(screen.getByTestId('transfer-status-card')).toBeTruthy();
		expect(screen.queryByRole('button', { name: /start the transfer/i })).toBeNull();
	});
});
