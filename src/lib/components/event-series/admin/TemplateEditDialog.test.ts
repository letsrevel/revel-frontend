import { render, screen, waitFor, fireEvent } from '@testing-library/svelte';
import { userEvent } from '@testing-library/user-event';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { QueryClient } from '@tanstack/svelte-query';
import TemplateEditDialog from './TemplateEditDialog.svelte';
import QueryClientTestWrapper from '$lib/test-utils/QueryClientTestWrapper.svelte';
import * as m from '$lib/paraglide/messages.js';
import { VISIBILITY_DEFAULTS } from '$lib/utils/event-visibility';
import type {
	EventDetailSchema,
	EventSeriesRecurrenceDetailSchema,
	MinimalEventSchema,
	MinimalOrganizationSchema
} from '$lib/api/generated/types.gen';

vi.mock('$lib/api/generated/sdk.gen', () => ({
	organizationadminrecurringeventsGetSeriesTemplateEvent: vi.fn(),
	organizationadminrecurringeventsUpdateTemplate: vi.fn()
}));
vi.mock('svelte-sonner', () => ({
	toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() }
}));

import {
	organizationadminrecurringeventsGetSeriesTemplateEvent,
	organizationadminrecurringeventsUpdateTemplate
} from '$lib/api/generated/sdk.gen';

// --- Fixtures -----------------------------------------------------------

function makeOrganization(
	overrides: Partial<MinimalOrganizationSchema> = {}
): MinimalOrganizationSchema {
	return {
		id: 'org_1',
		name: 'Acme Running Club',
		slug: 'acme',
		...overrides
	};
}

/**
 * A template event with every relocated visibility field at its backend
 * default (`address_visibility: 'public'`, `show_pronoun_distribution: false`)
 * unless overridden — mirrors what `EventDetailSchema` always serializes.
 */
function makeTemplateEvent(overrides: Partial<EventDetailSchema> = {}): EventDetailSchema {
	return {
		id: 'evt_template',
		event_type: 'public',
		visibility: 'public',
		organization: makeOrganization(),
		status: 'open',
		name: 'Weekly Run',
		slug: 'weekly-run',
		start: '2026-08-01T18:00:00Z',
		end: '2026-08-01T20:00:00Z',
		timezone: 'UTC',
		requires_full_profile: false,
		potluck_open: false,
		accept_invitation_requests: false,
		accept_rsvp_notes: false,
		can_attend_without_login: false,
		require_ticket_names: true,
		requires_ticket: false,
		check_in_lead_minutes: 60,
		visibility_settings: { ...VISIBILITY_DEFAULTS },
		...overrides
	};
}

function makeMinimalTemplate(overrides: Partial<MinimalEventSchema> = {}): MinimalEventSchema {
	return {
		id: 'evt_template',
		slug: 'weekly-run',
		name: 'Weekly Run (template)',
		logo_thumbnail_url: null,
		cover_art_thumbnail_url: null,
		cover_art_social_url: null,
		...overrides
	} as MinimalEventSchema;
}

function makeSeries(
	overrides: Partial<EventSeriesRecurrenceDetailSchema> = {}
): EventSeriesRecurrenceDetailSchema {
	return {
		id: 'ser_1',
		name: 'Weekly Run Club',
		slug: 'weekly-run-club',
		description: 'Every Monday at 6pm.',
		is_active: true,
		auto_publish: false,
		generation_window_weeks: 8,
		exdates: [],
		last_generated_until: '2026-07-01T18:00:00Z',
		recurrence_rule: null,
		template_event: makeMinimalTemplate(),
		...overrides
	};
}

// --- Harness --------------------------------------------------------------

describe('TemplateEditDialog', () => {
	let queryClient: QueryClient;

	beforeEach(() => {
		queryClient = new QueryClient({
			defaultOptions: { queries: { retry: false }, mutations: { retry: false } }
		});
		vi.clearAllMocks();
		vi.mocked(organizationadminrecurringeventsUpdateTemplate).mockResolvedValue({
			data: makeTemplateEvent(),
			request: new Request('http://test'),
			response: new Response()
		} as never);
	});

	function renderDialog(
		templateEvent: EventDetailSchema,
		seriesOverrides: Partial<EventSeriesRecurrenceDetailSchema> = {}
	) {
		vi.mocked(organizationadminrecurringeventsGetSeriesTemplateEvent).mockResolvedValue({
			data: templateEvent,
			request: new Request('http://test'),
			response: new Response()
		} as never);

		const onClose = vi.fn();
		const result = render(QueryClientTestWrapper, {
			props: {
				client: queryClient,
				component: TemplateEditDialog,
				componentProps: {
					open: true,
					series: makeSeries(seriesOverrides),
					organizationSlug: 'acme',
					accessToken: 'test-token',
					onClose
				}
			}
		});
		return { ...result, onClose };
	}

	async function waitForLoaded() {
		await waitFor(() =>
			expect(screen.getByTestId('template-edit-address-visibility')).toBeInTheDocument()
		);
	}

	function addressVisibilitySelect() {
		return screen.getByTestId('template-edit-address-visibility') as HTMLSelectElement;
	}

	function pronounCheckbox() {
		return screen.getByTestId('template-edit-public-pronoun-distribution') as HTMLInputElement;
	}

	function latestPatchBody(): Record<string, unknown> {
		const calls = vi.mocked(organizationadminrecurringeventsUpdateTemplate).mock.calls;
		const last = calls[calls.length - 1]?.[0] as { body?: Record<string, unknown> } | undefined;
		return (last?.body ?? {}) as Record<string, unknown>;
	}

	it('links to the access guide next to the visibility and the type (#1603)', async () => {
		renderDialog(makeTemplateEvent());
		await waitForLoaded();
		expect(screen.getByRole('link', { name: /Who can get in/ })).toHaveAttribute(
			'href',
			'/org/acme/admin/guides/access'
		);
	});

	// --- 1. Seeding ---------------------------------------------------------

	it('seeds the address-visibility select and pronoun checkbox from the relocated fields', async () => {
		renderDialog(
			makeTemplateEvent({
				visibility_settings: {
					...VISIBILITY_DEFAULTS,
					address_visibility: 'members-only',
					show_pronoun_distribution: true
				}
			})
		);
		await waitForLoaded();

		expect(addressVisibilitySelect().value).toBe('members-only');
		expect(pronounCheckbox().checked).toBe(true);
	});

	// --- 1b. Venue visibility copy (#1254) ----------------------------------

	it('shows the reworded address-visibility hint and no venue note when the template has no venue', async () => {
		renderDialog(makeTemplateEvent());
		await waitForLoaded();

		expect(screen.getByTestId('template-edit-address-visibility-hint')).toHaveTextContent(
			m['detailsStep.addressVisibilityHint']()
		);
		expect(m['detailsStep.addressVisibilityHint']()).not.toMatch(/private venues/i);
		// The hint describes the ADDRESS visibility select, not the event visibility one.
		expect(screen.getByTestId('template-edit-address-visibility')).toHaveAccessibleDescription(
			m['detailsStep.addressVisibilityHint']()
		);
		expect(screen.queryByTestId('template-edit-venue-public-note')).toBeNull();
	});

	it('explains that the venue stays public when the template has a venue', async () => {
		renderDialog(
			makeTemplateEvent({ venue: { id: 'v1', name: 'The Hall' } as EventDetailSchema['venue'] })
		);
		await waitForLoaded();

		const note = m['recurringEvents.templateDialog.fields.venuePublicNote']({ venue: 'The Hall' });
		expect(screen.getByTestId('template-edit-venue-public-note')).toHaveTextContent(note);
		// This dialog cannot change the venue (TemplateEditSchema has no venue_id), so the
		// note must not advise a custom address in place of the venue.
		expect(note).not.toMatch(/custom address/i);
		expect(note).toMatch(/cannot change or remove the series venue here/i);
		expect(screen.getByTestId('template-edit-address-visibility')).toHaveAccessibleDescription(
			expect.stringContaining('The Hall')
		);
	});

	// --- 2. Payload shape -----------------------------------------------------

	it('nests edited address visibility and pronoun distribution under visibility_settings, never at the top level', async () => {
		const user = userEvent.setup();
		renderDialog(makeTemplateEvent()); // both relocated fields at their defaults
		await waitForLoaded();

		await user.selectOptions(addressVisibilitySelect(), 'private');
		await user.click(pronounCheckbox());

		await user.click(screen.getByTestId('template-edit-continue'));
		await user.click(screen.getByTestId('template-edit-apply'));

		await waitFor(() =>
			expect(organizationadminrecurringeventsUpdateTemplate).toHaveBeenCalledTimes(1)
		);
		const body = latestPatchBody();

		expect(body).toMatchObject({
			visibility_settings: { address_visibility: 'private', show_pronoun_distribution: true }
		});
		// The 422 guard: TemplateEditSchema is extra="forbid" — these must never
		// appear as top-level keys, only nested under visibility_settings.
		expect(body).not.toHaveProperty('address_visibility');
		expect(body).not.toHaveProperty('public_pronoun_distribution');
		expect(body).not.toHaveProperty('show_pronoun_distribution');
	});

	// --- 2b. Capacity inputs (#1414) ------------------------------------------

	async function applyEdits(edit: () => Promise<void>) {
		const user = userEvent.setup();
		await edit();
		await user.click(screen.getByTestId('template-edit-continue'));
		await user.click(screen.getByTestId('template-edit-apply'));
		await waitFor(() =>
			expect(organizationadminrecurringeventsUpdateTemplate).toHaveBeenCalledTimes(1)
		);
		return latestPatchBody();
	}

	it('saves numbers typed into the real number inputs', async () => {
		const user = userEvent.setup();
		renderDialog(makeTemplateEvent());
		await waitForLoaded();

		const body = await applyEdits(async () => {
			await user.type(screen.getByTestId('template-edit-max-attendees'), '40');
			await user.type(screen.getByTestId('template-edit-max-tickets-per-user'), '3');
		});
		expect(body).toMatchObject({ max_attendees: 40, max_tickets_per_user: 3 });
	});

	it('refuses 0 and fractions as a tickets-per-user limit instead of saving unlimited', async () => {
		const user = userEvent.setup();
		renderDialog(makeTemplateEvent({ max_tickets_per_user: 2 }));
		await waitForLoaded();

		const input = screen.getByTestId('template-edit-max-tickets-per-user');
		for (const bad of ['0', '2.5']) {
			await user.clear(input);
			await user.type(input, bad);
			expect(input).toHaveAttribute('aria-invalid', 'true');
			expect(screen.getByTestId('template-edit-continue')).toBeDisabled();
		}
		await user.clear(input);
		await user.type(input, '4');
		expect(input).toHaveAttribute('aria-invalid', 'false');
		expect(screen.getByTestId('template-edit-continue')).toBeEnabled();
	});

	it('refuses unparseable typed text (badInput) instead of saving unlimited', async () => {
		const user = userEvent.setup();
		renderDialog(makeTemplateEvent({ max_tickets_per_user: 2 }));
		await waitForLoaded();

		const input = screen.getByTestId('template-edit-max-tickets-per-user') as HTMLInputElement;
		await user.clear(input);
		expect(input).toHaveAttribute('aria-invalid', 'false');
		// A typed "-" reads back as '' (bound as null) with validity.badInput set.
		Object.defineProperty(input, 'validity', { value: { badInput: true }, configurable: true });
		await fireEvent.input(input);
		expect(input).toHaveAttribute('aria-invalid', 'true');
		expect(screen.getByTestId('template-edit-continue')).toBeDisabled();
	});

	it('does not rewrite a stored 0 limit when only another field changes', async () => {
		const user = userEvent.setup();
		renderDialog(makeTemplateEvent({ max_tickets_per_user: 0 }));
		await waitForLoaded();

		const body = await applyEdits(async () => {
			await user.type(screen.getByTestId('template-edit-name'), ' x');
		});
		expect(body).not.toHaveProperty('max_tickets_per_user');
	});

	it('sends null when a stored 0 limit is cleared', async () => {
		const user = userEvent.setup();
		renderDialog(makeTemplateEvent({ max_tickets_per_user: 0 }));
		await waitForLoaded();

		const body = await applyEdits(async () => {
			await user.clear(screen.getByTestId('template-edit-max-tickets-per-user'));
		});
		expect(body.max_tickets_per_user).toBeNull();
	});

	it('sends null when the tickets-per-user field is emptied', async () => {
		const user = userEvent.setup();
		renderDialog(makeTemplateEvent({ max_tickets_per_user: 2 }));
		await waitForLoaded();

		const body = await applyEdits(async () => {
			await user.clear(screen.getByTestId('template-edit-max-tickets-per-user'));
		});
		expect(body.max_tickets_per_user).toBeNull();
	});

	// --- 3. Preset changes preserve both relocated values ----------------------

	it('preserves a non-default address_visibility and show_pronoun_distribution across a preset click', async () => {
		const user = userEvent.setup();
		// Seed with the toggles at the "discreet" combination and both relocated
		// fields at non-default values, so clicking "Open" changes the toggles
		// (producing a real diff) while leaving the relocated fields untouched.
		renderDialog(
			makeTemplateEvent({
				visibility_settings: {
					show_attendee_count: false,
					show_capacity: false,
					show_attendee_list: false,
					address_visibility: 'private',
					show_pronoun_distribution: true
				}
			})
		);
		await waitForLoaded();

		expect(addressVisibilitySelect().value).toBe('private');
		expect(pronounCheckbox().checked).toBe(true);

		await user.click(screen.getByTestId('visibility-preset-open'));

		// The preset only emits the three toggle keys; the merge must leave the
		// other two exactly as they were — a regression that assigns instead of
		// merges silently resets them to the backend defaults ('public' / false).
		expect(addressVisibilitySelect().value).toBe('private');
		expect(pronounCheckbox().checked).toBe(true);

		await user.click(screen.getByTestId('template-edit-continue'));
		await user.click(screen.getByTestId('template-edit-apply'));

		await waitFor(() =>
			expect(organizationadminrecurringeventsUpdateTemplate).toHaveBeenCalledTimes(1)
		);
		const body = latestPatchBody();
		const visibilitySettings = body.visibility_settings as Record<string, unknown>;

		// The toggles changed (open preset) so they must be present...
		expect(visibilitySettings).toMatchObject({
			show_attendee_count: true,
			show_capacity: true,
			show_attendee_list: true
		});
		// ...but address_visibility/show_pronoun_distribution never changed from
		// their seeded values, so a correct diff omits them entirely. Were the
		// merge broken, they'd show up here reset to the defaults instead.
		expect(visibilitySettings).not.toHaveProperty('address_visibility');
		expect(visibilitySettings).not.toHaveProperty('show_pronoun_distribution');
	});

	// --- 4. require_ticket_names toggle ----------------------------------------

	// The flags record initialises `require_ticket_names` to `true` (the backend
	// default), so a template that *disables* it is the only seeding direction
	// that can fail — a missing seeding line leaves the box checked here while a
	// `true` fixture would pass vacuously.
	it('seeds the require_ticket_names checkbox unchecked when the template disables it', async () => {
		renderDialog(makeTemplateEvent({ require_ticket_names: false }));
		await waitForLoaded();

		const toggle = screen.getByTestId('template-edit-require-ticket-names') as HTMLInputElement;
		expect(toggle.checked).toBe(false);
	});

	it('seeds require_ticket_names from the template and sends only that flag when toggled off', async () => {
		const user = userEvent.setup();
		renderDialog(makeTemplateEvent({ require_ticket_names: true }));
		await waitForLoaded();

		const toggle = screen.getByTestId('template-edit-require-ticket-names') as HTMLInputElement;
		expect(toggle.checked).toBe(true);

		await user.click(toggle);
		expect(toggle.checked).toBe(false);

		await user.click(screen.getByTestId('template-edit-continue'));
		await user.click(screen.getByTestId('template-edit-apply'));

		await waitFor(() =>
			expect(organizationadminrecurringeventsUpdateTemplate).toHaveBeenCalledTimes(1)
		);
		const body = latestPatchBody();

		// Only the flag the user actually changed travels — the diff must not
		// re-send every other unchanged field.
		expect(body).toEqual({ require_ticket_names: false });
	});

	// --- Guest questionnaires switch -------------------------------------------

	const guestSwitch = () => screen.queryByTestId('template-edit-accept-guest-questionnaires');

	it('hides the guest questionnaires switch while guest attendance is off', async () => {
		renderDialog(
			makeTemplateEvent({ can_attend_without_login: false, accept_guest_questionnaires: true })
		);
		await waitForLoaded();
		expect(guestSwitch()).toBeNull();
	});

	it('loads the switch checked when the template has it on', async () => {
		renderDialog(
			makeTemplateEvent({ can_attend_without_login: true, accept_guest_questionnaires: true })
		);
		await waitForLoaded();
		expect(guestSwitch()).toBeChecked();
	});

	it('sends the switch when the organizer turns it on', async () => {
		const user = userEvent.setup();
		renderDialog(
			makeTemplateEvent({ can_attend_without_login: true, accept_guest_questionnaires: false })
		);
		await waitForLoaded();

		await user.click(guestSwitch() as HTMLElement);
		await user.click(screen.getByTestId('template-edit-continue'));
		await user.click(screen.getByTestId('template-edit-apply'));

		await waitFor(() =>
			expect(organizationadminrecurringeventsUpdateTemplate).toHaveBeenCalledTimes(1)
		);
		expect(latestPatchBody()).toEqual({ accept_guest_questionnaires: true });
	});

	it('sends the switch as false when guest attendance goes off while the stored switch was on', async () => {
		const user = userEvent.setup();
		renderDialog(
			makeTemplateEvent({ can_attend_without_login: true, accept_guest_questionnaires: true })
		);
		await waitForLoaded();

		await user.click(screen.getByTestId('template-edit-can-attend-without-login'));
		expect(guestSwitch()).toBeNull();
		await user.click(screen.getByTestId('template-edit-continue'));
		await user.click(screen.getByTestId('template-edit-apply'));

		await waitFor(() =>
			expect(organizationadminrecurringeventsUpdateTemplate).toHaveBeenCalledTimes(1)
		);
		expect(latestPatchBody()).toEqual({
			can_attend_without_login: false,
			accept_guest_questionnaires: false
		});
	});

	// --- 5. No-op suppression --------------------------------------------------

	it('disables Continue and never mutates when the dialog is applied without edits', async () => {
		renderDialog(makeTemplateEvent());
		await waitForLoaded();

		const continueButton = screen.getByTestId('template-edit-continue') as HTMLButtonElement;
		expect(continueButton.disabled).toBe(true);

		// Disabled native buttons don't dispatch click handlers; this documents
		// that the dialog never reaches the propagation step or mutation without
		// a real edit having occurred.
		expect(screen.queryByTestId('template-edit-apply')).toBeNull();
		expect(organizationadminrecurringeventsUpdateTemplate).not.toHaveBeenCalled();
	});

	// --- 6. Check-in lead time (be#1996) ---------------------------------------

	function leadSelect() {
		return screen.getByLabelText(m['tierCheckIn.opensLabel']()) as HTMLSelectElement;
	}

	function ticketed(overrides: Partial<EventDetailSchema> = {}): EventDetailSchema {
		return makeTemplateEvent({ requires_ticket: true, ...overrides });
	}

	it('sends exactly the new lead with the chosen propagate scope', async () => {
		const user = userEvent.setup();
		renderDialog(ticketed());
		await waitForLoaded();

		expect(leadSelect()).toBe(screen.getByTestId('template-edit-check-in-lead'));
		expect(leadSelect()).toHaveAccessibleDescription(m['checkInLead.templateHint']());

		const body = await applyEdits(async () => {
			await user.selectOptions(leadSelect(), '120');
		});
		expect(body).toEqual({ check_in_lead_minutes: 120 });
		expect(organizationadminrecurringeventsUpdateTemplate).toHaveBeenCalledWith(
			expect.objectContaining({ query: { propagate: 'future_unmodified' } })
		);
	});

	it('keeps a stored lead outside the presets selected and out of the diff', async () => {
		const user = userEvent.setup();
		renderDialog(ticketed({ check_in_lead_minutes: 45 }));
		await waitForLoaded();

		expect(leadSelect().value).toBe('45');
		const body = await applyEdits(async () => {
			await user.type(screen.getByTestId('template-edit-name'), ' x');
		});
		expect(body).toEqual({ name: 'Weekly Run x' });
	});

	it('replaces the select with a note when the template has an exact opening time', async () => {
		renderDialog(ticketed({ check_in_starts_at: '2026-08-01T17:00:00Z' }));
		await waitForLoaded();

		const note = screen.getByTestId('template-edit-check-in-exact');
		expect(note).toHaveTextContent(m['checkInLead.templateExact']());
		expect(screen.getByText(m['tierCheckIn.opensLabel']()).tagName).not.toBe('LABEL');
		expect(screen.queryByTestId('template-edit-check-in-lead')).toBeNull();
		expect(note.parentElement?.querySelector('button, select')).toBeNull();
	});

	it('shows no check-in control for a template without tickets', async () => {
		renderDialog(makeTemplateEvent({ requires_ticket: false }));
		await waitForLoaded();

		expect(screen.queryByText(m['tierCheckIn.opensLabel']())).toBeNull();
		expect(screen.queryByTestId('template-edit-check-in-lead')).toBeNull();
	});

	it.each(['check_in_ends_at', 'check_in_lead_minutes'])(
		'shows the backend text for a 400 on %s, on both steps',
		async (field) => {
			const user = userEvent.setup();
			const text = 'Check-in must close after it opens.';
			vi.mocked(organizationadminrecurringeventsUpdateTemplate).mockResolvedValue({
				error: { errors: { [field]: [text] } },
				request: new Request('http://test'),
				response: new Response(null, { status: 400 })
			} as never);
			renderDialog(ticketed());
			await waitForLoaded();

			await user.selectOptions(leadSelect(), '0');
			await user.click(screen.getByTestId('template-edit-continue'));
			await user.click(screen.getByTestId('template-edit-apply'));

			await waitFor(() =>
				expect(screen.getByTestId('template-edit-error').textContent?.trim()).toBe(text)
			);
			await user.click(screen.getByTestId('template-edit-back'));
			expect(screen.getByTestId('template-edit-error').textContent?.trim()).toBe(text);
		}
	);

	// --- 7. Setting warnings (#1327) -------------------------------------------

	const shownWarnings = () =>
		Array.from(document.querySelectorAll('[data-warning-id]'), (el) =>
			el.getAttribute('data-warning-id')
		);

	const linkTargets = () =>
		Array.from(document.querySelectorAll('a[data-admin-warning-control]'), (el) =>
			(el.getAttribute('href') ?? '').slice(1)
		);

	const badSettings: Partial<EventDetailSchema> = {
		event_type: 'private',
		requires_full_profile: true,
		can_attend_without_login: true,
		requires_ticket: true,
		check_in_ends_at: '2026-08-01T16:00:00Z',
		rsvp_before: '2026-07-31T18:00:00Z'
	};

	it('shows each rule with fix links to fields that exist, none dismissible', async () => {
		renderDialog(makeTemplateEvent(badSettings));
		await waitForLoaded();

		expect(shownWarnings()).toEqual(['B1', 'B5a', 'B5b', 'C2-checkin', 'C2-rsvp-ticketed']);
		expect(linkTargets()).toEqual([
			'template-flag-accept_invitation_requests',
			'template-flag-requires_full_profile',
			'template-flag-can_attend_without_login',
			'template-check-in-lead'
		]);
		for (const id of linkTargets()) expect(document.getElementById(id)).not.toBeNull();
		expect(screen.queryByRole('button', { name: /dismiss|clear deadline/i })).toBeNull();
	});

	it('follows the live form values', async () => {
		const user = userEvent.setup();
		renderDialog(makeTemplateEvent({ accept_invitation_requests: true }));
		await waitForLoaded();

		expect(shownWarnings()).toEqual(['B2']);
		expect(linkTargets()).toEqual(['template-event-type']);
		expect(document.getElementById('template-event-type')).not.toBeNull();

		await user.selectOptions(screen.getByTestId('template-edit-event-type'), 'private');
		expect(shownWarnings()).toEqual([]);
	});

	it('offers no check-in link when the template has an exact opening time', async () => {
		renderDialog(
			makeTemplateEvent({
				requires_ticket: true,
				check_in_starts_at: '2026-08-01T19:00:00Z',
				check_in_ends_at: '2026-08-01T18:00:00Z'
			})
		);
		await waitForLoaded();

		expect(shownWarnings()).toEqual(['C2-checkin']);
		expect(linkTargets()).toEqual([]);
	});

	it('shows no warning for good settings, with the list still mounted', async () => {
		renderDialog(makeTemplateEvent());
		await waitForLoaded();

		expect(screen.getByTestId('admin-warning-list-announcer')).toBeInTheDocument();
		expect(shownWarnings()).toEqual([]);
	});

	it('shows no check-in warning for a template without tickets', async () => {
		renderDialog(makeTemplateEvent({ ...badSettings, requires_ticket: false }));
		await waitForLoaded();

		expect(shownWarnings()).toEqual(['B1', 'B5a', 'B5b']);
	});
});

describe('TemplateEditDialog checkboxes (#1610)', () => {
	it('holds Continue on a blank row and patches only the checkboxes', async () => {
		const user = userEvent.setup();
		vi.mocked(organizationadminrecurringeventsGetSeriesTemplateEvent).mockResolvedValue({
			data: makeTemplateEvent({ checkboxes: [{ id: 'a', text: 'Rules', required: true }] })
		} as never);
		vi.mocked(organizationadminrecurringeventsUpdateTemplate).mockResolvedValue({
			data: makeTemplateEvent(),
			response: new Response()
		} as never);
		render(QueryClientTestWrapper, {
			props: {
				client: new QueryClient({ defaultOptions: { queries: { retry: false } } }),
				component: TemplateEditDialog,
				componentProps: {
					open: true,
					series: makeSeries(),
					organizationSlug: 'acme',
					accessToken: 'test-token',
					onClose: vi.fn()
				}
			}
		});
		const proceed = () => screen.getByTestId('template-edit-continue');

		await user.click(await screen.findByRole('button', { name: 'Add checkbox' }));
		expect(proceed()).toBeDisabled();
		await user.click(screen.getByRole('button', { name: 'Remove checkbox 2' }));
		await user.click(screen.getByRole('checkbox', { name: 'Required' }));
		await user.click(proceed());
		await user.click(screen.getByTestId('template-edit-apply'));

		await waitFor(() =>
			expect(organizationadminrecurringeventsUpdateTemplate).toHaveBeenCalledTimes(1)
		);
		expect(vi.mocked(organizationadminrecurringeventsUpdateTemplate).mock.calls[0][0].body).toEqual(
			{ checkboxes: [{ text: 'Rules', required: false }] }
		);
	});
});
