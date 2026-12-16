import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { describe, it, expect } from 'vitest';
import TierFormGroupSection from './TierFormGroupSection.svelte';

type Overrides = Partial<{
	peoplePerTicket: number;
	requireGuestNames: boolean;
	totalQuantity: string;
	seatAssignmentMode: 'none' | 'random' | 'user_choice';
	grantsMembership: boolean;
	quantitySold: number;
	saveError: unknown;
}>;

function renderSection(overrides: Overrides = {}) {
	return render(TierFormGroupSection, {
		props: {
			peoplePerTicket: 1,
			requireGuestNames: false,
			totalQuantity: '',
			seatAssignmentMode: 'none' as const,
			grantsMembership: false,
			quantitySold: 0,
			isPending: false,
			...overrides
		}
	});
}

const sizeInput = () => screen.getByRole('spinbutton', { name: 'People per ticket' });

describe('TierFormGroupSection', () => {
	it('renders an enabled size input and hides the names switch at N = 1', () => {
		renderSection();
		expect(sizeInput()).toBeEnabled();
		expect(sizeInput()).toHaveValue(1);
		expect(
			screen.queryByRole('checkbox', { name: /name of every person in the group/i })
		).not.toBeInTheDocument();
	});

	it('says only the buyer is checked against the event gates when N > 1', () => {
		const a = renderSection();
		expect(screen.queryByText(/Only the buyer is checked/i)).not.toBeInTheDocument();
		a.unmount();
		renderSection({ peoplePerTicket: 4 });
		expect(
			screen.getByText(
				"Only the buyer is checked against the event's requirements and questionnaire. The other people are not."
			)
		).toBeInTheDocument();
	});

	it('keeps the size editable above 1 under seating or grant, and still warns', () => {
		renderSection({ peoplePerTicket: 4, seatAssignmentMode: 'best_available' as never });
		expect(sizeInput()).toBeEnabled();
		expect(sizeInput()).toHaveAccessibleDescription(/seat/i);
	});

	it('locks the size at 1 under seating, and always once tickets are sold', () => {
		const a = renderSection({ seatAssignmentMode: 'best_available' as never });
		expect(sizeInput()).toBeDisabled();
		a.unmount();
		renderSection({ peoplePerTicket: 4, quantitySold: 2 });
		expect(sizeInput()).toBeDisabled();
	});

	it('shows the names switch when N > 1 and the places hint with a quantity', () => {
		renderSection({ peoplePerTicket: 4, totalQuantity: '22' });
		expect(
			screen.getByRole('checkbox', { name: /name of every person in the group/i })
		).toBeInTheDocument();
		expect(screen.getByText(/groups of 4, 5 groups can be sold/i)).toBeInTheDocument();
	});

	it('shows the switch after the user raises the size', async () => {
		renderSection();
		const user = userEvent.setup();
		await user.clear(sizeInput());
		await user.type(sizeInput(), '3');
		expect(
			screen.getByRole('checkbox', { name: /name of every person in the group/i })
		).toBeInTheDocument();
	});

	it.each([
		['sold tickets', { quantitySold: 3 }, /cannot change the group size after tickets/i],
		['seating', { seatAssignmentMode: 'random' as const }, /not available with seating/i],
		['a membership grant', { grantsMembership: true }, /not available when the tier grants/i]
	])('disables the input and explains it for %s', (_label, overrides, reason) => {
		renderSection(overrides);
		expect(sizeInput()).toBeDisabled();
		const describedBy = (sizeInput().getAttribute('aria-describedby') ?? '').split(' ');
		const reasonEl = screen.getByText(reason);
		expect(describedBy).toContain(reasonEl.id);
	});

	it('shows the people_per_ticket save error with aria-invalid', () => {
		renderSection({
			saveError: { errors: { people_per_ticket: ['Not allowed with seating.'] } }
		});
		expect(sizeInput()).toHaveAttribute('aria-invalid', 'true');
		const error = screen.getByText('Not allowed with seating.');
		expect((sizeInput().getAttribute('aria-describedby') ?? '').split(' ')).toContain(error.id);
	});

	it('shows the total_quantity save error', () => {
		renderSection({
			saveError: { errors: { total_quantity: ['Must be a multiple of 4.'] } }
		});
		// TierFormAvailabilitySection's total-quantity input references this id.
		expect(screen.getByText('Must be a multiple of 4.')).toHaveAttribute(
			'id',
			'total-quantity-error'
		);
		expect(sizeInput()).not.toHaveAttribute('aria-invalid');
	});
});
