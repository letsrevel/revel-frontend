import { render, screen } from '@testing-library/svelte';
import { describe, it, expect, vi } from 'vitest';
import { QueryClient } from '@tanstack/svelte-query';
import QueryClientTestWrapper from '$lib/test-utils/QueryClientTestWrapper.svelte';
import type { VenueDetailSchema } from '$lib/api/generated/types.gen';
import CapacityFields from './CapacityFields.svelte';

function renderWith(componentProps: Record<string, unknown>) {
	return render(QueryClientTestWrapper, {
		props: { client: new QueryClient(), component: CapacityFields, componentProps }
	});
}

const venue = { id: 'v1', capacity: 100 } as VenueDetailSchema;

describe('CapacityFields admin warnings', () => {
	const warnIn = (id: string) => document.querySelector(`[data-warning-id="${id}"]`);

	it('C1: warns when the waitlist is open without any capacity', () => {
		renderWith({ formData: { waitlist_open: true }, selectedVenue: null, onUpdate: vi.fn() });
		expect(warnIn('C1')).toHaveTextContent('The waitlist cannot be joined');
		expect(screen.getByRole('link', { name: 'Set attendee limit' })).toHaveAttribute(
			'href',
			'#max-attendees'
		);
	});

	it('C1: stays quiet when the venue sets a capacity', () => {
		renderWith({ formData: { waitlist_open: true }, selectedVenue: venue, onUpdate: vi.fn() });
		expect(warnIn('C1')).toBeNull();
	});

	it('C3b: shows the callout and drops the old hand-rolled warning paragraph', () => {
		renderWith({ formData: { max_attendees: 150 }, selectedVenue: venue, onUpdate: vi.fn() });
		expect(warnIn('C3b')).toHaveTextContent('Limit is above the venue capacity');
		expect(document.body.textContent).not.toContain('⚠️');
		// Only the new callout and the field hint mention the numbers: no second box.
		expect(screen.getAllByText(/150/)).toHaveLength(2);
		expect(document.getElementById('max-attendees-hint')).toHaveTextContent('150');
	});
});

describe('CapacityFields capacity hint (#1404)', () => {
	const hint = (): HTMLElement =>
		screen
			.getByLabelText('Maximum Attendees')
			.ownerDocument.getElementById('max-attendees-hint') as HTMLElement;

	it('says "unlimited" only while no maximum is set', () => {
		renderWith({ formData: {}, selectedVenue: null, onUpdate: vi.fn() });
		expect(hint()).toHaveTextContent('Unlimited capacity');
	});

	it('follows the value when a maximum is set', () => {
		renderWith({ formData: { max_attendees: 8 }, selectedVenue: null, onUpdate: vi.fn() });
		expect(hint()).toHaveTextContent('Capacity limit: 8');
		expect(hint()).not.toHaveTextContent('Unlimited');
		expect(screen.getByLabelText('Maximum Attendees')).toHaveAccessibleDescription(
			'Capacity limit: 8'
		);
	});
});
