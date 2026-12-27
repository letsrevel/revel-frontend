import { render, screen, waitFor, within } from '@testing-library/svelte';
import { userEvent } from '@testing-library/user-event';
import { describe, it, expect } from 'vitest';
import TierFormAvailabilitySection from './TierFormAvailabilitySection.svelte';
import * as m from '$lib/paraglide/messages.js';
import { resetDismissedForTests } from '$lib/utils/admin-warnings/dismissed.svelte';

function renderSection(
	totalQuantity: string,
	eventCapacity: number | null,
	saveError: unknown = null
): ReturnType<typeof render> {
	return render(TierFormAvailabilitySection, {
		props: {
			totalQuantity,
			salesStartAt: '',
			salesEndAt: '',
			salesStartReadback: '',
			salesEndReadback: '',
			visibility: 'public' as const,
			purchasableBy: 'public' as const,
			restrictVisibilityToLinkedInvitations: false,
			restrictPurchaseToLinkedInvitations: false,
			restrictedToMembershipTiersIds: [],
			excludedMembershipTiersIds: [],
			membershipTiers: [],
			salesPaused: false,
			eventCapacity,
			saveError,
			isPending: false
		}
	});
}

describe('TierFormAvailabilitySection event-capacity warning', () => {
	it('warns and wires aria-describedby when quantity exceeds the event capacity', () => {
		renderSection('40', 30);

		const warning = screen.getByTestId('tier-capacity-warning');
		expect(warning).toHaveTextContent('capped at 30 attendees');
		expect(warning).toHaveTextContent('quantity is 40');
		const input = document.getElementById('total-quantity') as HTMLInputElement;
		const describedBy = (input.getAttribute('aria-describedby') ?? '').split(' ');
		expect(describedBy).toContain('total-quantity-hint');
		expect(describedBy).toContain(warning.id);
		expect(document.getElementById('total-quantity-hint')).toBeInTheDocument();
	});

	it.each([
		['quantity below capacity', '20', 30],
		['quantity equal to capacity', '30', 30],
		['unlimited tier on a capped event', '', 30],
		['uncapped event', '40', null]
	])('shows no warning for %s', (_label, quantity, capacity) => {
		renderSection(quantity, capacity);

		expect(screen.queryByTestId('tier-capacity-warning')).not.toBeInTheDocument();
		const input = document.getElementById('total-quantity') as HTMLInputElement;
		expect(input.getAttribute('aria-describedby')).toBe('total-quantity-hint');
	});

	// TierForm saves `parseInt(totalQuantity)`; the warning must judge that same value.
	it('judges the quantity as it will be saved (parseInt)', () => {
		renderSection('40.9', 30);
		expect(screen.getByTestId('tier-capacity-warning')).toHaveTextContent('quantity is 40.');
	});

	it('does not warn on "1e2", which saves as 1', () => {
		renderSection('1e2', 30);
		expect(screen.queryByTestId('tier-capacity-warning')).not.toBeInTheDocument();
	});
});

describe('TierFormAvailabilitySection D3 warning (#1314)', () => {
	function renderAudience(purchasableBy: string, tierId?: string): void {
		render(TierFormAvailabilitySection, {
			props: {
				totalQuantity: '',
				salesStartAt: '',
				salesEndAt: '',
				salesStartReadback: '',
				salesEndReadback: '',
				visibility: 'public' as const,
				purchasableBy: purchasableBy as 'members',
				restrictVisibilityToLinkedInvitations: false,
				restrictPurchaseToLinkedInvitations: false,
				restrictedToMembershipTiersIds: [],
				excludedMembershipTiersIds: [],
				membershipTiers: [],
				salesPaused: false,
				isPending: false,
				tierId
			}
		});
	}

	it('shows for a public tier that only members can buy, with a fix link', () => {
		renderAudience('members');
		const list = screen.getByTestId('tier-audience-warnings');
		expect(list.querySelector('li')).not.toBeNull();
		expect(screen.getByRole('link', { name: m['adminWarnings.fixVisibility']() })).toHaveAttribute(
			'href',
			'#visibility'
		);
	});

	it('moves focus to the visibility select after a dismiss', async () => {
		localStorage.clear();
		resetDismissedForTests();
		const user = userEvent.setup();
		renderAudience('members', 'tier-1');
		await user.click(within(screen.getByTestId('tier-audience-warnings')).getByRole('button'));
		await waitFor(() => expect(document.getElementById('visibility')).toHaveFocus());
	});

	it('is hidden for non_members', () => {
		renderAudience('non_members');
		expect(screen.getByTestId('tier-audience-warnings').querySelector('li')).toBeNull();
	});
});

describe('TierFormAvailabilitySection total_quantity save error (#1770)', () => {
	it('marks the input invalid and points it at the error text', () => {
		renderSection('5', null, { errors: { total_quantity: ['Must be a multiple of 2.'] } });

		const input = document.getElementById('total-quantity') as HTMLInputElement;
		expect(input).toHaveAttribute('aria-invalid', 'true');
		const describedBy = (input.getAttribute('aria-describedby') ?? '').split(' ');
		expect(describedBy).toEqual(['total-quantity-hint', 'total-quantity-error']);
	});

	it('is not invalid without a total_quantity error', () => {
		renderSection('5', null, { errors: { name: ['Required.'] } });

		const input = document.getElementById('total-quantity') as HTMLInputElement;
		expect(input).not.toHaveAttribute('aria-invalid');
		expect(input.getAttribute('aria-describedby')).toBe('total-quantity-hint');
	});
});

describe('TierFormAvailabilitySection note that limits skip owners and staff', () => {
	const note = () => screen.queryByText(m['tierForm.limitsSkipStaff']());
	function renderAudience(purchasableBy: 'public' | 'members' | 'invited'): void {
		render(TierFormAvailabilitySection, {
			props: {
				totalQuantity: '',
				salesStartAt: '',
				salesEndAt: '',
				salesStartReadback: '',
				salesEndReadback: '',
				visibility: 'public' as const,
				purchasableBy,
				restrictVisibilityToLinkedInvitations: false,
				restrictPurchaseToLinkedInvitations: false,
				restrictedToMembershipTiersIds: [],
				excludedMembershipTiersIds: [],
				membershipTiers: [],
				salesPaused: false,
				isPending: false
			}
		});
	}

	it.each(['members', 'invited'] as const)('describes the select for a %s tier', (choice) => {
		renderAudience(choice);
		expect(note()).toBeInTheDocument();
		expect(document.getElementById('purchasable-by')).toHaveAccessibleDescription(
			m['tierForm.limitsSkipStaff']()
		);
	});

	it('is gone for a public tier', () => {
		renderAudience('public');
		expect(note()).not.toBeInTheDocument();
		expect(document.getElementById('purchasable-by')).not.toHaveAttribute('aria-describedby');
	});
});
