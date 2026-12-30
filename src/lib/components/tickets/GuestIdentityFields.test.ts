import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import GuestIdentityFields from './GuestIdentityFields.svelte';
import { GuestIdentity, guestIdentityError } from './guest-identity.svelte';
import { buildGuestCartCheckoutParams } from './cart-payload';

function setup() {
	const identity = new GuestIdentity();
	render(GuestIdentityFields, {
		props: { identity, requireTicketNames: true, isProcessing: false, idPrefix: 'guest' }
	});
	return {
		identity,
		user: userEvent.setup(),
		email: screen.getByLabelText(/email/i),
		firstName: screen.getByLabelText(/first name/i),
		lastName: screen.getByLabelText(/last name/i)
	};
}

describe('GuestIdentityFields', () => {
	it('keeps the spaces a guest types in their name, and sends it trimmed', async () => {
		const { identity, user, email, firstName, lastName } = setup();

		await user.type(email, 'guest@example.com');
		await user.type(firstName, ' Mary Jane ');
		await user.type(lastName, 'De Luca ');

		expect(firstName).toHaveValue(' Mary Jane ');
		expect(lastName).toHaveValue('De Luca ');
		expect(guestIdentityError(identity, true)).toBeNull();
		expect(buildGuestCartCheckoutParams([], identity, '', null)).toMatchObject({
			email: 'guest@example.com',
			first_name: 'Mary Jane',
			last_name: 'De Luca'
		});
	});

	it('refuses a name that is only spaces', async () => {
		const { identity, user, email, firstName, lastName } = setup();

		await user.type(email, 'guest@example.com');
		await user.type(firstName, '   ');
		await user.type(lastName, 'De Luca');

		expect(guestIdentityError(identity, true)).toBe('names');
	});
});
