import { render, screen } from '@testing-library/svelte';
import { describe, it, expect, vi } from 'vitest';
import * as m from '$lib/paraglide/messages.js';
import CartEmailConfirmation from './CartEmailConfirmation.svelte';

describe('CartEmailConfirmation', () => {
	const email = 'ann@example.com';
	const free = m['guest_attendance.ticket_email_sent_body']({ email });
	const paid = m['guest_attendance.paid_email_sent_body']({ email });

	it('says for a paid cart that the link leads to the payment, for one hour', () => {
		render(CartEmailConfirmation, { props: { open: true, email, paid: true, onClose: vi.fn() } });
		expect(screen.getByRole('dialog')).toHaveAccessibleDescription(paid);
		expect(paid).toMatch(/one hour.*payment.*Nothing is reserved/);
	});

	it('keeps the text of a free or offline cart', () => {
		render(CartEmailConfirmation, { props: { open: true, email, onClose: vi.fn() } });
		expect(screen.getByRole('dialog')).toHaveAccessibleDescription(free);
	});
});
