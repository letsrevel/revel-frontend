import { render, screen, waitFor, fireEvent, within } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { QueryClient } from '@tanstack/svelte-query';
import * as m from '$lib/paraglide/messages.js';
import QueryClientTestWrapper from '$lib/test-utils/QueryClientTestWrapper.svelte';
import SeriesPassForm from './SeriesPassForm.svelte';
import type {
	EventInListSchema,
	SeriesPassAdminSchema,
	TicketTierDetailSchema
} from '$lib/api/generated/types.gen';

vi.mock('$lib/api', async (importOriginal) => ({
	...(await importOriginal<typeof import('$lib/api')>()),
	seriespassadminUpdateSeriesPass: vi.fn(),
	seriespassadminCreateSeriesPass: vi.fn(),
	eventadminticketsListTicketTiers: vi.fn()
}));
import {
	seriespassadminUpdateSeriesPass,
	seriespassadminCreateSeriesPass,
	eventadminticketsListTicketTiers
} from '$lib/api';

vi.mock('svelte-sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const pass = {
	id: 'pass-1',
	name: 'Season',
	description: null,
	price: '30.00',
	pro_rata_discount: '0',
	currency: 'EUR',
	payment_method: 'online',
	purchasable_by: 'public',
	visibility: 'public',
	sales_start_at: null,
	sales_end_at: null,
	total_quantity: null,
	tier_links: [],
	holder_count: 0
} as unknown as SeriesPassAdminSchema;

function renderForm(p: SeriesPassAdminSchema = pass) {
	const onClose = vi.fn();
	render(QueryClientTestWrapper, {
		props: {
			client: new QueryClient({
				defaultOptions: { queries: { retry: false }, mutations: { retry: false } }
			}),
			component: SeriesPassForm,
			componentProps: {
				seriesId: 'series-1',
				accessToken: 'tok',
				pass: p,
				upcomingEvents: [],
				onClose
			}
		}
	});
	return { onClose };
}

describe('SeriesPassForm — non-members rule and stricter-link 400 (#1172)', () => {
	beforeEach(() => vi.clearAllMocks());

	it('offers "Non-members only" and documents that it blocks all active members', async () => {
		renderForm();
		const select = screen.getByLabelText('Who can buy');
		expect(screen.getByRole('option', { name: 'Non-members only' })).toBeInTheDocument();

		await userEvent.selectOptions(select, 'non_members');

		const help = screen.getByTestId('pass-non-members-help');
		expect(help).toHaveTextContent('Blocks every active member');
		expect(help).toHaveTextContent('no tier-level exclusion');
		expect(select.getAttribute('aria-describedby')).toContain('pass-non-members-help');
	});

	it('saves non_members as the new rule', async () => {
		vi.mocked(seriespassadminUpdateSeriesPass).mockResolvedValue({
			data: { ...pass, purchasable_by: 'non_members' },
			error: undefined,
			response: { ok: true, status: 200 } as Response
		} as never);
		const { onClose } = renderForm();

		await userEvent.selectOptions(screen.getByLabelText('Who can buy'), 'non_members');
		await userEvent.click(screen.getByRole('button', { name: /save/i }));

		await waitFor(() => expect(onClose).toHaveBeenCalled());
		expect(vi.mocked(seriespassadminUpdateSeriesPass).mock.calls[0][0].body).toMatchObject({
			purchasable_by: 'non_members'
		});
	});

	it('shows the 400 for a rule change that would strand a link beside the select, once', async () => {
		const message =
			'A covered tier has a stricter purchase rule; change the tier or unlink it first.';
		vi.mocked(seriespassadminUpdateSeriesPass).mockResolvedValue({
			data: undefined,
			error: { errors: { purchasable_by: [message] } },
			response: { ok: false, status: 400 } as Response
		} as never);
		const { onClose } = renderForm();

		await userEvent.selectOptions(screen.getByLabelText('Who can buy'), 'non_members');
		await userEvent.click(screen.getByRole('button', { name: /save/i }));

		const inline = await screen.findByTestId('pass-purchasable-by-error');
		expect(inline).toHaveTextContent(message);
		expect(screen.getByLabelText('Who can buy').getAttribute('aria-describedby')).toContain(
			inline.id
		);
		// Not duplicated in the form-level alert, and the dialog stays open.
		expect(screen.getAllByText(message)).toHaveLength(1);
		expect(onClose).not.toHaveBeenCalled();
	});

	it('still raises a non-field error at form level', async () => {
		vi.mocked(seriespassadminUpdateSeriesPass).mockResolvedValue({
			data: undefined,
			error: { detail: 'Something else went wrong.' },
			response: { ok: false, status: 400 } as Response
		} as never);
		renderForm();

		await userEvent.click(screen.getByRole('button', { name: /save/i }));

		expect(await screen.findByText('Something else went wrong.')).toBeInTheDocument();
	});

	it('edit mode: coverage-field errors have no inline slot, so they reach the form alert', async () => {
		vi.mocked(seriespassadminUpdateSeriesPass).mockResolvedValue({
			data: undefined,
			error: { errors: { tier: ['Tier is not valid for this pass.'] } },
			response: { ok: false, status: 400 } as Response
		} as never);
		renderForm();

		await userEvent.click(screen.getByRole('button', { name: /save/i }));

		expect(await screen.findByText(/Tier is not valid for this pass\./)).toBeInTheDocument();
	});
});

describe('SeriesPassForm — setting warnings (#1314)', () => {
	beforeEach(() => vi.clearAllMocks());

	const NOW = Date.parse('2027-01-01T00:00:00Z');
	const link = (id: string, event_start: string, extra: Record<string, unknown> = {}) => ({
		id,
		event_id: `e-${id}`,
		tier_id: `t-${id}`,
		event_start,
		event_status: 'open',
		event_visibility: 'public',
		event_type: 'public',
		tier_purchasable_by: 'public',
		...extra
	});
	const threeLinks = [
		link('1', '2027-02-01T18:00:00Z'),
		link('2', '2027-03-01T18:00:00Z'),
		link('3', '2027-04-01T18:00:00Z')
	];

	function renderWarnForm(props: Record<string, unknown>) {
		render(QueryClientTestWrapper, {
			props: {
				client: new QueryClient({
					defaultOptions: { queries: { retry: false }, mutations: { retry: false } }
				}),
				component: SeriesPassForm,
				componentProps: {
					seriesId: 'series-1',
					accessToken: 'tok',
					upcomingEvents: [],
					now: NOW,
					onClose: vi.fn(),
					...props
				}
			}
		});
	}

	it('shows E1-order live while the sales dates are typed (edit)', async () => {
		renderWarnForm({ pass: { ...pass, tier_links: threeLinks } });
		const list = screen.getByTestId('series-pass-form-warnings');
		expect(within(list).queryByRole('list')).toBeNull();

		await fireEvent.input(screen.getByLabelText('Sales start'), {
			target: { value: '2027-01-10T10:00' }
		});
		await fireEvent.input(screen.getByLabelText('Sales end'), {
			target: { value: '2027-01-05T10:00' }
		});

		await waitFor(() =>
			expect(within(list).getByText('Sales end before they start')).toBeInTheDocument()
		);
		expect(within(list).getByRole('link', { name: /Change sales end/ })).toHaveAttribute(
			'href',
			'#pass-sales-end'
		);
	});

	it('shows E5 for a saved pass with a draft covered event', () => {
		renderWarnForm({
			pass: {
				...pass,
				tier_links: [
					threeLinks[0],
					threeLinks[1],
					link('3', '2027-04-01T18:00:00Z', { event_status: 'draft' })
				]
			}
		});
		const list = screen.getByTestId('series-pass-form-warnings');
		expect(within(list).getByText('Pass cannot be bought now')).toBeInTheDocument();
	});

	it('shows E6 for a private covered event', () => {
		renderWarnForm({
			pass: {
				...pass,
				tier_links: [
					threeLinks[0],
					threeLinks[1],
					link('3', '2027-04-01T18:00:00Z', { event_visibility: 'private' })
				]
			}
		});
		const list = screen.getByTestId('series-pass-form-warnings');
		expect(within(list).getByText('Pass covers a hidden event')).toBeInTheDocument();
	});

	it('E7 uses the saved purchasable_by, not the live select', async () => {
		// Saved rule "public" with a members-only tier link: stricter -> E7 fires.
		renderWarnForm({
			pass: {
				...pass,
				purchasable_by: 'public',
				tier_links: [
					threeLinks[0],
					threeLinks[1],
					link('3', '2027-04-01T18:00:00Z', { tier_purchasable_by: 'members' })
				]
			}
		});
		const list = screen.getByTestId('series-pass-form-warnings');
		expect(within(list).getByText('Linked event or tier has stricter access')).toBeInTheDocument();

		// Changing the live select to "members" must not change E7 (still the saved rule).
		await userEvent.selectOptions(screen.getByLabelText('Who can buy'), 'members');
		expect(within(list).getByText('Linked event or tier has stricter access')).toBeInTheDocument();
	});

	it('E7 stays silent for a legacy-free pass even when the live select changes', async () => {
		renderWarnForm({ pass: { ...pass, tier_links: threeLinks } });
		const list = screen.getByTestId('series-pass-form-warnings');
		await userEvent.selectOptions(screen.getByLabelText('Who can buy'), 'members');
		expect(within(list).queryByText('Linked event or tier has stricter access')).toBeNull();
	});

	it('explains the sales-end rule and links the text with aria-describedby', () => {
		renderWarnForm({ pass: { ...pass, tier_links: threeLinks } });
		const help = screen.getByText(
			'Sales stop when fewer than two covered events remain, even before this date.'
		);
		const input = screen.getByLabelText('Sales end');
		expect(input.getAttribute('aria-describedby')).toContain(help.id);
	});

	it('shows E3 when the organization has no Stripe account', () => {
		renderWarnForm({
			pass: { ...pass, tier_links: threeLinks },
			organizationStripeConnected: false
		});
		const list = screen.getByTestId('series-pass-form-warnings');
		expect(within(list).getByText('Online payments are not set up')).toBeInTheDocument();
	});

	it('shows no warning for an inactive pass in edit mode', () => {
		renderWarnForm({
			pass: { ...pass, is_active: false, tier_links: threeLinks },
			organizationStripeConnected: false
		});
		const list = screen.getByTestId('series-pass-form-warnings');
		expect(within(list).queryByRole('list')).toBeNull();
		expect(screen.queryByText('Online payments are not set up')).toBeNull();
	});

	it('does not show E3 when the prop is not given', () => {
		renderWarnForm({ pass: { ...pass, tier_links: threeLinks } });
		expect(screen.queryByText('Online payments are not set up')).toBeNull();
	});

	it('shows E4b in create mode once the selected tiers are loaded', async () => {
		const events = ['a', 'b'].map((id, i) => ({
			id: `evt-${id}`,
			name: `Week ${id}`,
			status: 'open',
			start: `2027-0${i + 2}-01T18:00:00Z`
		})) as unknown as EventInListSchema[];
		vi.mocked(eventadminticketsListTicketTiers).mockResolvedValue({
			data: {
				results: [
					{
						id: 'tier-x',
						name: 'GA',
						price: '10.00',
						currency: 'EUR',
						seat_assignment_mode: 'none',
						price_type: 'fixed',
						purchasable_by: 'public',
						restricted_to_membership_tiers: []
					} as unknown as TicketTierDetailSchema
				]
			},
			error: undefined,
			response: { ok: true } as Response
		} as never);
		renderWarnForm({ pass: null, upcomingEvents: events });
		const list = screen.getByTestId('series-pass-form-warnings');

		await fireEvent.input(screen.getByLabelText(/^Price/), { target: { value: '50' } });

		await waitFor(() =>
			expect(within(list).getByText('Pass costs more than the tickets')).toBeInTheDocument()
		);
		// Create mode: unsaved, so Info warnings carry no dismiss button.
		expect(within(list).queryByRole('button', { name: /Dismiss/ })).toBeNull();
	});

	it('does not show E5 in create mode for selected draft events', async () => {
		const events = ['a', 'b'].map((id, i) => ({
			id: `evt-${id}`,
			name: `Week ${id}`,
			status: 'draft',
			start: `2027-0${i + 2}-01T18:00:00Z`
		})) as unknown as EventInListSchema[];
		vi.mocked(eventadminticketsListTicketTiers).mockResolvedValue({
			data: {
				results: [
					{
						id: 'tier-x',
						name: 'GA',
						price: '10.00',
						currency: 'EUR',
						seat_assignment_mode: 'none',
						price_type: 'fixed',
						purchasable_by: 'public',
						restricted_to_membership_tiers: []
					} as unknown as TicketTierDetailSchema
				]
			},
			error: undefined,
			response: { ok: true } as Response
		} as never);
		renderWarnForm({ pass: null, upcomingEvents: events });
		const list = screen.getByTestId('series-pass-form-warnings');
		// Draft events are not pre-selected: pick both by hand, then check E5 stays absent.
		await screen.findByLabelText(/Week a/);
		const mapping = screen.getByTestId('pass-tier-mapping');
		await waitFor(() => expect(within(mapping).getAllByRole('checkbox')[0]).toBeEnabled());
		for (const box of within(mapping).getAllByRole('checkbox')) await userEvent.click(box);
		// E4b shows with a high price once both are selected.
		await fireEvent.input(screen.getByLabelText(/^Price/), { target: { value: '50' } });
		await waitFor(() =>
			expect(within(list).getByText('Pass costs more than the tickets')).toBeInTheDocument()
		);
		expect(within(list).queryByText('Pass cannot be bought now')).toBeNull();
	});
});

// BE #1643 (#1602): pass create/update answer 400 `{errors:{<model field>:[msg]}}`
// (`sales_end_at`, `price`), 400 `{detail}` and 422 `{detail}`. The user must read the
// backend text, never only the generic fallback.
describe('SeriesPassForm — backend 400/422 messages reach the user (#1602)', () => {
	beforeEach(() => vi.clearAllMocks());

	const reject = (error: unknown, status: number) =>
		({
			data: undefined,
			error,
			response: { ok: false, status } as Response
		}) as never;

	const freePass = { ...pass, payment_method: 'free', price: '5.00' } as SeriesPassAdminSchema;

	async function submitEdit(p: SeriesPassAdminSchema = pass) {
		renderForm(p);
		await userEvent.click(screen.getByRole('button', { name: /save/i }));
	}

	async function submitCreate(opts: { free?: boolean } = {}) {
		const events = ['a', 'b'].map((id, i) => ({
			id: `evt-${id}`,
			name: `Week ${id}`,
			status: 'open',
			start: `2027-0${i + 2}-01T18:00:00Z`
		})) as unknown as EventInListSchema[];
		vi.mocked(eventadminticketsListTicketTiers).mockResolvedValue({
			data: {
				results: [
					{
						id: 'tier-x',
						name: 'GA',
						price: '10.00',
						currency: 'EUR',
						seat_assignment_mode: 'none',
						price_type: 'fixed',
						purchasable_by: 'public',
						restricted_to_membership_tiers: []
					} as unknown as TicketTierDetailSchema
				]
			},
			error: undefined,
			response: { ok: true } as Response
		} as never);
		const onClose = vi.fn();
		render(QueryClientTestWrapper, {
			props: {
				client: new QueryClient({
					defaultOptions: { queries: { retry: false }, mutations: { retry: false } }
				}),
				component: SeriesPassForm,
				componentProps: {
					seriesId: 'series-1',
					accessToken: 'tok',
					pass: null,
					upcomingEvents: events,
					onClose
				}
			}
		});
		await fireEvent.input(screen.getByLabelText(/^Name/), { target: { value: 'Season' } });
		await fireEvent.input(screen.getByLabelText(/^Price/), { target: { value: '5' } });
		await fireEvent.input(screen.getByLabelText(/^Pro-rata discount/), {
			target: { value: '0' }
		});
		if (opts.free) {
			await userEvent.selectOptions(screen.getByLabelText('Payment method'), 'free');
		}
		// Wait for the OUTCOME of the default tier pick: both events checked.
		const mapping = screen.getByTestId('pass-tier-mapping');
		await waitFor(() => {
			const boxes = within(mapping).getAllByRole('checkbox');
			expect(boxes).toHaveLength(2);
			boxes.forEach((box) => expect(box).toBeChecked());
		});
		await userEvent.click(screen.getByRole('button', { name: /^create/i }));
		await waitFor(() => expect(seriespassadminCreateSeriesPass).toHaveBeenCalled());
		return { onClose };
	}

	it('edit: 400 sales_end_at error shows the backend message', async () => {
		const msg = 'Pass sales end time must be after the sales start time.';
		vi.mocked(seriespassadminUpdateSeriesPass).mockResolvedValue(
			reject({ errors: { sales_end_at: [msg] } }, 400)
		);
		await submitEdit();
		expect(await screen.findByRole('alert')).toHaveTextContent(msg);
	});

	it('edit: 400 price error for a FREE pass shows once, beside the price field', async () => {
		const msg = 'A free pass cannot have a price.';
		vi.mocked(seriespassadminUpdateSeriesPass).mockResolvedValue(
			reject({ errors: { price: [msg] } }, 400)
		);
		await submitEdit(freePass);
		expect(screen.getByLabelText('Payment method')).toHaveValue('free');
		expect(await screen.findByText(msg)).toBeInTheDocument();
		expect(vi.mocked(seriespassadminUpdateSeriesPass).mock.calls[0][0].body).toMatchObject({
			payment_method: 'free'
		});
		expect(screen.getAllByText(msg)).toHaveLength(1);
		expect(screen.getByLabelText(/^Price/).closest('div')?.parentElement).toHaveTextContent(msg);
	});

	it('edit: 400 detail (online pass without Stripe) shows the detail text', async () => {
		const msg = 'Connect Stripe before selling online passes.';
		vi.mocked(seriespassadminUpdateSeriesPass).mockResolvedValue(reject({ detail: msg }, 400));
		await submitEdit();
		expect(await screen.findByRole('alert')).toHaveTextContent(msg);
	});

	it('edit: 422 detail (billing info) shows the detail text', async () => {
		const msg = 'Complete your billing information first.';
		vi.mocked(seriespassadminUpdateSeriesPass).mockResolvedValue(reject({ detail: msg }, 422));
		await submitEdit();
		expect(await screen.findByRole('alert')).toHaveTextContent(msg);
	});

	it('edit: an unrendered or non-field error key still reaches the user', async () => {
		const msg = 'Something is wrong with the whole pass.';
		vi.mocked(seriespassadminUpdateSeriesPass).mockResolvedValue(
			reject({ errors: { __all__: [msg] } }, 400)
		);
		await submitEdit();
		expect(await screen.findByRole('alert')).toHaveTextContent(msg);
	});

	it('create: 400 sales_end_at error shows the backend message', async () => {
		const msg = 'Pass sales end time must be after the sales start time.';
		vi.mocked(seriespassadminCreateSeriesPass).mockResolvedValue(
			reject({ errors: { sales_end_at: [msg] } }, 400)
		);
		const { onClose } = await submitCreate();
		expect(await screen.findByRole('alert')).toHaveTextContent(msg);
		expect(onClose).not.toHaveBeenCalled();
	});

	it('create: 400 price error for a FREE pass shows beside the price field', async () => {
		const msg = 'A free pass cannot have a price.';
		vi.mocked(seriespassadminCreateSeriesPass).mockResolvedValue(
			reject({ errors: { price: [msg] } }, 400)
		);
		await submitCreate({ free: true });
		expect(await screen.findByText(msg)).toBeInTheDocument();
		expect(vi.mocked(seriespassadminCreateSeriesPass).mock.calls[0][0].body).toMatchObject({
			payment_method: 'free'
		});
		expect(screen.getAllByText(msg)).toHaveLength(1);
	});

	it('create: 400 detail shows the detail text', async () => {
		const msg = 'Connect Stripe before selling online passes.';
		vi.mocked(seriespassadminCreateSeriesPass).mockResolvedValue(reject({ detail: msg }, 400));
		await submitCreate();
		expect(await screen.findByRole('alert')).toHaveTextContent(msg);
	});

	it('create: 422 detail shows the detail text', async () => {
		const msg = 'Complete your billing information first.';
		vi.mocked(seriespassadminCreateSeriesPass).mockResolvedValue(reject({ detail: msg }, 422));
		await submitCreate();
		expect(await screen.findByRole('alert')).toHaveTextContent(msg);
	});
});

describe('SeriesPassForm — inline field errors (#1345)', () => {
	beforeEach(() => vi.clearAllMocks());

	it.each([
		['name', /^Name/, 'pass-name-error'],
		['price', /^Price/, 'pass-price-error'],
		['pro_rata_discount', /^Pro-rata discount/, 'pass-pro-rata-discount-error'],
		['currency', /^Currency/, 'pass-currency-error'],
		['payment_method', /^Payment method/, 'pass-payment-method-error'],
		['total_quantity', /^Total quantity|^Quantity/, 'pass-total-quantity-error'],
		['sales_start_at', /^Sales start/, 'pass-sales-start-at-error'],
		['sales_end_at', /^Sales end/, 'pass-sales-end-at-error']
	])('describes the %s control with its error, once', async (field, label, id) => {
		const msg = `Bad ${field}.`;
		vi.mocked(seriespassadminUpdateSeriesPass).mockResolvedValue({
			data: undefined,
			error: { errors: { [`payload.${field}`]: [msg] } },
			response: { ok: false, status: 400 } as Response
		} as never);
		renderForm();
		const control = screen.getByLabelText(label);
		expect(control).not.toHaveAttribute('aria-invalid');

		await userEvent.click(screen.getByRole('button', { name: /save/i }));

		const error = await screen.findByTestId(id);
		expect(error).toHaveAttribute('id', id);
		expect(error).toHaveAttribute('role', 'alert');
		expect(control).toHaveAttribute('aria-invalid', 'true');
		expect(control).toHaveAccessibleDescription(expect.stringContaining(msg));
		// The form-level alert (which would show it with a raw key prefix) does not repeat it.
		await waitFor(() => expect(screen.getByRole('button', { name: /^Save/ })).toBeEnabled());
		expect(screen.getAllByText(msg, { exact: false })).toHaveLength(1);
		expect(screen.getAllByRole('alert')).toHaveLength(1);
	});

	it('keeps the existing hints in the accessible description', () => {
		renderForm();
		expect(screen.getByLabelText(/^Sales end/)).toHaveAccessibleDescription(
			'Sales stop when fewer than two covered events remain, even before this date.'
		);
		expect(screen.getByLabelText(/^Pro-rata discount/).getAttribute('aria-describedby')).toBe(
			'pass-pro-rata-hint'
		);
	});
});

describe('SeriesPassForm — E2 (#1345)', () => {
	beforeEach(() => vi.clearAllMocks());

	const title = 'Fewer than two upcoming events';

	it('shows E2 without a fix link in edit mode when fewer than two events are upcoming', () => {
		renderForm({
			...pass,
			tier_links: [
				{ id: 'l1', event_id: 'e1', event_start: '2099-02-01T18:00:00Z', event_status: 'open' }
			]
		} as unknown as SeriesPassAdminSchema);
		const list = screen.getByTestId('series-pass-form-warnings');
		expect(within(list).getByText(title)).toBeInTheDocument();
		expect(within(list).queryByRole('link')).toBeNull();
	});

	it('does not show E2 in create mode', () => {
		renderForm(null as unknown as SeriesPassAdminSchema);
		// Positive control: create mode renders the mapping section.
		expect(screen.getByTestId('pass-tier-mapping')).toBeInTheDocument();
		expect(screen.queryByText(title)).toBeNull();
	});
});

describe('SeriesPassForm — coverage pre-selection (#1345)', () => {
	beforeEach(() => vi.clearAllMocks());

	it('pre-selects the open event and not the draft one', async () => {
		vi.mocked(eventadminticketsListTicketTiers).mockResolvedValue({
			data: {
				results: [
					{ id: 'tier-x', name: 'GA', price: '10.00', currency: 'EUR', purchasable_by: 'public' }
				]
			},
			error: undefined,
			response: { ok: true } as Response
		} as never);
		render(QueryClientTestWrapper, {
			props: {
				client: new QueryClient({ defaultOptions: { queries: { retry: false } } }),
				component: SeriesPassForm,
				componentProps: {
					seriesId: 'series-1',
					accessToken: 'tok',
					pass: null,
					upcomingEvents: [
						{ id: 'evt-a', name: 'Open week', status: 'open', start: '2027-02-01T18:00:00Z' },
						{ id: 'evt-b', name: 'Draft week', status: 'draft', start: '2027-03-01T18:00:00Z' }
					],
					onClose: vi.fn()
				}
			}
		});
		await waitFor(() => expect(screen.getByRole('checkbox', { name: /Open week/ })).toBeChecked());
		const draft = screen.getByRole('checkbox', { name: /Draft week/ });
		expect(draft).not.toBeChecked();
		expect(draft).toBeEnabled();
	});
});

describe('SeriesPassForm: failed tier load (#1592)', () => {
	beforeEach(() => vi.resetAllMocks());

	it('does not submit a pass that covers only the events that loaded', async () => {
		const ok = {
			data: {
				results: [
					{ id: 'tier-x', name: 'GA', price: '10.00', currency: 'EUR', purchasable_by: 'public' }
				],
				next: null
			}
		};
		vi.mocked(eventadminticketsListTicketTiers).mockImplementation(
			(options) =>
				Promise.resolve(
					options.path.event_id === 'evt-c' ? { error: {}, response: undefined } : ok
				) as never
		);
		render(QueryClientTestWrapper, {
			props: {
				client: new QueryClient({ defaultOptions: { queries: { retry: false } } }),
				component: SeriesPassForm,
				componentProps: {
					seriesId: 'series-1',
					accessToken: 'tok',
					pass: null,
					upcomingEvents: ['a', 'b', 'c'].map((id, i) => ({
						id: `evt-${id}`,
						name: `Week ${id}`,
						status: 'open',
						start: `2027-0${i + 2}-01T18:00:00Z`
					})),
					onClose: vi.fn()
				}
			}
		});

		expect(await screen.findByText(m['seriesPassAdmin.tiersLoadFailed']())).toBeInTheDocument();
		// The retry button is inside the form: it must not submit it.
		await userEvent.click(screen.getByRole('button', { name: m['seriesPass.retry']() }));
		expect(screen.queryByText(m['seriesPassAdmin.needTwoEvents']())).toBeNull();

		const form = screen.getByTestId('pass-tier-mapping').closest('form');
		expect(form).not.toBeNull();
		await fireEvent.submit(form as HTMLFormElement);

		expect(await screen.findByText(m['seriesPassAdmin.needTwoEvents']())).toBeInTheDocument();
		expect(seriespassadminCreateSeriesPass).not.toHaveBeenCalled();
	});
});
