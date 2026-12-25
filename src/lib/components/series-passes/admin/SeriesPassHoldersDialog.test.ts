import { render, screen, waitFor, within } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { QueryClient } from '@tanstack/svelte-query';
import { toast } from 'svelte-sonner';
import QueryClientTestWrapper from '$lib/test-utils/QueryClientTestWrapper.svelte';
import SeriesPassHoldersDialog from './SeriesPassHoldersDialog.svelte';
import {
	seriespassadminListSeriesPassHolders,
	seriespassadminConfirmSeriesPassPayment
} from '$lib/api';
import type { SeriesPassSchema } from '$lib/api/generated/types.gen';

vi.mock('$lib/api', async (importOriginal) => ({
	...(await importOriginal<typeof import('$lib/api')>()),
	seriespassadminListSeriesPassHolders: vi.fn(),
	seriespassadminConfirmSeriesPassPayment: vi.fn()
}));
vi.mock('svelte-sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const pass = {
	id: 'pass-1',
	name: 'Season',
	currency: 'EUR',
	payment_method: 'offline'
} as unknown as SeriesPassSchema;

const holder = {
	id: 'held-1',
	status: 'pending',
	erased: false,
	price_paid: '20.00',
	created_at: '2026-12-01T10:00:00Z',
	user: { first_name: 'Alex', last_name: 'Doe', display_name: 'Alex Doe', email: 'a@example.com' }
};

const WARNING = /this person is banned from your organization: keep the pass/i;

async function confirmPayment(holderBanned: boolean): Promise<void> {
	vi.mocked(seriespassadminConfirmSeriesPassPayment).mockResolvedValue({
		data: { ...holder, status: 'active', holder_banned: holderBanned }
	} as never);
	render(QueryClientTestWrapper, {
		props: {
			client: new QueryClient({
				defaultOptions: { queries: { retry: false }, mutations: { retry: false } }
			}),
			component: SeriesPassHoldersDialog,
			componentProps: { seriesId: 'series-1', pass, accessToken: 'tok', onClose: vi.fn() }
		}
	});
	const user = userEvent.setup();
	await user.click(await screen.findByRole('button', { name: 'Confirm payment' }));
	await waitFor(() => expect(screen.getAllByRole('dialog')).toHaveLength(2));
	const confirmDialog = screen.getAllByRole('dialog')[1];
	await user.click(within(confirmDialog).getByRole('button', { name: 'Confirm payment' }));
}

describe('SeriesPassHoldersDialog: banned holder warning', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		vi.mocked(seriespassadminListSeriesPassHolders).mockResolvedValue({
			data: { results: [holder], count: 1 }
		} as never);
	});

	it('warns in an alert, and skips the success toast, when the holder is banned', async () => {
		await confirmPayment(true);

		const alert = await screen.findByRole('alert');
		expect(alert).toHaveTextContent(WARNING);
		expect(alert).toHaveTextContent('Alex Doe');
		expect(toast.success).not.toHaveBeenCalled();
	});

	it('only reports success when the holder is not banned', async () => {
		await confirmPayment(false);

		await waitFor(() => expect(toast.success).toHaveBeenCalledOnce());
		expect(screen.queryByText(WARNING)).not.toBeInTheDocument();
	});
});
