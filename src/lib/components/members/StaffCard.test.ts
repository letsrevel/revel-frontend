import { describe, it, expect, vi, afterEach } from 'vitest';
import { setLocale } from '$lib/paraglide/runtime.js';
import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import StaffCard from './StaffCard.svelte';
import type { OrganizationStaffSchema } from '$lib/api/generated/types.gen';

const staff = {
	id: 'staff-1',
	staff_since: '2024-01-01T00:00:00Z',
	user: { id: 'u1', first_name: 'Ada', last_name: 'Lovelace', email: 'ada@example.com' },
	permissions: { default: {} }
} as unknown as OrganizationStaffSchema;

function renderCard(onRemove = vi.fn()) {
	render(StaffCard, {
		props: {
			staff,
			canRemove: true,
			canEditPermissions: false,
			onRemove,
			onEditPermissions: vi.fn()
		}
	});
	return onRemove;
}

describe('StaffCard remove', () => {
	it('reports the intent to the list owner, which owns the confirmation dialog', async () => {
		const user = userEvent.setup();
		const onRemove = renderCard();

		await user.click(screen.getByRole('button', { name: /Remove Ada Lovelace from staff/ }));

		expect(onRemove).toHaveBeenCalledExactlyOnceWith(staff);
		expect(screen.queryByRole('dialog')).toBeNull();
	});
});

describe('StaffCard locale', () => {
	afterEach(() => setLocale('en', { reload: false }));

	it('localizes the aria-labels, count and relative date in German', () => {
		setLocale('de', { reload: false });
		render(StaffCard, {
			props: {
				staff,
				canRemove: true,
				canEditPermissions: true,
				onRemove: vi.fn(),
				onEditPermissions: vi.fn()
			}
		});

		expect(
			screen.getByRole('button', { name: 'Ada Lovelace aus dem Team entfernen' })
		).toBeInTheDocument();
		expect(
			screen.getByRole('button', { name: 'Berechtigungen für Ada Lovelace bearbeiten' })
		).toBeInTheDocument();
		expect(screen.getByText('0 Berechtigungen erteilt')).toBeInTheDocument();
		expect(screen.getByText(/^vor .+ dem Team beigetreten$/)).toBeInTheDocument();
	});
});

describe('StaffCard phone number', () => {
	function renderWith(phone: string | null) {
		return render(StaffCard, {
			props: {
				staff: { ...staff, user: { ...staff.user, phone_number: phone } },
				canRemove: false,
				canEditPermissions: false,
				onRemove: vi.fn(),
				onEditPermissions: vi.fn()
			}
		});
	}

	it('shows the number when there is one', () => {
		renderWith('+436601234567');
		expect(screen.getByText(/📞 \+436601234567/)).toBeInTheDocument();
	});

	it('shows no phone icon when the number is null', () => {
		const { container } = renderWith(null);
		expect(container).not.toHaveTextContent('📞');
	});
});
