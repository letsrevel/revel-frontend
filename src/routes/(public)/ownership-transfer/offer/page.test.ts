import { render, screen, fireEvent } from '@testing-library/svelte';
import { describe, it, expect, vi, beforeEach } from 'vitest';

const nav = vi.hoisted(() => ({ replaceState: vi.fn() }));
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
			return new URL('http://localhost/ownership-transfer/offer?token=offer-secret');
		}
	}
}));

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

beforeEach(() => nav.replaceState.mockReset());

describe('offer page', () => {
	it('strips the token from the address bar after mount', () => {
		mount(ready());
		expect(nav.replaceState).toHaveBeenCalledWith('/ownership-transfer/offer', {});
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

	it('shows the success status after accepting', () => {
		mount(ready(), { success: true, done: 'accepted', completesAt: null });
		expect(screen.getByRole('status').textContent).toContain('You accepted the offer');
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
});
