import { render, screen, fireEvent } from '@testing-library/svelte';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { tick } from 'svelte';

vi.mock('$app/state', () => ({
	page: {
		get url() {
			return new URL('http://localhost/ownership-transfer/offer?token=offer-secret&keep=1#x');
		}
	}
}));

vi.mock('$app/forms', () => ({
	applyAction: vi.fn(),
	enhance: (form: HTMLFormElement, submit: (o: { cancel: () => void }) => unknown) => {
		const onSubmit = (e: Event) => {
			e.preventDefault();
			// The request never returns: the callback is not run.
			submit({ cancel: () => undefined });
		};
		form.addEventListener('submit', onSubmit);
		return { destroy: () => form.removeEventListener('submit', onSubmit) };
	}
}));

import * as m from '$lib/paraglide/messages.js';
import Page from './+page.svelte';

const OFFER = {
	organization: { id: 'o1', name: 'Night Club', slug: 'night-club', logo: null },
	from_name: 'Alex',
	previous_owner_role: 'stay_staff' as const,
	expires_at: '2026-12-20T10:00:00Z',
	connected_integrations: ['Eventbrite']
};

function mount(data: Record<string, unknown>, form: Record<string, unknown> | null = null) {
	return render(Page, { props: { data: data as never, form: form as never } });
}

const ready = (over: Record<string, unknown> = {}) => ({
	state: 'ready',
	signedIn: true,
	totpActive: false,
	offer: OFFER,
	...over
});

let replaceState: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
	replaceState = vi.spyOn(window.history, 'replaceState').mockImplementation(() => undefined);
	replaceState.mockClear();
});

describe('offer page', () => {
	it('strips the token from the address bar after mount', () => {
		mount(ready());
		expect(replaceState).toHaveBeenCalledTimes(1);
		const url = replaceState.mock.calls[0][2] as string;
		expect(url).toBe('/ownership-transfer/offer?keep=1#x');
		expect(url).not.toContain('offer-secret');
	});

	it('names the sender and the organization', () => {
		mount(ready());
		expect(
			screen.getByText(/Alex wants to transfer the ownership of Night Club to you/)
		).toBeTruthy();
	});

	it('uses the variant without a name when from_name is null', () => {
		mount(ready({ offer: { ...OFFER, from_name: null } }));
		expect(
			screen.getByText(/The owner wants to transfer the ownership of Night Club/)
		).toBeTruthy();
	});

	it('signed out: sign-in and register links carry the token in the returnUrl, no accept form', () => {
		mount(ready({ signedIn: false }));
		const signIn = screen.getByRole('link', { name: /sign in/i }) as HTMLAnchorElement;
		expect(decodeURIComponent(signIn.getAttribute('href') ?? '')).toContain(
			'returnUrl=/ownership-transfer/offer?token=offer-secret'
		);
		expect(screen.getByRole('link', { name: /register/i })).toBeTruthy();
		expect(screen.queryByRole('button', { name: /accept the offer/i })).toBeNull();
		expect(screen.getByRole('button', { name: /decline the offer/i })).toBeTruthy();
	});

	it('signed in: shows the acknowledge checkbox, integration choice and no OTP without 2FA', () => {
		mount(ready());
		expect(screen.getByRole('checkbox')).toBeTruthy();
		expect(screen.getAllByRole('radio')).toHaveLength(2);
		expect(screen.queryByText(/two-factor code$/i)).toBeNull();
		expect(document.querySelector('input[name="token"]')).toBeTruthy();
	});

	it('shows the OTP field when 2FA is active', () => {
		mount(ready({ totpActive: true }));
		expect(screen.getByText('Two-factor code')).toBeTruthy();
	});

	it('hides the radio choice when the previous owner leaves', () => {
		mount(ready({ offer: { ...OFFER, previous_owner_role: 'leave' } }));
		expect(screen.queryAllByRole('radio')).toHaveLength(0);
		expect(screen.getByText(/The previous owner leaves the organization/)).toBeTruthy();
	});

	it('shows an accept failure in a role=alert region', () => {
		mount(ready(), { error: 'Addresses differ', code: 'email_mismatch' });
		expect(screen.getByRole('alert').textContent).toContain('Addresses differ');
	});

	it('signed out: shows a refused decline in a role=alert region', () => {
		mount(ready({ signedIn: false }), { error: 'Link already used', action: 'decline' });
		expect(screen.getByRole('alert').textContent).toContain('Link already used');
	});

	it('signed in: shows a refused decline once, not twice', () => {
		mount(ready(), { error: 'Link already used', action: 'decline' });
		expect(screen.getAllByText('Link already used')).toHaveLength(1);
	});

	it('shows the action failure when the no-JS re-render lost the token', () => {
		mount({ state: 'missing', signedIn: true }, { error: 'Offer expired' });
		expect(screen.getByRole('alert').textContent).toContain('Offer expired');
		expect(screen.queryByText(m['ownershipTransfer.link.missingTitle']())).toBeNull();
		// The link may still be valid (e.g. the session ended): neutral title, reopen hint.
		expect(screen.queryByText(m['ownershipTransfer.link.invalidTitle']())).toBeNull();
		expect(screen.getByText(m['ownershipTransfer.link.errorTitle']())).toBeTruthy();
		expect(screen.getByText(m['ownershipTransfer.link.reopenHint']())).toBeTruthy();
	});

	it('moves focus to the success title after accepting', async () => {
		mount(ready(), { success: true, done: 'accepted', completesAt: null });
		await tick();
		const title = screen.getByRole('heading', { level: 1 });
		expect(title.textContent).toContain(m['ownershipTransfer.offer.acceptedTitle']());
		// The focused block is the announcement: it is not also a live region.
		const focused = document.activeElement as HTMLElement;
		expect(focused).toBe(title);
		// The body is read with the title: the h1 is described by the subtitle.
		expect(focused).toHaveAccessibleDescription(m['ownershipTransfer.offer.acceptedBody']());
		expect(screen.queryByRole('status')).toBeNull();
	});

	it('moves focus to the success title after declining', async () => {
		mount(ready(), { success: true, done: 'declined' });
		await tick();
		const title = screen.getByRole('heading', { level: 1 });
		expect(title.textContent).toContain(m['ownershipTransfer.offer.declinedTitle']());
		expect(document.activeElement).toBe(title);
		expect(screen.queryByRole('status')).toBeNull();
	});

	it('does not move focus on the offer itself', async () => {
		mount(ready());
		await tick();
		expect(document.activeElement).toBe(document.body);
	});

	it('opens a confirm dialog before declining', async () => {
		mount(ready());
		await fireEvent.click(screen.getByRole('button', { name: /decline the offer/i }));
		expect(await screen.findByTestId('confirm-dialog')).toBeTruthy();
	});

	it('shows the error state for an invalid link', () => {
		mount({ state: 'error', signedIn: false, message: 'Link gone' });
		expect(screen.getByText('Link gone')).toBeTruthy();
	});

	it('disables decline while the accept request is pending', async () => {
		const { container } = mount(ready());
		const accept = screen.getByRole('button', { name: /accept the offer/i });
		const decline = screen.getByRole('button', { name: /decline the offer/i });
		expect(decline).toBeEnabled();
		await fireEvent.submit(container.querySelector('form[action="?/accept"]') as HTMLFormElement);
		expect(decline).toBeDisabled();
		expect(accept).toBeDisabled();
	});

	it('disables accept while the decline request is pending', async () => {
		const { container } = mount(ready());
		const accept = screen.getByRole('button', { name: /accept the offer/i });
		await fireEvent.submit(container.querySelector('form[action="?/decline"]') as HTMLFormElement);
		expect(accept).toBeDisabled();
		expect(screen.getByRole('button', { name: /decline the offer/i })).toBeDisabled();
	});
});
