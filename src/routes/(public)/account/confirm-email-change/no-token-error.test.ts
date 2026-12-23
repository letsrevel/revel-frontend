import { render, screen } from '@testing-library/svelte';
import { describe, it, expect, vi } from 'vitest';
import * as m from '$lib/paraglide/messages.js';

// The URL after a native (no-JavaScript) POST: the action name, no token.
vi.mock('$app/stores', () => ({
	page: {
		subscribe(fn: (v: { url: URL; data: Record<string, unknown> }) => void) {
			fn({
				url: new URL('http://localhost/account/confirm-email-change?/confirmEmailChange'),
				data: {}
			});
			return () => {
				// no-op: the URL never changes after render
			};
		}
	}
}));

import Page from './+page.svelte';

function renderWith(errorKey?: string): void {
	render(Page, {
		props: { form: (errorKey ? { errors: { form: errorKey } } : null) as never }
	});
}

const invalidHeading = () =>
	screen.queryByRole('heading', { name: m['confirmEmailChange.invalidLink_heading']() });

describe('confirm-email-change after a native POST (no token in the URL)', () => {
	it.each([
		['expired', m['confirmEmailChange.error_tokenExpired'], false],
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
});
