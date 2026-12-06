import { render, screen } from '@testing-library/svelte';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import * as m from '$lib/paraglide/messages.js';

const nav = vi.hoisted(() => ({ replaceState: vi.fn(), href: '' }));
vi.mock('$app/navigation', () => ({
	replaceState: nav.replaceState,
	goto: vi.fn(),
	invalidateAll: vi.fn(),
	beforeNavigate: vi.fn(),
	afterNavigate: vi.fn()
}));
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

beforeEach(() => {
	nav.replaceState.mockReset();
	nav.href = 'http://localhost/ownership-transfer/confirm?token=secret-1&keep=1#x';
});

describe('TransferLinkAction', () => {
	it('puts the token in a hidden field and strips it from the address bar, keeping other params', () => {
		mount();
		const hidden = document.querySelector<HTMLInputElement>('input[name="token"]');
		expect(hidden?.value).toBe('secret-1');
		expect(nav.replaceState).toHaveBeenCalledTimes(1);
		const [url] = nav.replaceState.mock.calls[0];
		expect(url).toBe('/ownership-transfer/confirm?keep=1#x');
		expect(url).not.toContain('secret-1');
	});

	it('shows the incomplete-link state and no form without a token', () => {
		nav.href = 'http://localhost/ownership-transfer/confirm';
		mount();
		expect(screen.getByText(m['ownershipTransfer.link.missingTitle']())).toBeTruthy();
		expect(screen.queryByRole('button')).toBeNull();
		expect(nav.replaceState).not.toHaveBeenCalled();
	});

	it('shows a failure in a role=alert region', () => {
		mount({ error: 'Link is bad' });
		expect(screen.getByRole('alert').textContent).toContain('Link is bad');
	});

	it('shows the success text in a polite status region', () => {
		mount({ success: true });
		expect(screen.getByRole('status').textContent).toContain('Done title');
	});
});
