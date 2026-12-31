import { render, screen, fireEvent, waitFor } from '@testing-library/svelte';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { QueryClient } from '@tanstack/svelte-query';
import QueryClientTestWrapper from '$lib/test-utils/QueryClientTestWrapper.svelte';
import DetailsStep from './DetailsStep.svelte';
import * as m from '$lib/paraglide/messages.js';

describe('DetailsStep', () => {
	const mockProps = {
		formData: {
			name: 'Test Event',
			start: '2025-12-01T18:00:00',
			city_id: 1,
			visibility: 'public' as const,
			event_type: 'public' as const,
			requires_ticket: false
		},
		questionnaires: [],
		onUpdate: vi.fn(),
		onUpdateImages: vi.fn()
	};

	// The Capacity section mounts WaitlistAdvancedSection → WaitlistSettingsModal,
	// which resolves a QueryClient from Svelte context, so every render needs a
	// real QueryClientProvider around the component under test.
	let queryClient: QueryClient;

	beforeEach(() => {
		queryClient = new QueryClient({
			defaultOptions: { queries: { retry: false }, mutations: { retry: false } }
		});
	});

	function renderStep(props: typeof mockProps = mockProps) {
		return render(QueryClientTestWrapper, {
			props: { client: queryClient, component: DetailsStep, componentProps: props }
		});
	}

	it('renders all accordion sections', () => {
		renderStep();

		expect(screen.getByText('Basic Details')).toBeInTheDocument();
		expect(screen.getByText('RSVP Options')).toBeInTheDocument();
		expect(screen.getByText('Capacity and waitlist')).toBeInTheDocument();
		expect(screen.getByText('Advanced')).toBeInTheDocument();
		expect(screen.getByText('Media')).toBeInTheDocument();
	});

	it('opens Basic Details section by default', () => {
		renderStep();

		expect(screen.getByLabelText('Description')).toBeInTheDocument();
	});

	it('toggles accordion sections', async () => {
		renderStep();

		const capacityButton = screen.getByRole('button', { name: /Capacity/i });

		// Section should be closed initially
		expect(screen.queryByLabelText('Maximum Attendees')).not.toBeInTheDocument();

		// Open section
		await fireEvent.click(capacityButton);
		expect(screen.getByLabelText('Maximum Attendees')).toBeInTheDocument();

		// Close section
		await fireEvent.click(capacityButton);
		expect(screen.queryByLabelText('Maximum Attendees')).not.toBeInTheDocument();
	});

	it('hides RSVP options when requires_ticket is true (ticketing lives in the tickets step)', () => {
		renderStep({
			...mockProps,
			formData: {
				...mockProps.formData,
				requires_ticket: true
			}
		});

		// Ticketing configuration moved to the dedicated TicketingStep (step 3),
		// so DetailsStep renders neither an RSVP nor a Ticketing section here.
		expect(screen.queryByText('RSVP Options')).not.toBeInTheDocument();
		expect(screen.queryByText('Ticketing')).not.toBeInTheDocument();
	});

	it('shows RSVP section when requires_ticket is false', () => {
		renderStep();

		expect(screen.getByText('RSVP Options')).toBeInTheDocument();
		expect(screen.queryByText('Ticketing')).not.toBeInTheDocument();
	});

	it('calls onUpdate when description changes', async () => {
		const onUpdate = vi.fn();
		renderStep({
			...mockProps,
			onUpdate
		});

		const descriptionTextarea = screen.getByLabelText('Description');
		await fireEvent.input(descriptionTextarea, { target: { value: 'Test description' } });

		expect(onUpdate).toHaveBeenCalledWith({ description: 'Test description' });
	});

	it('handles tag input', async () => {
		const onUpdate = vi.fn();
		renderStep({
			...mockProps,
			onUpdate
		});

		// Open Advanced section
		const advancedButton = screen.getByRole('button', { name: /Advanced/i });
		await fireEvent.click(advancedButton);

		const tagInput = screen.getByPlaceholderText('Add tags...');
		const addButton = screen.getByRole('button', { name: 'Add' });

		await fireEvent.input(tagInput, { target: { value: 'social' } });
		await fireEvent.click(addButton);

		expect(onUpdate).toHaveBeenCalledWith({ tags: ['social'] });
	});

	it('does not clip the tag suggestion list with an overflow-hidden ancestor', async () => {
		// The suggestion list is an absolutely positioned child of the tag input.
		// An `overflow-hidden` card around it cut the list off below the input.
		renderStep();
		await fireEvent.click(screen.getByRole('button', { name: /Advanced/i }));

		const clipping: string[] = [];
		let el: HTMLElement | null = screen.getByPlaceholderText('Add tags...');
		while (el && el !== document.body) {
			if (/\boverflow-(?:[xy]-)?(hidden|clip)\b/.test(el.className)) clipping.push(el.className);
			el = el.parentElement;
		}
		expect(clipping).toEqual([]);
	});

	it('renders the require-ticket-names toggle only for ticketed events and reports changes', async () => {
		const onUpdate = vi.fn();
		renderStep({
			...mockProps,
			formData: { ...mockProps.formData, requires_ticket: true },
			onUpdate
		});

		// The toggle lives in the collapsible Advanced section.
		await fireEvent.click(screen.getByRole('button', { name: /Advanced/i }));

		const checkbox = screen.getByRole('checkbox', { name: /Require ticket holder names/i });
		// Defaults to checked: the backend default is `true`.
		expect(checkbox).toBeChecked();

		await fireEvent.click(checkbox);
		expect(onUpdate).toHaveBeenCalledWith({ require_ticket_names: false });
	});

	it('hides the require-ticket-names toggle for non-ticketed events', async () => {
		renderStep({
			...mockProps,
			formData: { ...mockProps.formData, requires_ticket: false }
		});

		await fireEvent.click(screen.getByRole('button', { name: /Advanced/i }));

		expect(
			screen.queryByRole('checkbox', { name: /Require ticket holder names/i })
		).not.toBeInTheDocument();
	});

	it('is keyboard accessible', async () => {
		renderStep();

		const descriptionTextarea = screen.getByLabelText('Description');
		descriptionTextarea.focus();
		expect(document.activeElement).toBe(descriptionTextarea);
	});
});

// #830 (BE #869): place-of-supply fields — virtual toggle + VAT-country
// override — live in the Taxes section; the mismatch warning is server-computed
// (EventDetailSchema.vat_country_mismatch) and covered in EventTaxSection.test.ts.
describe('DetailsStep — Taxes section', () => {
	let queryClient: QueryClient;

	beforeEach(() => {
		queryClient = new QueryClient({
			defaultOptions: { queries: { retry: false }, mutations: { retry: false } }
		});
	});

	const baseProps = {
		formData: {
			name: 'Test Event',
			start: '2025-12-01T18:00:00',
			city_id: 1,
			visibility: 'public' as const,
			event_type: 'public' as const,
			requires_ticket: false
		},
		questionnaires: [],
		onUpdate: vi.fn(),
		onUpdateImages: vi.fn()
	};

	function renderStep(props: Record<string, unknown> = {}) {
		return render(QueryClientTestWrapper, {
			props: {
				client: queryClient,
				component: DetailsStep,
				componentProps: { ...baseProps, ...props }
			}
		});
	}

	it('renders the Taxes section (collapsed by default)', () => {
		renderStep();
		const toggle = screen.getByTestId('tax-section-toggle');
		expect(toggle).toBeInTheDocument();
		expect(toggle).toHaveAttribute('aria-expanded', 'false');
	});

	it('opens the section and calls onUpdate when toggling the virtual flag', async () => {
		const onUpdate = vi.fn();
		renderStep({ onUpdate });

		await fireEvent.click(screen.getByTestId('tax-section-toggle'));
		const checkbox = screen.getByRole('checkbox', { name: /Virtual event/i });
		expect(checkbox).not.toBeChecked();

		await fireEvent.click(checkbox);
		expect(onUpdate).toHaveBeenCalledWith({ is_virtual: true });
	});

	it('auto-opens the section when the event is already virtual', () => {
		renderStep({ formData: { ...baseProps.formData, is_virtual: true } });
		expect(screen.getByTestId('tax-section-toggle')).toHaveAttribute('aria-expanded', 'true');
		expect(screen.getByRole('checkbox', { name: /Virtual event/i })).toBeChecked();
	});

	it('uppercases and forwards the VAT-country override', async () => {
		const onUpdate = vi.fn();
		renderStep({ onUpdate, formData: { ...baseProps.formData, vat_country_code: '' } });

		await fireEvent.click(screen.getByTestId('tax-section-toggle'));
		const input = screen.getByLabelText(/VAT country override/i);
		await fireEvent.input(input, { target: { value: 'de' } });
		expect(onUpdate).toHaveBeenCalledWith({ vat_country_code: 'DE' });
	});
});

// be#1996. The check-in fields live in the collapsed "Advanced" section.
describe('DetailsStep — refused check-in field', () => {
	function renderTicketed(validationErrors: Record<string, string> = {}) {
		render(QueryClientTestWrapper, {
			props: {
				client: new QueryClient(),
				component: DetailsStep,
				componentProps: {
					formData: { city_id: 1, requires_ticket: true },
					validationErrors,
					onUpdate: vi.fn(),
					onUpdateImages: vi.fn()
				}
			}
		});
	}

	it('keeps Advanced closed without an error', () => {
		renderTicketed();
		expect(document.getElementById('check-in-opens')).toBeNull();
	});

	it('opens Advanced and shows the error at the field', () => {
		renderTicketed({ check_in_ends_at: 'Ends too early.' });
		expect(document.getElementById('check-in-ends-error')).toHaveTextContent('Ends too early.');
	});
});

describe('DetailsStep — setting warnings', () => {
	// Every rule of this step at once, except B2 (it needs a non-private event type).
	const bad = {
		name: 'Test Event',
		city_id: 1,
		start: '2025-12-01T18:00',
		end: '2025-12-01T20:00',
		check_in_ends_at: '2025-12-01T16:00',
		rsvp_before: '2025-11-30T18:00',
		visibility: 'public' as const,
		event_type: 'private' as const,
		requires_ticket: true,
		requires_full_profile: true,
		can_attend_without_login: true
	};

	const shown = () =>
		Array.from(document.querySelectorAll('[data-warning-id]'), (el) =>
			el.getAttribute('data-warning-id')
		);

	function renderWith(formData: object, onUpdate = vi.fn()) {
		return render(QueryClientTestWrapper, {
			props: {
				client: new QueryClient(),
				component: DetailsStep,
				componentProps: { formData, onUpdate, onUpdateImages: vi.fn() }
			}
		});
	}

	it('shows each rule that applies, none of them dismissible', () => {
		renderWith(bad);

		expect(shown()).toEqual(['B1', 'B5a', 'B5b', 'C2-checkin', 'C2-rsvp-ticketed']);
		expect(screen.queryByRole('button', { name: /dismiss/i })).toBeNull();
	});

	it('links B2 to the event type radio of the essentials step', () => {
		renderWith({
			...bad,
			event_type: 'public',
			requires_ticket: false,
			rsvp_before: null,
			requires_full_profile: false,
			can_attend_without_login: false,
			accept_invitation_requests: true
		});

		expect(shown()).toEqual(['B2']);
		expect(screen.getByRole('link', { name: 'Change event type' })).toHaveAttribute(
			'href',
			'#event-type-private'
		);
	});

	it('shows nothing for good settings, with the list still mounted', () => {
		renderWith({
			...bad,
			event_type: 'public',
			check_in_ends_at: '2025-12-01T21:00',
			rsvp_before: null,
			requires_full_profile: false
		});

		expect(screen.getByTestId('admin-warning-list-announcer')).toBeInTheDocument();
		expect(shown()).toEqual([]);
	});

	it('shows no check-in warning for an event without tickets', () => {
		renderWith({ ...bad, requires_ticket: false });

		expect(shown()).toEqual(['B1', 'B5a', 'B5b']);
	});

	it.each([
		['Allow invitation requests', 'accept-invitation-requests'],
		['Change full profile setting', 'requires-full-profile'],
		['Change guest attendance', 'can-attend-without-login'],
		['Change check-in time', 'check-in-opens']
	])('"%s" opens the section and focuses the control', async (label, id) => {
		// `requires_full_profile` would auto-open the screening section; B5a needs it.
		renderWith(id === 'requires-full-profile' ? bad : { ...bad, requires_full_profile: false });
		if (id === 'requires-full-profile') {
			await fireEvent.click(screen.getByRole('button', { name: /Admission/i }));
		}
		expect(document.getElementById(id)).toBeNull();

		await fireEvent.click(screen.getByRole('button', { name: label }));

		await waitFor(() => expect(document.activeElement?.id).toBe(id));
	});

	it('clears an RSVP deadline that does not apply', async () => {
		const onUpdate = vi.fn();
		renderWith(bad, onUpdate);

		await fireEvent.click(screen.getByRole('button', { name: 'Clear deadline' }));

		expect(onUpdate).toHaveBeenCalledWith({ rsvp_before: '' });
	});
});

describe('DetailsStep — accept notes switch', () => {
	const switches = () =>
		screen.queryAllByRole('checkbox', {
			name: (name) => name.startsWith(m['detailsStep.acceptRsvpNotes']())
		});

	it.each([
		['a ticketed', true],
		['an RSVP', false]
	])('shows exactly one time for %s event and reports a click', async (_kind, requiresTicket) => {
		const onUpdate = vi.fn();
		render(QueryClientTestWrapper, {
			props: {
				client: new QueryClient(),
				component: DetailsStep,
				componentProps: {
					formData: { city_id: 1, requires_ticket: requiresTicket },
					onUpdate,
					onUpdateImages: vi.fn()
				}
			}
		});
		// Open every section that can hold the switch, so a second copy cannot hide.
		if (!requiresTicket) {
			await fireEvent.click(screen.getByRole('button', { name: m['detailsStep.rsvpOptions']() }));
		}
		await fireEvent.click(screen.getByRole('button', { name: /Advanced/i }));

		expect(switches()).toHaveLength(1);
		await fireEvent.click(switches()[0]);
		expect(onUpdate).toHaveBeenCalledWith({ accept_rsvp_notes: true });
	});
});

describe('DetailsStep — guest questionnaires switch', () => {
	const settingName = /Let guests answer the questionnaires/;

	async function renderAdvanced(formData: object, onUpdate = vi.fn()) {
		render(QueryClientTestWrapper, {
			props: {
				client: new QueryClient(),
				component: DetailsStep,
				componentProps: { formData, onUpdate, onUpdateImages: vi.fn() }
			}
		});
		await fireEvent.click(screen.getByRole('button', { name: /Advanced/i }));
		return onUpdate;
	}

	it('is hidden while guest attendance is off', async () => {
		await renderAdvanced({
			city_id: 1,
			requires_ticket: false,
			can_attend_without_login: false,
			accept_guest_questionnaires: true
		});
		expect(screen.queryByRole('checkbox', { name: settingName })).toBeNull();
	});

	it('is shown under guest attendance and loads checked when the event has it', async () => {
		await renderAdvanced({
			city_id: 1,
			requires_ticket: false,
			can_attend_without_login: true,
			accept_guest_questionnaires: true
		});
		expect(screen.getByRole('checkbox', { name: settingName })).toBeChecked();
	});

	it('saves the switch through onUpdate', async () => {
		const onUpdate = await renderAdvanced({
			city_id: 1,
			requires_ticket: false,
			can_attend_without_login: true
		});
		await fireEvent.click(screen.getByRole('checkbox', { name: settingName }));
		expect(onUpdate).toHaveBeenCalledWith({ accept_guest_questionnaires: true });
	});
});
