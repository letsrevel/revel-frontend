import { render, screen, waitFor, within } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { QueryClient } from '@tanstack/svelte-query';
import { toast } from 'svelte-sonner';
import * as m from '$lib/paraglide/messages.js';
import QueryClientTestWrapper from '$lib/test-utils/QueryClientTestWrapper.svelte';
import SeriesPassHoldersDialog from './SeriesPassHoldersDialog.svelte';
import {
	seriespassadminListSeriesPassHolders,
	seriespassadminConfirmSeriesPassPayment,
	seriespassadminCancelSeriesPass
} from '$lib/api';
import type { SeriesPassSchema } from '$lib/api/generated/types.gen';

vi.mock('$lib/api', async (importOriginal) => ({
	...(await importOriginal<typeof import('$lib/api')>()),
	seriespassadminListSeriesPassHolders: vi.fn(),
	seriespassadminConfirmSeriesPassPayment: vi.fn(),
	seriespassadminCancelSeriesPass: vi.fn()
}));
vi.mock('svelte-sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() } }));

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

const WARNING = /this person is banned from Org: keep the pass/i;

function confirmResponse(holderBanned: boolean): never {
	return { data: { ...holder, status: 'active', holder_banned: holderBanned } } as never;
}

async function confirmPayment(holderBanned: boolean): Promise<ReturnType<typeof render>> {
	if (!vi.mocked(seriespassadminConfirmSeriesPassPayment).getMockImplementation()) {
		vi.mocked(seriespassadminConfirmSeriesPassPayment).mockResolvedValue(
			confirmResponse(holderBanned)
		);
	}
	const view = render(QueryClientTestWrapper, {
		props: {
			client: new QueryClient({
				defaultOptions: { queries: { retry: false }, mutations: { retry: false } }
			}),
			component: SeriesPassHoldersDialog,
			componentProps: {
				seriesId: 'series-1',
				pass,
				accessToken: 'tok',
				organizationName: 'Org',
				onClose: vi.fn()
			}
		}
	});
	const user = userEvent.setup();
	await user.click(await screen.findByRole('button', { name: 'Confirm payment' }));
	await waitFor(() => expect(screen.getAllByRole('dialog')).toHaveLength(2));
	const confirmDialog = screen.getAllByRole('dialog')[1];
	await user.click(within(confirmDialog).getByRole('button', { name: 'Confirm payment' }));
	return view;
}

describe('SeriesPassHoldersDialog: banned holder warning', () => {
	beforeEach(() => {
		vi.resetAllMocks();
		vi.mocked(seriespassadminListSeriesPassHolders).mockResolvedValue({
			data: { results: [holder], count: 1 }
		} as never);
	});

	it('warns in an alert, and skips the success toast, when the holder is banned', async () => {
		await confirmPayment(true);

		const alert = await screen.findByRole('alert');
		expect(alert).toHaveTextContent(WARNING);
		expect(alert).toHaveTextContent('Alex Doe');
		// The confirm dialog closes after the refetch in the success path, so wait for it
		// before asserting that no success toast was raised.
		await waitFor(() => expect(screen.getAllByRole('dialog')).toHaveLength(1));
		expect(toast.success).not.toHaveBeenCalled();
	});

	it('keeps the organization of the payment when the page moves to another one', async () => {
		const view = await confirmPayment(true);
		const before = (await screen.findByRole('alert')).textContent;
		await view.rerender({
			componentProps: {
				seriesId: 'series-1',
				pass,
				accessToken: 'tok',
				organizationName: 'Other',
				onClose: vi.fn()
			}
		});

		expect(before).toMatch(WARNING);
		expect(screen.getByRole('alert')).toHaveTextContent(before ?? '', {
			normalizeWhitespace: false
		});
	});

	it('raises the alert only after the confirm dialog is closed', async () => {
		let dialogsAtInsert = 0;
		const observer = new MutationObserver(() => {
			if (!dialogsAtInsert && screen.queryByRole('alert')) {
				dialogsAtInsert = screen.getAllByRole('dialog').length;
			}
		});
		observer.observe(document.body, { childList: true, subtree: true });

		await confirmPayment(true);
		await screen.findByRole('alert');
		observer.disconnect();

		expect(dialogsAtInsert).toBe(1);
	});

	it('warns in a lasting toast when the dialog is closed during the request', async () => {
		let respond!: (value: never) => void;
		vi.mocked(seriespassadminConfirmSeriesPassPayment).mockImplementation(
			() => new Promise<never>((resolve) => (respond = resolve)) as never
		);
		const view = await confirmPayment(true);
		await waitFor(() => expect(seriespassadminConfirmSeriesPassPayment).toHaveBeenCalledOnce());

		await view.rerender({
			componentProps: {
				seriesId: 'series-1',
				pass,
				accessToken: 'tok',
				organizationName: 'Other',
				onClose: vi.fn()
			}
		});
		view.unmount();
		respond(confirmResponse(true));

		await waitFor(() => expect(toast.warning).toHaveBeenCalledOnce());
		expect(toast.warning).toHaveBeenCalledWith(expect.stringMatching(WARNING), {
			description: 'Alex Doe',
			duration: Number.POSITIVE_INFINITY,
			closeButton: true
		});
	});

	it('removes the warning when that pass is cancelled', async () => {
		let respond!: (value: never) => void;
		vi.mocked(seriespassadminCancelSeriesPass).mockImplementation(
			() => new Promise<never>((resolve) => (respond = resolve)) as never
		);
		await confirmPayment(true);
		await screen.findByRole('alert');
		await waitFor(() => expect(screen.getAllByRole('dialog')).toHaveLength(1));
		const user = userEvent.setup();
		await user.click(screen.getByRole('button', { name: 'Cancel pass' }));
		await waitFor(() => expect(screen.getAllByRole('dialog')).toHaveLength(2));
		await user.click(
			within(screen.getAllByRole('dialog')[1]).getByRole('button', { name: 'Cancel pass' })
		);
		await waitFor(() => expect(seriespassadminCancelSeriesPass).toHaveBeenCalledOnce());

		// Close the cancel dialog while the request is still running.
		await user.keyboard('{Escape}');
		respond({ data: { ...holder, status: 'cancelled' } } as never);

		await waitFor(() => expect(toast.success).toHaveBeenCalledOnce());
		await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
	});

	it('only reports success when the holder is not banned', async () => {
		await confirmPayment(false);

		await waitFor(() => expect(toast.success).toHaveBeenCalledOnce());
		// A warning toast would come 200 ms late: wait longer, or this cannot fail.
		await new Promise((resolve) => setTimeout(resolve, 350));
		expect(screen.queryByText(WARNING)).not.toBeInTheDocument();
		expect(toast.warning).not.toHaveBeenCalled();
	});
});

const FAILURES = [
	['no response', { data: undefined, error: {}, response: undefined }],
	['500', { data: undefined, error: { detail: 'boom' }, response: { ok: false, status: 500 } }],
	['403', { data: undefined, error: { detail: 'no' }, response: { ok: false, status: 403 } }]
] as const;

describe('SeriesPassHoldersDialog: failed load (#1592)', () => {
	beforeEach(() => vi.resetAllMocks());

	const success = { data: { results: [holder], count: 1 } } as never;
	const failedText = () => m['seriesPassAdmin.holdersLoadFailed']();
	const zeroCount = () => m['seriesPassAdmin.holdersDescription']({ count: 0 });

	function renderDialog(): void {
		render(QueryClientTestWrapper, {
			props: {
				client: new QueryClient({ defaultOptions: { queries: { retry: false } } }),
				component: SeriesPassHoldersDialog,
				componentProps: { seriesId: 'series-1', pass, accessToken: 'tok', onClose: vi.fn() }
			}
		});
	}

	it.each(FAILURES)('%s: shows the error, and retry loads the holders', async (_, failure) => {
		vi.mocked(seriespassadminListSeriesPassHolders).mockResolvedValue(failure as never);
		renderDialog();
		expect(screen.queryByText(zeroCount())).toBeNull();

		expect(await screen.findByRole('alert')).toHaveTextContent(failedText());
		expect(screen.queryByText(zeroCount())).toBeNull();
		expect(screen.queryByText(m['seriesPassAdmin.noHolders']())).toBeNull();

		vi.mocked(seriespassadminListSeriesPassHolders).mockResolvedValue(success);
		await userEvent.click(screen.getByRole('button', { name: m['seriesPass.retry']() }));

		expect(await screen.findByText('Alex Doe')).toBeInTheDocument();
		expect(
			screen.getByText(m['seriesPassAdmin.holdersDescription']({ count: 1 }))
		).toBeInTheDocument();
		expect(screen.queryByRole('alert')).toBeNull();
	});

	it('shows the error without stale rows when a new search fails', async () => {
		vi.mocked(seriespassadminListSeriesPassHolders).mockResolvedValue(success);
		renderDialog();
		await screen.findByText('Alex Doe');

		vi.mocked(seriespassadminListSeriesPassHolders).mockResolvedValue(FAILURES[1][1] as never);
		await userEvent.type(
			screen.getByRole('searchbox', {
				name: m['seriesPassAdmin.holdersSearchPlaceholder']()
			}),
			'zed'
		);

		expect(await screen.findByRole('alert')).toHaveTextContent(failedText());
		expect(screen.queryByText('Alex Doe')).toBeNull();
		expect(screen.queryByText(m['seriesPassAdmin.holdersDescription']({ count: 1 }))).toBeNull();
	});
});
