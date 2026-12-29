import { render, screen, fireEvent } from '@testing-library/svelte';
import { describe, it, expect, vi } from 'vitest';
import EssentialsStep from './EssentialsStep.svelte';

describe('EssentialsStep', () => {
	const mockProps = {
		formData: {
			name: '',
			start: '',
			city_id: null,
			visibility: 'public',
			event_type: 'public',
			requires_ticket: false
		},
		validationErrors: {},
		organizationSlug: 'acme',
		onUpdate: vi.fn()
	};

	it('renders all required fields', () => {
		render(EssentialsStep, { props: mockProps });

		expect(screen.getByLabelText(/Event Name/i)).toBeInTheDocument();
		expect(screen.getByLabelText(/Start Date & Time/i)).toBeInTheDocument();
		// Location/city selection moved out of this step (it lives in the Details
		// step's Location section); the end date is the remaining required field.
		expect(screen.getByLabelText(/End Date & Time/i)).toBeInTheDocument();
	});

	it('calls onUpdate when name input changes', async () => {
		const onUpdate = vi.fn();
		render(EssentialsStep, {
			props: {
				...mockProps,
				onUpdate
			}
		});

		const nameInput = screen.getByLabelText(/Event Name/i);
		await fireEvent.input(nameInput, { target: { value: 'Test Event' } });

		expect(onUpdate).toHaveBeenCalledWith({ name: 'Test Event' });
	});

	it('has the fix target of the invitation-requests warning (DetailsStepWarnings, B2)', () => {
		render(EssentialsStep, { props: mockProps });

		const target = document.getElementById('event-type-private');
		expect(target).toHaveAttribute('name', 'event_type');
		expect(target).toHaveAttribute('value', 'private');
	});

	it('displays validation errors', () => {
		render(EssentialsStep, {
			props: {
				...mockProps,
				validationErrors: {
					name: 'Name is required',
					start: 'Start date is required'
				}
			}
		});

		expect(screen.getByText('Name is required')).toBeInTheDocument();
		expect(screen.getByText('Start date is required')).toBeInTheDocument();
	});

	it('shows all visibility options', () => {
		render(EssentialsStep, { props: mockProps });

		// "Public" renders for both the visibility and event_type radio groups
		expect(screen.getAllByText('Public')).toHaveLength(2);
		// Renders for both visibility and event_type radios
		expect(screen.getAllByText('Invitation only').length).toBeGreaterThan(0);
		expect(screen.getAllByText('Organization members only').length).toBeGreaterThan(0);
		expect(screen.getByText('Staff Only')).toBeInTheDocument();
	});

	it('is keyboard accessible', () => {
		render(EssentialsStep, { props: mockProps });

		const nameInput = screen.getByLabelText(/Event Name/i);
		nameInput.focus();
		expect(document.activeElement).toBe(nameInput);
	});
});
