import { render, screen } from '@testing-library/svelte';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { tick } from 'svelte';
import * as m from '$lib/paraglide/messages.js';

const nav = vi.hoisted(() => ({ href: '' }));
vi.mock('$app/state', () => ({
	page: {
		get url() {
			return new URL(nav.href);
		}
	}
}));

import TransferLinkAction from './TransferLinkAction.svelte';

function mount(form: Record<string, unknown> | null = null) {
	return render(TransferLinkAction, {
		props: {
			action: 'confirm',
			title: 'T',
			intro: 'I',
			submitLabel: 'Confirm the transfer',
			successTitle: 'Done title',
			successBody: 'Done body',
			form
		}
	});
}

let replaceState: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
	replaceState = vi.spyOn(window.history, 'replaceState').mockImplementation(() => undefined);
	replaceState.mockClear();
	nav.href = 'http://localhost/ownership-transfer/confirm?token=secret-1&keep=1#x';
});

describe('TransferLinkAction', () => {
	it('puts the token in a hidden field and strips it from the address bar, keeping other params', () => {
		mount();
		const hidden = document.querySelector<HTMLInputElement>('input[name="token"]');
		expect(hidden?.value).toBe('secret-1');
		expect(replaceState).toHaveBeenCalledTimes(1);
		const url = replaceState.mock.calls[0][2];
		expect(url).toBe('/ownership-transfer/confirm?keep=1#x');
		expect(url).not.toContain('secret-1');
	});

	it('shows the incomplete-link state and no form without a token', () => {
		nav.href = 'http://localhost/ownership-transfer/confirm';
		mount();
		expect(screen.getByText(m['ownershipTransfer.link.missingTitle']())).toBeTruthy();
		expect(screen.queryByRole('button')).toBeNull();
		expect(replaceState).not.toHaveBeenCalled();
	});

	it('shows the action failure instead of the missing-link state when the token is gone', () => {
		nav.href = 'http://localhost/ownership-transfer/confirm';
		mount({ error: 'Link is expired' });
		expect(screen.getByRole('alert').textContent).toContain('Link is expired');
		expect(screen.queryByText(m['ownershipTransfer.link.missingTitle']())).toBeNull();
		expect(screen.getByText(m['ownershipTransfer.link.reopenHint']())).toBeTruthy();
	});

	it('shows a failure in a role=alert region', () => {
		mount({ error: 'Link is bad' });
		expect(screen.getByRole('alert').textContent).toContain('Link is bad');
	});

	it('moves focus to the success title, which is not also a live region', async () => {
		mount({ success: true });
		await tick();
		const title = screen.getByRole('heading', { level: 1 });
		expect(title.textContent).toContain('Done title');
		expect(document.activeElement).toBe(title);
		expect(title).toHaveAccessibleDescription(/Done body/);
		expect(screen.queryByRole('status')).toBeNull();
	});
});
