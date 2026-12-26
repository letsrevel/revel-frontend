import { describe, it, expect, vi, beforeEach } from 'vitest';

const toastSuccess = vi.hoisted(() => vi.fn());
const toastError = vi.hoisted(() => vi.fn());
const toastWarning = vi.hoisted(() => vi.fn());

vi.mock('$lib/api', () => ({
	eventadminticketsCheckInTicket: vi.fn(),
	eventadminticketsGetTicket: vi.fn()
}));
vi.mock('svelte-sonner', () => ({
	toast: { success: toastSuccess, error: toastError, warning: toastWarning }
}));
vi.mock('$app/navigation', () => ({ invalidateAll: vi.fn() }));
// Runs the REAL mutationFn and the mutation-level callbacks, like TanStack.
vi.mock('@tanstack/svelte-query', () => ({
	createMutation: (
		build: () => {
			mutationFn: (v: unknown) => Promise<unknown>;
			onMutate?: () => unknown;
			onSuccess: (d: unknown, v: unknown, context: unknown) => void;
			onError: (e: unknown, v: unknown) => void;
		}
	) => {
		const run = async (vars: unknown) => {
			const opts = build();
			const context = opts.onMutate?.();
			try {
				const data = await opts.mutationFn(vars);
				opts.onSuccess(data, vars, context);
				return data;
			} catch (e) {
				opts.onError(e, vars);
				throw e;
			}
		};
		return {
			isPending: false,
			mutateAsync: run,
			mutate: (vars: unknown) => {
				void run(vars).catch(() => undefined);
			}
		};
	}
}));

import { eventadminticketsCheckInTicket, eventadminticketsGetTicket } from '$lib/api';
import { createTicketScanCheckIn } from './ticket-scan-checkin.svelte';
import { CheckInWindowError, checkInWindowText } from './check-in-window';

const SERIES_SCAN = 'series:11111111-1111-4111-8111-111111111111';
const windowBody = {
	detail: 'translated text',
	code: 'check_in_not_open',
	opens_at: '2026-12-20T18:00:00Z',
	closes_at: '2026-12-21T02:00:00Z',
	tier_name: 'GA'
};
const windowFailure = {
	data: undefined,
	error: windowBody,
	response: { status: 400 }
};
const checkedInOk = {
	data: { kind: 'checked_in', user: { first_name: 'Ada', last_name: 'L' } },
	error: undefined,
	response: { status: 200 }
};
const TICKET = {
	id: 'tkt-1',
	status: 'active',
	user: { first_name: 'Ada', last_name: 'L', email: 'a@example.com' },
	tier: { name: 'GA', payment_method: 'free', price_type: 'fixed' }
};

function make() {
	return createTicketScanCheckIn({ getEventId: () => 'evt', getAccessToken: () => 'tok' });
}
const flush = () => new Promise((r) => setTimeout(r, 0));

describe('check-in window refusal (#1526)', () => {
	beforeEach(() => {
		vi.mocked(eventadminticketsCheckInTicket).mockReset();
		toastSuccess.mockReset();
		toastError.mockReset();
	});

	describe('confirm dialog path', () => {
		it('sets the warning and shows neither a toast nor an inline error', async () => {
			vi.mocked(eventadminticketsCheckInTicket).mockResolvedValue(windowFailure as never);
			const flow = make();
			flow.openCheckIn(TICKET as never);
			flow.submitCheckIn();
			await flush();

			expect(flow.checkInWindowWarning).toBeInstanceOf(CheckInWindowError);
			expect(flow.checkInWindowWarning?.code).toBe('check_in_not_open');
			expect(flow.checkInDialogError).toBeNull();
			expect(toastError).not.toHaveBeenCalled();
			expect(flow.showCheckInDialog).toBe(true);
		});

		it('stamps the event timezone so the window reads in event-local time', async () => {
			vi.mocked(eventadminticketsCheckInTicket).mockResolvedValue(windowFailure as never);
			const flow = createTicketScanCheckIn({
				getEventId: () => 'evt',
				getAccessToken: () => 'tok',
				getTimeZone: () => 'Pacific/Auckland'
			});
			flow.openCheckIn(TICKET as never);
			flow.submitCheckIn();
			await flush();

			const warning = flow.checkInWindowWarning;
			expect(warning?.timeZone).toBe('Pacific/Auckland');
			// 18:00Z is 07:00 AM on Dec 21 in Auckland (NZDT, UTC+13); no other zone the
			// suite might run in gives that wall time, and Auckland's abbreviation is shown.
			const text = checkInWindowText(warning as NonNullable<typeof warning>);
			expect(text).toMatch(/Dec 21, 2026,? 7:00\s?AM/);
			expect(text).toMatch(/GMT\+13|NZDT/);
		});

		it('sends only the keys that are set, and force:true on the retry', async () => {
			vi.mocked(eventadminticketsCheckInTicket)
				.mockResolvedValueOnce(windowFailure as never)
				.mockResolvedValueOnce(checkedInOk as never);
			const flow = make();
			flow.openCheckIn(TICKET as never);
			flow.submitCheckIn();
			await flush();
			expect(vi.mocked(eventadminticketsCheckInTicket).mock.calls[0][0]).toMatchObject({
				body: undefined
			});

			flow.submitCheckIn(undefined, { force: true });
			await flush();
			expect(vi.mocked(eventadminticketsCheckInTicket).mock.calls[1][0]).toMatchObject({
				body: { force: true }
			});
			// Success clears the warning and closes the dialog.
			expect(flow.checkInWindowWarning).toBeNull();
			expect(flow.showCheckInDialog).toBe(false);
		});

		it('keeps the price on a forced retry', async () => {
			vi.mocked(eventadminticketsCheckInTicket).mockResolvedValue(checkedInOk as never);
			const flow = make();
			flow.openCheckIn(TICKET as never);
			flow.submitCheckIn('12.50', { force: true });
			await flush();
			expect(vi.mocked(eventadminticketsCheckInTicket).mock.calls[0][0]).toMatchObject({
				body: { price_paid: '12.50', force: true }
			});
		});

		it('clears the warning on close and on reopen', async () => {
			vi.mocked(eventadminticketsCheckInTicket).mockResolvedValue(windowFailure as never);
			const flow = make();
			flow.openCheckIn(TICKET as never);
			flow.submitCheckIn();
			await flush();
			flow.closeCheckIn();
			expect(flow.checkInWindowWarning).toBeNull();

			flow.openCheckIn(TICKET as never);
			flow.submitCheckIn();
			await flush();
			flow.openCheckIn(TICKET as never);
			expect(flow.checkInWindowWarning).toBeNull();
		});

		it('does not bind a refusal to a different ticket open in the dialog', async () => {
			let resolveA: (v: unknown) => void = () => undefined;
			vi.mocked(eventadminticketsCheckInTicket).mockImplementationOnce(
				() => new Promise((r) => (resolveA = r)) as never
			);
			const flow = make();
			flow.openCheckIn(TICKET as never);
			flow.submitCheckIn();
			flow.openCheckIn({ ...TICKET, id: 'tkt-2' } as never);

			resolveA(windowFailure);
			await flush();

			expect(flow.checkInWindowWarning).toBeNull();
			expect(flow.windowOverride).toBeNull();
			expect(toastError).toHaveBeenCalledTimes(1);
		});

		it('clears an older inline error when a later attempt is refused by the window', async () => {
			vi.mocked(eventadminticketsCheckInTicket)
				.mockResolvedValueOnce({
					data: undefined,
					error: { detail: 'Already in' },
					response: { status: 400 }
				} as never)
				.mockResolvedValueOnce(windowFailure as never);
			const flow = make();
			flow.openCheckIn(TICKET as never);
			flow.submitCheckIn();
			await flush();
			expect(flow.checkInDialogError).toBe('Already in');

			flow.submitCheckIn();
			await flush();
			expect(flow.checkInWindowWarning).toBeInstanceOf(CheckInWindowError);
			expect(flow.checkInDialogError).toBeNull();
		});

		it('still toasts any other error', async () => {
			vi.mocked(eventadminticketsCheckInTicket).mockResolvedValue({
				data: undefined,
				error: { detail: 'Already in' },
				response: { status: 400 }
			} as never);
			const flow = make();
			flow.openCheckIn(TICKET as never);
			flow.submitCheckIn();
			await flush();
			expect(flow.checkInWindowWarning).toBeNull();
			expect(flow.checkInDialogError).toBe('Already in');
			expect(toastError).toHaveBeenCalledWith('Already in');
		});
	});

	describe('pass and member scan path', () => {
		it('opens the override, closes the scanner and does not reject', async () => {
			vi.mocked(eventadminticketsCheckInTicket).mockResolvedValue(windowFailure as never);
			const flow = make();
			flow.showQRScanner = true;
			await expect(flow.handleQRScan(SERIES_SCAN)).resolves.toBeUndefined();

			expect(flow.showQRScanner).toBe(false);
			expect(flow.windowOverride?.code).toBe(SERIES_SCAN);
			expect(flow.windowOverride?.error.code).toBe('check_in_not_open');
			expect(toastError).not.toHaveBeenCalled();
		});

		it('confirm posts force:true, routes the outcome and clears the override', async () => {
			vi.mocked(eventadminticketsCheckInTicket)
				.mockResolvedValueOnce(windowFailure as never)
				.mockResolvedValueOnce(checkedInOk as never);
			const flow = make();
			await flow.handleQRScan(SERIES_SCAN);
			await flow.confirmWindowOverride();

			expect(vi.mocked(eventadminticketsCheckInTicket).mock.calls[1][0]).toMatchObject({
				path: { code: SERIES_SCAN },
				body: { force: true }
			});
			expect(toastSuccess).toHaveBeenCalledTimes(1);
			expect(flow.windowOverride).toBeNull();
		});

		it('cancel drops the override without a request', async () => {
			vi.mocked(eventadminticketsCheckInTicket).mockResolvedValue(windowFailure as never);
			const flow = make();
			await flow.handleQRScan(SERIES_SCAN);
			flow.cancelWindowOverride();
			expect(flow.windowOverride).toBeNull();
			expect(eventadminticketsCheckInTicket).toHaveBeenCalledTimes(1);
		});

		it('a stale refused scan does not replace the newer session override', async () => {
			let resolveA: (v: unknown) => void = () => undefined;
			vi.mocked(eventadminticketsCheckInTicket)
				.mockImplementationOnce(() => new Promise((r) => (resolveA = r)) as never)
				.mockResolvedValueOnce(windowFailure as never)
				.mockResolvedValueOnce(checkedInOk as never);
			const PASS_A = 'series:aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
			const PASS_B = 'series:bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
			const flow = make();
			flow.showQRScanner = true;
			const scanA = flow.handleQRScan(PASS_A);
			const settledA = scanA.catch((e: unknown) => e);

			flow.showQRScanner = false;
			flow.showQRScanner = true;
			await flow.handleQRScan(PASS_B);
			expect(flow.windowOverride?.code).toBe(PASS_B);

			resolveA(windowFailure);
			await settledA;
			expect(flow.windowOverride?.code).toBe(PASS_B);
			expect(toastError).toHaveBeenCalledTimes(1);

			await flow.confirmWindowOverride();
			expect(vi.mocked(eventadminticketsCheckInTicket).mock.calls[2][0]).toMatchObject({
				path: { code: PASS_B },
				body: { force: true }
			});
		});

		it('still offers the override when staff closed the scanner mid-request', async () => {
			let resolveA: (v: unknown) => void = () => undefined;
			vi.mocked(eventadminticketsCheckInTicket).mockImplementationOnce(
				() => new Promise((r) => (resolveA = r)) as never
			);
			const flow = make();
			flow.showQRScanner = true;
			const scanA = flow.handleQRScan(SERIES_SCAN);
			flow.showQRScanner = false;

			resolveA(windowFailure);
			await scanA;
			expect(flow.windowOverride?.code).toBe(SERIES_SCAN);
			expect(flow.showQRScanner).toBe(false);
			expect(toastError).not.toHaveBeenCalled();
		});

		it('a late pass refusal does not open an override over a newer ticket dialog', async () => {
			let resolveA: (v: unknown) => void = () => undefined;
			vi.mocked(eventadminticketsCheckInTicket).mockImplementationOnce(
				() => new Promise((r) => (resolveA = r)) as never
			);
			const flow = make();
			flow.showQRScanner = true;
			const scanA = flow.handleQRScan(SERIES_SCAN);
			const settledA = scanA.catch((e: unknown) => e);
			flow.showQRScanner = false;
			// Staff moved on: ticket B's confirm dialog is open.
			flow.openCheckIn(TICKET as never);

			resolveA(windowFailure);
			await settledA;
			expect(flow.windowOverride).toBeNull();
			expect(flow.ticketToCheckIn?.id).toBe(TICKET.id);
			expect(flow.checkInWindowWarning).toBeNull();
			expect(toastError).toHaveBeenCalledTimes(1);
		});

		it('a second member-report refusal does not replace an open override', async () => {
			const memberTicket = (id: string) => ({
				data: { ...TICKET, id, tier: { ...TICKET.tier, payment_method: 'free' } },
				error: undefined,
				response: { status: 200 }
			});
			vi.mocked(eventadminticketsGetTicket)
				.mockResolvedValueOnce(memberTicket('tkt-a') as never)
				.mockResolvedValueOnce(memberTicket('tkt-b') as never);
			vi.mocked(eventadminticketsCheckInTicket)
				.mockResolvedValueOnce(windowFailure as never)
				.mockResolvedValueOnce(windowFailure as never);
			const flow = make();

			await flow.checkInMemberTicket('tkt-a');
			await flush();
			expect(flow.windowOverride?.code).toBe('tkt-a');

			await flow.checkInMemberTicket('tkt-b');
			await flush();
			expect(flow.windowOverride?.code).toBe('tkt-a');
			expect(toastError).toHaveBeenCalledTimes(1);
		});

		it('a current scan refusal does not replace an open override', async () => {
			vi.mocked(eventadminticketsGetTicket).mockResolvedValueOnce({
				data: TICKET,
				error: undefined,
				response: { status: 200 }
			} as never);
			vi.mocked(eventadminticketsCheckInTicket).mockResolvedValue(windowFailure as never);
			const flow = make();
			await flow.checkInMemberTicket('tkt-b');
			await flush();
			expect(flow.windowOverride?.code).toBe('tkt-b');

			flow.showQRScanner = true;
			await expect(flow.handleQRScan(SERIES_SCAN)).rejects.toThrow();
			expect(flow.windowOverride?.code).toBe('tkt-b');
			expect(flow.showQRScanner).toBe(true);
			expect(toastError).toHaveBeenCalledTimes(1);
		});

		it('a current scan refusal does not replace an open ticket dialog', async () => {
			vi.mocked(eventadminticketsCheckInTicket).mockResolvedValue(windowFailure as never);
			const flow = make();
			flow.openCheckIn(TICKET as never);
			flow.showQRScanner = true;
			await expect(flow.handleQRScan(SERIES_SCAN)).rejects.toThrow();
			expect(flow.windowOverride).toBeNull();
			expect(flow.checkInWindowWarning).toBeNull();
			expect(flow.ticketToCheckIn?.id).toBe(TICKET.id);
			expect(toastError).toHaveBeenCalledTimes(1);
		});

		it('toasts the reason when the forced retry fails', async () => {
			vi.mocked(eventadminticketsCheckInTicket)
				.mockResolvedValueOnce(windowFailure as never)
				.mockResolvedValueOnce({
					data: undefined,
					error: { detail: 'Boom' },
					response: { status: 500 }
				} as never);
			const flow = make();
			await flow.handleQRScan(SERIES_SCAN);
			await flow.confirmWindowOverride();
			expect(toastError).toHaveBeenCalledWith('Boom');
			expect(flow.windowOverride).toBeNull();
		});
	});
});

describe('check-in window override of a banned holder', () => {
	const bannedOk = {
		...checkedInOk,
		data: { ...checkedInOk.data, holder_banned: true }
	};
	/** Longer than the 200 ms delay of the warning. */
	const settle = () => new Promise((r) => setTimeout(r, 300));

	beforeEach(() => {
		vi.mocked(eventadminticketsCheckInTicket).mockReset();
		toastWarning.mockReset();
		vi.mocked(eventadminticketsCheckInTicket)
			.mockResolvedValueOnce(windowFailure as never)
			.mockResolvedValueOnce(bannedOk as never);
	});

	it('warns after "check in anyway" for a pass scan', async () => {
		const flow = createTicketScanCheckIn({
			getEventId: () => 'evt',
			getAccessToken: () => 'tok',
			getOrganizationName: () => 'Night Club'
		});
		flow.showQRScanner = true;
		await flow.handleQRScan(SERIES_SCAN);
		await flow.confirmWindowOverride();
		await settle();

		expect(toastWarning).toHaveBeenCalledExactlyOnceWith(
			expect.stringContaining('banned from Night Club.'),
			expect.objectContaining({ description: 'Ada L' })
		);
	});

	it('warns after "check in anyway" in the confirm dialog', async () => {
		const flow = make();
		flow.openCheckIn(TICKET as never);
		flow.submitCheckIn();
		await flush();
		flow.submitCheckIn(undefined, { force: true });
		await settle();

		expect(toastWarning).toHaveBeenCalledOnce();
	});
});
