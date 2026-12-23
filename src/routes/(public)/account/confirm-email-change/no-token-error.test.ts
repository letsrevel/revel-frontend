import { render, screen } from '@testing-library/svelte';
import { describe, it, expect, vi } from 'vitest';
import * as m from '$lib/paraglide/messages.js';

const NATIVE_POST = '?/confirmEmailChange'; // the action name, no token
const location = vi.hoisted(() => ({ search: '' }));
vi.mock('$app/stores', () => ({
	page: {
		subscribe(fn: (v: { url: URL; data: Record<string, unknown> }) => void) {
			fn({
				url: new URL(`http://localhost/account/confirm-email-change${location.search}`),
				data: {}
			});
			return () => {
				// no-op: the URL never changes after render
			};
		}
	}
}));

import Page from './+page.svelte';

function renderWith(errorKey?: string, search = NATIVE_POST): void {
	location.search = search;
	render(Page, {
		props: { form: (errorKey ? { errors: { form: errorKey } } : null) as never }
	});
}

const invalidHeading = () =>
	screen.queryByRole('heading', { name: m['confirmEmailChange.invalidLink_heading']() });

describe('confirm-email-change errors, with and without a token in the URL', () => {
	it.each([
		['expired', m['confirmEmailChange.error_tokenExpired'], false],
		['used', m['confirmEmailChange.error_expired'], false],
		['emailTaken', m['confirmEmailChange.error_emailTaken'], false],
		['throttled', m['confirmEmailChange.error_throttled'], true],
		['generic', m['confirmEmailChange.error_generic'], true]
	])('shows the %s error and no form', (key, message, retryable) => {
		renderWith(key);
		expect(screen.getByRole('alert')).toHaveTextContent(message());
		expect(invalidHeading()).toBeNull();
		expect(document.querySelector('form')).toBeNull();
		expect(screen.queryByRole('region')).toBeNull();
		expect(
			screen.queryByText(m['confirmEmailChange.confirm_intro']({ brand: 'Revel' }))
		).toBeNull();
		expect(screen.queryByText(m['ownershipTransfer.link.reopenHint']()) !== null).toBe(retryable);
	});

	it('still shows "invalid link" without a form error', () => {
		renderWith();
		expect(invalidHeading()).toBeInTheDocument();
		expect(screen.queryByRole('alert')).toBeNull();
	});

	it('keeps the form and the warning, without the reopen hint, while the URL has the token', () => {
		renderWith('throttled', '?token=t');
		expect(screen.getByRole('alert')).toHaveTextContent(m['confirmEmailChange.error_throttled']());
		expect(
			screen.getByRole('button', { name: m['confirmEmailChange.confirm_submit']() })
		).toBeInTheDocument();
		expect(document.querySelector('input[name="token"]')).toHaveValue('t');
		expect(
			screen.getByRole('region', { name: m['confirmEmailChange.confirm_warningTitle']() })
		).toBeInTheDocument();
		expect(screen.queryByText(m['ownershipTransfer.link.reopenHint']())).toBeNull();
	});
});
