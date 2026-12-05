import { render, screen, waitFor } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { QueryClient } from '@tanstack/svelte-query';
import QueryClientTestWrapper from '$lib/test-utils/QueryClientTestWrapper.svelte';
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
		expect(
			document.getElementById(add.getAttribute('aria-describedby') as string)?.textContent
		).toContain('limit of 10');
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
});
