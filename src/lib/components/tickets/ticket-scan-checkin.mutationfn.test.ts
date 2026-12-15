import { describe, it, expect, vi, beforeEach } from 'vitest';

// Unlike ticket-scan-checkin.test.ts, this stand-in runs the REAL mutationFn,
// so the HTTP status the API client reports must reach the scan error mapping.
vi.mock('$lib/api', () => ({
	eventadminticketsCheckInTicket: vi.fn(),
	eventadminticketsGetTicket: vi.fn()
}));
vi.mock('svelte-sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('$app/navigation', () => ({ invalidateAll: vi.fn() }));
vi.mock('@tanstack/svelte-query', () => ({
	createMutation: (
		build: () => {
			mutationFn: (v: unknown) => Promise<unknown>;
			onSuccess: (d: unknown) => void;
			onError: (e: unknown, v: unknown) => void;
		}
	) => ({
		isPending: false,
		mutateAsync: async (vars: unknown) => {
			const opts = build();
			try {
				const data = await opts.mutationFn(vars);
				opts.onSuccess(data);
				return data;
			} catch (e) {
				opts.onError(e, vars);
				throw e;
			}
		},
		mutate: vi.fn()
	})
}));

import { eventadminticketsCheckInTicket } from '$lib/api';
import { createTicketScanCheckIn } from './ticket-scan-checkin.svelte';
import { ScanError } from './scan-error';

const SERIES_SCAN = 'series:11111111-1111-4111-8111-111111111111';

describe('createTicketScanCheckIn real mutationFn status (#1319)', () => {
	beforeEach(() => {
		vi.mocked(eventadminticketsCheckInTicket).mockReset();
	});

	it('maps a 401 from the check-in call to the session-expired text', async () => {
		vi.mocked(eventadminticketsCheckInTicket).mockResolvedValue({
			data: undefined,
			error: { detail: 'x' },
			response: { status: 401 }
		} as never);
		const flow = createTicketScanCheckIn({
			getEventId: () => 'evt',
			getAccessToken: () => 'tok'
		});
		flow.showQRScanner = true;
		const err = await flow.handleQRScan(SERIES_SCAN).catch((e: unknown) => e);
		expect(err).toBeInstanceOf(ScanError);
		expect((err as Error).message).toBe('Your session has expired. Please log in again.');
	});

	it('shows the backend detail as is for a 400 already-checked-in group ticket', async () => {
		const detail = 'This group ticket was already checked in at 10:42 (3 people).';
		vi.mocked(eventadminticketsCheckInTicket).mockResolvedValue({
			data: undefined,
			error: { detail },
			response: { status: 400 }
		} as never);
		const flow = createTicketScanCheckIn({
			getEventId: () => 'evt',
			getAccessToken: () => 'tok'
		});
		flow.showQRScanner = true;
		const err = await flow.handleQRScan(SERIES_SCAN).catch((e: unknown) => e);
		expect(err).toBeInstanceOf(ScanError);
		expect((err as Error).message).toBe(detail);
	});

	it('does not special-case a 409: the backend detail is shown', async () => {
		vi.mocked(eventadminticketsCheckInTicket).mockResolvedValue({
			data: undefined,
			error: { detail: 'anything the server says' },
			response: { status: 409 }
		} as never);
		const flow = createTicketScanCheckIn({
			getEventId: () => 'evt',
			getAccessToken: () => 'tok'
		});
		flow.showQRScanner = true;
		const err = await flow.handleQRScan(SERIES_SCAN).catch((e: unknown) => e);
		expect((err as Error).message).toBe('anything the server says');
	});
});
