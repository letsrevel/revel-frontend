import { render, screen, waitFor, within } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { QueryClient } from '@tanstack/svelte-query';
import QueryClientTestWrapper from '$lib/test-utils/QueryClientTestWrapper.svelte';
import { authStore } from '$lib/stores/auth.svelte';
import Page from './+page.svelte';

vi.mock('$app/paths', () => ({
	resolve: (p: string, params: Record<string, string> = {}) =>
		p.replace('[slug]', params.slug ?? '').replace('[id]', params.id ?? '')
}));
vi.mock('$lib/stores/auth.svelte', () => ({ authStore: { accessToken: 'tok' } }));
vi.mock('svelte-sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock('$lib/api/generated/sdk.gen', () => ({
	organizationadminwebhooksListDestinations: vi.fn(),
	organizationadminwebhooksTestDestination: vi.fn(),
	organizationadminwebhooksEnableDestination: vi.fn(),
	organizationadminwebhooksDisableDestination: vi.fn(),
	organizationadminwebhooksDeleteDestination: vi.fn()
}));
import * as sdk from '$lib/api/generated/sdk.gen';

const list = vi.mocked(sdk.organizationadminwebhooksListDestinations);
const test = vi.mocked(sdk.organizationadminwebhooksTestDestination);
const del = vi.mocked(sdk.organizationadminwebhooksDeleteDestination);
const enable = vi.mocked(sdk.organizationadminwebhooksEnableDestination);
const disable = vi.mocked(sdk.organizationadminwebhooksDisableDestination);

const dest = (i: number) => ({
	id: `d${i}`,
	name: `Dest ${i}`,
	provider: 'slack',
	enabled: true,
	event_types: ['ticket.sold'],
	include_attendee_names: false,
	created_at: '2026-01-01T00:00:00Z',
	updated_at: '2026-01-01T00:00:00Z'
});

function setup() {
	const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
	render(QueryClientTestWrapper, {
		props: {
			client,
			component: Page,
			componentProps: { data: { organization: { id: 'o1', slug: 'acme', name: 'Acme' } } }
		}
	});
}

beforeEach(() => vi.clearAllMocks());

describe('webhooks list page', () => {
	it('renders a card per destination', async () => {
		list.mockResolvedValue({ data: [dest(1), dest(2)] } as never);
		setup();
		expect(await screen.findAllByTestId('destination-card')).toHaveLength(2);
		expect(screen.getByRole('link', { name: /Add destination/ })).toBeTruthy();
	});

	it('shows the empty state', async () => {
		list.mockResolvedValue({ data: [] } as never);
		setup();
		expect(await screen.findByText('No destinations yet')).toBeTruthy();
	});

	it('shows a not-available state when the API answers 404', async () => {
		list.mockResolvedValue({
			error: { code: 'org_webhooks_disabled', detail: 'x' },
			response: { status: 404 }
		} as never);
		setup();
		expect(await screen.findByText('Webhooks are not available')).toBeTruthy();
		expect(screen.queryByRole('link', { name: /Add destination/ })).toBeNull();
	});

	it('shows a load error for other failures', async () => {
		list.mockResolvedValue({ error: { detail: 'boom' }, response: { status: 500 } } as never);
		setup();
		expect(await screen.findByTestId('webhooks-load-error')).toBeTruthy();
	});

	it('disables Add at the limit and explains why', async () => {
		list.mockResolvedValue({ data: Array.from({ length: 10 }, (_, i) => dest(i)) } as never);
		setup();
		await screen.findAllByTestId('destination-card');
		const add = screen.getByRole('button', { name: /Add destination/ });
		expect(add.hasAttribute('disabled')).toBe(true);
		expect(add.hasAttribute('aria-describedby')).toBe(false);
		expect(screen.getByText(/limit of 10/)).toBeTruthy();
	});

	it('announces the test result in the card status region', async () => {
		list.mockResolvedValue({ data: [dest(1)] } as never);
		test.mockResolvedValue({ data: { ok: true, error_class: '' } } as never);
		setup();
		await userEvent.click(await screen.findByRole('button', { name: /Send test/ }));
		await waitFor(() =>
			expect(screen.getByRole('status').textContent).toContain('Test message sent.')
		);
		expect(test).toHaveBeenCalledWith(
			expect.objectContaining({ path: { slug: 'acme', destination_id: 'd1' } })
		);
	});

	it('shows an accessible error when the test call is refused', async () => {
		list.mockResolvedValue({ data: [dest(1)] } as never);
		test.mockResolvedValue({ error: { detail: 'no' }, response: { status: 403 } } as never);
		setup();
		await userEvent.click(await screen.findByRole('button', { name: /Send test/ }));
		const alert = await screen.findByTestId('webhooks-action-error');
		expect(alert.getAttribute('role')).toBe('alert');
		expect(alert.textContent).toContain('cannot change webhooks');
	});
	it('shows a failed delete inside the dialog and keeps it open', async () => {
		list.mockResolvedValue({ data: [dest(1)] } as never);
		del.mockResolvedValue({ error: { detail: 'no' }, response: { status: 403 } } as never);
		setup();
		await userEvent.click(await screen.findByRole('button', { name: /Delete/ }));
		const dialog = await screen.findByRole('dialog');
		await userEvent.click(within(dialog).getByRole('button', { name: 'Delete destination' }));
		const err = await within(dialog).findByTestId('delete-error');
		expect(err.getAttribute('role')).toBe('alert');
		expect(err.textContent).toContain('cannot change webhooks');
		expect(screen.getByRole('dialog')).toBeTruthy();
		expect(screen.queryByTestId('webhooks-action-error')).toBeNull();
	});

	it('closes the dialog and moves focus to the page header after a delete', async () => {
		list.mockResolvedValueOnce({ data: [dest(1)] } as never);
		list.mockResolvedValue({ data: [] } as never);
		del.mockResolvedValue({ data: undefined } as never);
		setup();
		await userEvent.click(await screen.findByRole('button', { name: /Delete/ }));
		const dialog = await screen.findByRole('dialog');
		await userEvent.click(within(dialog).getByRole('button', { name: 'Delete destination' }));
		await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
		await waitFor(() => expect(document.activeElement?.id).toBe('webhooks-page-header'));
	});

	it('calls Disable with the destination id for an enabled destination', async () => {
		list.mockResolvedValue({ data: [dest(1)] } as never);
		disable.mockResolvedValue({ data: { ...dest(1), enabled: false } } as never);
		setup();
		await userEvent.click(await screen.findByRole('button', { name: /^Disable/ }));
		await waitFor(() =>
			expect(disable).toHaveBeenCalledWith(
				expect.objectContaining({ path: { slug: 'acme', destination_id: 'd1' } })
			)
		);
		expect(enable).not.toHaveBeenCalled();
	});

	it('keeps the toggle pending until the list refetch lands', async () => {
		list.mockResolvedValueOnce({ data: [dest(1)] } as never);
		let resolveList!: (v: unknown) => void;
		list.mockImplementation(() => new Promise((r) => (resolveList = r)) as never);
		disable.mockResolvedValue({ data: { ...dest(1), enabled: false } } as never);
		setup();
		const button = await screen.findByRole('button', { name: /^Disable/ });
		await userEvent.click(button);
		await waitFor(() => expect(list).toHaveBeenCalledTimes(2));
		await waitFor(() => expect(disable).toHaveBeenCalled());
		expect((screen.getByRole('button', { name: /^Disable/ }) as HTMLButtonElement).disabled).toBe(
			true
		);
		resolveList({ data: [{ ...dest(1), enabled: false }] });
		await waitFor(() =>
			expect((screen.getByRole('button', { name: /^Enable/ }) as HTMLButtonElement).disabled).toBe(
				false
			)
		);
	});

	it('drops a deleted destination even when the list refetch fails', async () => {
		list.mockResolvedValueOnce({ data: Array.from({ length: 10 }, (_, i) => dest(i)) } as never);
		list.mockResolvedValue({ error: { detail: 'boom' }, response: { status: 500 } } as never);
		del.mockResolvedValue({ data: undefined } as never);
		setup();
		const card = (await screen.findAllByTestId('destination-card'))[0];
		await userEvent.click(within(card).getByRole('button', { name: /Delete/ }));
		const dialog = await screen.findByRole('dialog');
		await userEvent.click(within(dialog).getByRole('button', { name: 'Delete destination' }));
		await waitFor(() => expect(list).toHaveBeenCalledTimes(2));
		await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
		expect(screen.queryByRole('heading', { name: 'Dest 0' })).toBeNull();
		expect(screen.getAllByTestId('destination-card')).toHaveLength(9);
		// The freed slot re-enables Add.
		expect(screen.getByRole('link', { name: /Add destination/ })).toBeTruthy();
	});

	it('keeps the cached list when a background refetch fails', async () => {
		list.mockResolvedValueOnce({ data: [dest(1)] } as never);
		list.mockResolvedValue({ error: { detail: 'boom' }, response: { status: 500 } } as never);
		disable.mockResolvedValue({ data: { ...dest(1), enabled: false } } as never);
		setup();
		await userEvent.click(await screen.findByRole('button', { name: /^Disable/ }));
		await waitFor(() => expect(list).toHaveBeenCalledTimes(2));
		await waitFor(() =>
			expect((screen.getByRole('button', { name: /^Disable/ }) as HTMLButtonElement).disabled).toBe(
				false
			)
		);
		expect(screen.queryByTestId('webhooks-load-error')).toBeNull();
		expect(screen.getByRole('heading', { name: 'Dest 1' })).toBeTruthy();
	});

	it('calls Enable with the destination id for a disabled destination', async () => {
		list.mockResolvedValue({
			data: [{ ...dest(1), enabled: false, disabled_reason: 'disabled by the organization' }]
		} as never);
		enable.mockResolvedValue({ data: dest(1) } as never);
		setup();
		await userEvent.click(await screen.findByRole('button', { name: /^Enable/ }));
		await waitFor(() =>
			expect(enable).toHaveBeenCalledWith(
				expect.objectContaining({ path: { slug: 'acme', destination_id: 'd1' } })
			)
		);
		expect(disable).not.toHaveBeenCalled();
	});

	it('keeps each card pending state and error independent', async () => {
		list.mockResolvedValue({ data: [dest(1), dest(2)] } as never);
		let resolveTest: (v: unknown) => void = () => undefined;
		test.mockImplementation(() => new Promise((r) => (resolveTest = r)) as never);
		disable.mockResolvedValue({ error: { detail: 'no' }, response: { status: 403 } } as never);
		setup();
		const testA = await screen.findByRole('button', { name: /Send test.*Dest 1/ });
		await userEvent.click(testA);
		await waitFor(() => expect(testA.hasAttribute('disabled')).toBe(true));
		// A second card finishes (with an error) while the first test is still in flight.
		await userEvent.click(screen.getByRole('button', { name: /^Disable.*Dest 2/ }));
		await screen.findByTestId('webhooks-action-error');
		expect(testA.hasAttribute('disabled')).toBe(true);
		resolveTest({ data: { ok: true, error_class: '' } });
		await waitFor(() => expect(testA.hasAttribute('disabled')).toBe(false));
		// Card 2's error survives card 1 settling.
		expect(screen.getByTestId('webhooks-action-error')).toBeTruthy();
	});

	it('lists an unsupported provider as a read-only card with Delete only', async () => {
		list.mockResolvedValue({
			data: [{ ...dest(99), provider: 'generic', name: 'Generic one' }]
		} as never);
		setup();
		const card = await screen.findByTestId('destination-card');
		expect(within(card).getByTestId('unsupported-provider')).toBeTruthy();
		expect(within(card).getByRole('button', { name: /Delete/ })).toBeTruthy();
		expect(within(card).queryByRole('link', { name: /Edit/ })).toBeNull();
		expect(within(card).queryByRole('button', { name: /Send test/ })).toBeNull();
		expect(within(card).queryByRole('button', { name: /^(Enable|Disable)/ })).toBeNull();
		expect(screen.queryByText('No destinations yet')).toBeNull();
	});

	it('shows an action error inside the card it belongs to', async () => {
		list.mockResolvedValue({ data: [dest(1), dest(2)] } as never);
		disable.mockResolvedValue({ error: { detail: 'no' }, response: { status: 403 } } as never);
		setup();
		await userEvent.click(await screen.findByRole('button', { name: /^Disable.*Dest 2/ }));
		const err = await screen.findByTestId('webhooks-action-error');
		const cards = screen.getAllByTestId('destination-card');
		expect(within(cards[1]).getByTestId('webhooks-action-error')).toBe(err);
		expect(within(cards[0]).queryByTestId('webhooks-action-error')).toBeNull();
	});

	it('shows the loading state, not an error or empty state, while there is no token', async () => {
		(authStore as { accessToken: string | null }).accessToken = null;
		try {
			list.mockResolvedValue({ data: [] } as never);
			setup();
			expect(await screen.findByRole('status')).toBeTruthy();
			expect(screen.queryByTestId('webhooks-load-error')).toBeNull();
			expect(screen.queryByText('No destinations yet')).toBeNull();
			expect(list).not.toHaveBeenCalled();
		} finally {
			(authStore as { accessToken: string | null }).accessToken = 'tok';
		}
	});
});
