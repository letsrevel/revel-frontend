import { render, screen, fireEvent } from '@testing-library/svelte';
import { describe, it, expect, vi } from 'vitest';
import { QueryClient } from '@tanstack/svelte-query';
import QueryClientTestWrapper from '$lib/test-utils/QueryClientTestWrapper.svelte';
import * as m from '$lib/paraglide/messages.js';
import AttendanceSection from './AttendanceSection.svelte';

describe('AttendanceSection accept notes switch', () => {
	it.each([
		['a ticketed', true],
		['an RSVP', false]
	])('shows exactly one time for %s event and reports a click', async (_kind, requiresTicket) => {
		const onUpdate = vi.fn();
		render(QueryClientTestWrapper, {
			props: {
				client: new QueryClient(),
				component: AttendanceSection,
				componentProps: {
					formData: { requires_ticket: requiresTicket },
					selectedVenue: null,
					isEditMode: false,
					onUpdate
				}
			}
		});

		const switches = screen.getAllByRole('checkbox', {
			name: (name) => name.startsWith(m['detailsStep.acceptRsvpNotes']())
		});
		expect(switches).toHaveLength(1);
		await fireEvent.click(switches[0]);
		expect(onUpdate).toHaveBeenCalledWith({ accept_rsvp_notes: true });
	});
});
