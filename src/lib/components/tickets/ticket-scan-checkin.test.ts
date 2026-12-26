import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const payloadMock = vi.hoisted(() => vi.fn());
const toastSuccess = vi.hoisted(() => vi.fn());
const toastError = vi.hoisted(() => vi.fn());
const toastWarning = vi.hoisted(() => vi.fn());
/** When set, the mutation stand-in fails with this error. */
const mutationError = vi.hoisted(() => ({ current: null as Error | null }));

vi.mock('$lib/api', () => ({
	eventadminticketsCheckInTicket: vi.fn(),
	eventadminticketsGetTicket: vi.fn()
}));
vi.mock('svelte-sonner', () => ({
	toast: { success: toastSuccess, error: toastError, warning: toastWarning }
}));
vi.mock('$app/navigation', () => ({ invalidateAll: vi.fn() }));
// A mutation stand-in: `mutate` resolves to the scripted check-in payload and
// fires the mutation-level then the call-level onSuccess, like TanStack does.
vi.mock('@tanstack/svelte-query', () => ({
	createMutation: (
		build: () => {
			onMutate?: () => unknown;
			onSuccess: (d: unknown, v: unknown, context: unknown) => void;
			onError: (e: unknown, v: unknown) => void;
		}
	) => ({
		isPending: false,
		mutateAsync: async (vars: unknown) => {
			if (mutationError.current) {
				build().onError(mutationError.current, vars);
				throw mutationError.current;
			}
			const context = build().onMutate?.();
			const data = payloadMock();
			build().onSuccess(data, vars, context);
			return data;
		},
		mutate: async (vars: unknown, callOpts?: { onSuccess?: (d: unknown) => void }) => {
			if (mutationError.current) {
				build().onError(mutationError.current, vars);
				return;
			}
			const context = build().onMutate?.();
			const data = payloadMock();
			build().onSuccess(data, vars, context);
			callOpts?.onSuccess?.(data);
		}
	})
}));

import { eventadminticketsGetTicket } from '$lib/api';
import { createTicketScanCheckIn } from './ticket-scan-checkin.svelte';
import { ScanError } from './scan-error';

const SERIES_SCAN = 'series:11111111-1111-4111-8111-111111111111';

function checkedIn(extra: Record<string, unknown>) {
	return { kind: 'checked_in', user: { first_name: 'Ada', last_name: 'L' }, ...extra };
}

function make() {
	return createTicketScanCheckIn({ getEventId: () => 'evt', getAccessToken: () => 'tok' });
}

describe('createTicketScanCheckIn feedback', () => {
	beforeEach(() => {
		payloadMock.mockReset();
		toastSuccess.mockReset();
		toastError.mockReset();
		mutationError.current = null;
	});

	it('opens no dialog for a membership without a note; the membership rides in the toast', async () => {
		payloadMock.mockReturnValue(
			checkedIn({ membership: { kind: 'temporary', tier_name: 'Door', valid_until: null } })
		);
		const flow = make();
		await flow.handleQRScan(SERIES_SCAN);

		expect(flow.scanNote).toBeNull();
		expect(toastSuccess).toHaveBeenCalledTimes(1);
		expect(toastSuccess.mock.calls[0][1]).toEqual({
			description: expect.stringContaining('Day member.')
		});
	});

	it('opens the dialog with the membership inside it when there is a note, and keeps the toast plain', async () => {
		payloadMock.mockReturnValue(
			checkedIn({
				private_note: 'Needs step-free',
				membership: { kind: 'standard', tier_name: 'Gold' }
			})
		);
		const flow = make();
		await flow.handleQRScan(SERIES_SCAN);

		expect(flow.scanNote?.body).toBe('Needs step-free');
		expect(flow.scanNote?.membership?.body).toBe('Member: Gold');
		expect(toastSuccess.mock.calls[0][1]).toEqual({});
	});

	it('adds "All 3 people are checked in." to the toast for a group response, with the membership line', async () => {
		payloadMock.mockReturnValue(
			checkedIn({
				group_size: 3,
				membership: { kind: 'temporary', tier_name: 'Door', valid_until: null }
			})
		);
		await make().handleQRScan(SERIES_SCAN);
		const description = toastSuccess.mock.calls[0][1].description as string;
		expect(description).toContain('All 3 people are checked in.');
		expect(description).toContain('Day member.');
	});

	it('puts the group line alone in the toast when there is no membership', async () => {
		payloadMock.mockReturnValue(checkedIn({ group_size: 3 }));
		await make().handleQRScan(SERIES_SCAN);
		expect(toastSuccess.mock.calls[0][1]).toEqual({ description: 'All 3 people are checked in.' });
	});

	it('does not mention a group for a single ticket response', async () => {
		payloadMock.mockReturnValue(checkedIn({ group_size: null }));
		await make().handleQRScan(SERIES_SCAN);
		expect(toastSuccess.mock.calls[0][1]).toEqual({});
	});

	it('shows neither dialog nor description for a plain check-in', async () => {
		payloadMock.mockReturnValue(checkedIn({}));
		const flow = make();
		await flow.handleQRScan(SERIES_SCAN);

		expect(flow.scanNote).toBeNull();
		expect(toastSuccess.mock.calls[0][1]).toEqual({});
	});

	it('toasts the membership for a confirm-dialog check-in with no note', async () => {
		payloadMock.mockReturnValue(checkedIn({ membership: { kind: 'standard', tier_name: 'Gold' } }));
		const flow = make();
		flow.openCheckIn({ id: 't1', status: 'active', user: { first_name: 'Ada' } } as never);
		flow.submitCheckIn();
		await Promise.resolve();

		expect(flow.scanNote).toBeNull();
		expect(toastSuccess).toHaveBeenCalledWith('Checked in', { description: 'Member: Gold' });
	});
});

// #1305: a failed ticket lookup must reject, so QrCameraScanner shows its
// "could not process" error and resumes the camera instead of "Scan successful".
describe('createTicketScanCheckIn ticket lookup failure', () => {
	const TICKET_SCAN = '22222222-2222-4222-8222-222222222222';

	beforeEach(() => {
		vi.mocked(eventadminticketsGetTicket).mockReset();
	});

	it('rejects and keeps the scanner open when the ticket is not found', async () => {
		vi.mocked(eventadminticketsGetTicket).mockResolvedValue({
			error: { detail: 'Not found.' },
			data: undefined
		} as never);
		const flow = make();
		flow.showQRScanner = true;

		await expect(flow.handleQRScan(TICKET_SCAN)).rejects.toThrow();
		expect(flow.showCheckInDialog).toBe(false);
		expect(flow.ticketToCheckIn).toBeNull();
		expect(flow.showQRScanner).toBe(true);
	});

	it('maps a 422 validation list to the not-found text, never its jargon', async () => {
		vi.mocked(eventadminticketsGetTicket).mockResolvedValue({
			error: { detail: [{ msg: 'Input should be a valid UUID', loc: ['path'], type: 'uuid' }] },
			data: undefined,
			response: { status: 422 }
		} as never);
		const flow = make();
		flow.showQRScanner = true;
		const err = await flow.handleQRScan(TICKET_SCAN).catch((e: unknown) => e);
		expect(err).toBeInstanceOf(ScanError);
		expect((err as Error).message).toBe('Ticket not found for this event');
	});

	it.each([
		[404, 'Ticket not found for this event'],
		[401, 'Your session has expired. Please log in again.'],
		[403, "You don't have permission to check in tickets for this event."]
	])('rejects with a user-facing reason for a %i lookup (#1319)', async (status, message) => {
		vi.mocked(eventadminticketsGetTicket).mockResolvedValue({
			error: { detail: 'raw backend text' },
			data: undefined,
			response: { status }
		} as never);
		const flow = make();
		flow.showQRScanner = true;

		const err = await flow.handleQRScan(TICKET_SCAN).catch((e: unknown) => e);
		expect(err).toBeInstanceOf(ScanError);
		expect((err as Error).message).toBe(message);
	});

	it('surfaces the backend detail for other lookup failures', async () => {
		vi.mocked(eventadminticketsGetTicket).mockResolvedValue({
			error: { detail: 'Event is archived.' },
			data: undefined,
			response: { status: 400 }
		} as never);
		const err = await make()
			.handleQRScan(TICKET_SCAN)
			.catch((e: unknown) => e);
		expect(err).toBeInstanceOf(ScanError);
		expect((err as Error).message).toBe('Event is archived.');
	});

	it('keeps the generic text for a lookup failure with no reason (#1319)', async () => {
		vi.mocked(eventadminticketsGetTicket).mockResolvedValue({
			error: {},
			data: undefined,
			response: { status: 500 }
		} as never);
		const err = await make()
			.handleQRScan(TICKET_SCAN)
			.catch((e: unknown) => e);
		expect(err).toBeInstanceOf(Error);
		expect(err).not.toBeInstanceOf(ScanError);
	});

	it('rejects and keeps the scanner open when the lookup request throws', async () => {
		vi.mocked(eventadminticketsGetTicket).mockRejectedValue(new Error('network down'));
		const flow = make();
		flow.showQRScanner = true;

		await expect(flow.handleQRScan(TICKET_SCAN)).rejects.toThrow('network down');
		expect(flow.showCheckInDialog).toBe(false);
		expect(flow.showQRScanner).toBe(true);
	});

	it('opens the confirm dialog and closes the scanner when the ticket is found', async () => {
		vi.mocked(eventadminticketsGetTicket).mockResolvedValue({
			data: { id: TICKET_SCAN, status: 'active', user: { first_name: 'Ada' } },
			error: undefined
		} as never);
		const flow = make();
		flow.showQRScanner = true;

		await flow.handleQRScan(TICKET_SCAN);
		expect(flow.showCheckInDialog).toBe(true);
		expect(flow.ticketToCheckIn?.id).toBe(TICKET_SCAN);
		expect(flow.showQRScanner).toBe(false);
	});
});

// #1317 / #1318: a failed pass or member scan keeps the scanner open.
describe('createTicketScanCheckIn failed pass scan', () => {
	beforeEach(() => {
		payloadMock.mockReset();
		toastSuccess.mockReset();
		toastError.mockReset();
		mutationError.current = null;
	});

	it('rethrows, keeps the scanner open and shows no second toast', async () => {
		mutationError.current = new Error('Not allowed');
		const flow = make();
		flow.showQRScanner = true;

		await expect(flow.handleQRScan(SERIES_SCAN)).rejects.toThrow();
		expect(flow.showQRScanner).toBe(true);
		expect(toastError).not.toHaveBeenCalled();
		expect(toastSuccess).not.toHaveBeenCalled();
	});

	it('closes the scanner only after a success', async () => {
		payloadMock.mockReturnValue(checkedIn({}));
		const flow = make();
		flow.showQRScanner = true;
		await flow.handleQRScan(SERIES_SCAN);
		expect(flow.showQRScanner).toBe(false);
		expect(toastSuccess).toHaveBeenCalledTimes(1);
	});

	it('still toasts a dialog-path failure after a failed scan', async () => {
		mutationError.current = new Error('Not allowed');
		const flow = make();
		flow.showQRScanner = true;
		await expect(flow.handleQRScan(SERIES_SCAN)).rejects.toThrow();

		flow.openCheckIn({ id: 't1', status: 'active', user: { first_name: 'Ada' } } as never);
		flow.submitCheckIn();
		await Promise.resolve();
		expect(toastError).toHaveBeenCalledWith('Not allowed');
		expect(flow.checkInDialogError).toBe('Not allowed');
	});
});

it('leaves a reopened scanner open when an old pass check-in succeeds late', async () => {
	mutationError.current = null;
	toastSuccess.mockReset();
	payloadMock.mockReturnValue(checkedIn({}));
	const flow = make();
	flow.showQRScanner = true;
	const pending = flow.handleQRScan(SERIES_SCAN);
	flow.showQRScanner = false;
	flow.showQRScanner = true;
	await pending;
	expect(flow.showQRScanner).toBe(true);
	expect(toastSuccess).toHaveBeenCalledTimes(1);
});

it('toasts a pass check-in failure when the scanner was closed meanwhile', async () => {
	toastError.mockReset();
	mutationError.current = new Error('Not allowed');
	const flow = make();
	flow.showQRScanner = true;
	const pending = flow.handleQRScan(SERIES_SCAN);
	flow.showQRScanner = false;
	await expect(pending).rejects.toThrow();
	expect(toastError).toHaveBeenCalledWith('Not allowed');
	mutationError.current = null;
});

// #1318: a lookup that ends after the scanner closed must not open the dialog.
describe('createTicketScanCheckIn stale lookup', () => {
	const TICKET_SCAN = '22222222-2222-4222-8222-222222222222';
	const found = (id: string) =>
		({ data: { id, status: 'active', user: { first_name: 'Ada' } }, error: undefined }) as never;

	it('does not open the dialog when the scanner closed during the lookup', async () => {
		let resolve: (v: never) => void = () => undefined;
		vi.mocked(eventadminticketsGetTicket).mockReturnValue(
			new Promise((r) => (resolve = r as never)) as never
		);
		const flow = make();
		flow.showQRScanner = true;
		const pending = flow.handleQRScan(TICKET_SCAN);
		flow.showQRScanner = false;
		resolve(found(TICKET_SCAN));
		await pending;
		expect(flow.showCheckInDialog).toBe(false);
		expect(flow.ticketToCheckIn).toBeNull();
	});

	it('ignores an old lookup after the scanner was closed and reopened', async () => {
		let resolveOld: (v: never) => void = () => undefined;
		vi.mocked(eventadminticketsGetTicket).mockReturnValue(
			new Promise((r) => (resolveOld = r as never)) as never
		);
		const flow = make();
		flow.showQRScanner = true;
		const old = flow.handleQRScan(TICKET_SCAN);
		flow.showQRScanner = false;
		flow.showQRScanner = true;
		resolveOld(found(TICKET_SCAN));
		await old;
		expect(flow.showCheckInDialog).toBe(false);
	});
	it('keeps the newest lookup when an older one resolves last', async () => {
		const TICKET_B = '33333333-3333-4333-8333-333333333333';
		let resolveA: (v: never) => void = () => undefined;
		let resolveB: (v: never) => void = () => undefined;
		vi.mocked(eventadminticketsGetTicket)
			.mockReturnValueOnce(new Promise((r) => (resolveA = r as never)) as never)
			.mockReturnValueOnce(new Promise((r) => (resolveB = r as never)) as never);
		const flow = make();
		flow.showQRScanner = true;
		const a = flow.handleQRScan(TICKET_SCAN);
		const b = flow.handleQRScan(TICKET_B);
		resolveB(found(TICKET_B));
		await b;
		resolveA(found(TICKET_SCAN));
		await a;
		expect(flow.ticketToCheckIn?.id).toBe(TICKET_B);
	});
});

// Pass and member scans: the scanner must tell staff why a scan failed.
describe.each([
	['series', SERIES_SCAN],
	['member', 'member:33333333-3333-4333-8333-333333333333']
])('createTicketScanCheckIn failed %s scan reason', (_kind, code) => {
	beforeEach(() => {
		toastError.mockReset();
		mutationError.current = null;
	});

	it('throws a ScanError with the session-expired text on 401', async () => {
		mutationError.current = Object.assign(new Error('Unauthorized'), { status: 401, silent: true });
		const flow = make();
		flow.showQRScanner = true;
		const err = await flow.handleQRScan(code).catch((e: unknown) => e);
		expect(err).toBeInstanceOf(ScanError);
		expect((err as Error).message).toBe('Your session has expired. Please log in again.');
	});

	it.each([422, 404])('maps a %i to the code-neutral invalid-code text', async (status) => {
		mutationError.current = Object.assign(new Error('Invalid pass code.'), {
			status,
			silent: true
		});
		const flow = make();
		flow.showQRScanner = true;
		const err = await flow.handleQRScan(code).catch((e: unknown) => e);
		expect(err).toBeInstanceOf(ScanError);
		expect((err as Error).message).toBe('This code is not valid for this event');
	});

	it('toasts the same mapped reason when the scanner closed during the request', async () => {
		mutationError.current = Object.assign(new Error('Unauthorized'), { status: 401, silent: true });
		const flow = make();
		flow.showQRScanner = true;
		const pending = flow.handleQRScan(code).catch((e: unknown) => e);
		flow.showQRScanner = false;
		await pending;
		expect(toastError).toHaveBeenCalledWith('Your session has expired. Please log in again.');
	});

	it('throws a ScanError with the backend detail on a refusal', async () => {
		mutationError.current = Object.assign(new Error('Ticket already checked in'), {
			status: 400,
			silent: true
		});
		const flow = make();
		flow.showQRScanner = true;
		const err = await flow.handleQRScan(code).catch((e: unknown) => e);
		expect(err).toBeInstanceOf(ScanError);
		expect((err as Error).message).toBe('Ticket already checked in');
	});
});

describe('createTicketScanCheckIn group ticket (#1770)', () => {
	const TICKET_SCAN = '22222222-2222-4222-8222-222222222222';
	const pwycTier = { payment_method: 'at_the_door', price_type: 'pwyc', pwyc_min: '5.00' };
	const groupTicket = {
		id: TICKET_SCAN,
		group_size: 3,
		group_members: [{ id: 'm1', guest_name: 'Bo' }],
		status: 'active',
		user: { first_name: 'Ada' },
		tier: pwycTier
	};

	beforeEach(() => {
		vi.mocked(eventadminticketsGetTicket).mockReset();
		toastError.mockReset();
		payloadMock.mockReset();
		mutationError.current = null;
	});

	it('scan opens the dialog with the group fields and makes one GET', async () => {
		vi.mocked(eventadminticketsGetTicket).mockResolvedValue({
			data: groupTicket,
			response: { status: 200 }
		} as never);
		const flow = make();
		await flow.handleQRScan(TICKET_SCAN);
		expect(eventadminticketsGetTicket).toHaveBeenCalledTimes(1);
		expect(flow.ticketToCheckIn?.group_size).toBe(3);
		expect(flow.ticketToCheckIn?.group_members).toEqual(groupTicket.group_members);
	});

	it('shows the backend detail when a check-in is refused (400 already checked in)', () => {
		const detail = 'This group ticket was already checked in at 10:42 (3 people).';
		mutationError.current = Object.assign(new Error(detail), { status: 400, silent: true });
		const flow = make();
		flow.openCheckIn(groupTicket as never);
		flow.submitCheckIn();
		expect(flow.checkInDialogError).toBe(detail);
	});

	describe('member-card ticket', () => {
		function member(ticket: unknown) {
			vi.mocked(eventadminticketsGetTicket).mockResolvedValue({
				data: ticket,
				response: { status: 200 }
			} as never);
			return make();
		}

		it('posts directly for a group ticket that needs no confirmation (no companion branch)', async () => {
			payloadMock.mockReturnValue(checkedIn({}));
			const flow = member(groupTicket);
			await flow.checkInMemberTicket(TICKET_SCAN);
			expect(flow.showCheckInDialog).toBe(false);
			expect(payloadMock).toHaveBeenCalled();
		});

		it('opens the dialog for a pending offline group ticket (normal payment path)', async () => {
			const flow = member({
				...groupTicket,
				status: 'pending',
				tier: { ...pwycTier, payment_method: 'offline' }
			});
			await flow.checkInMemberTicket(TICKET_SCAN);
			expect(flow.showCheckInDialog).toBe(true);
			expect(payloadMock).not.toHaveBeenCalled();
		});

		it('posts directly for a single ticket that needs no price', async () => {
			payloadMock.mockReturnValue(checkedIn({}));
			const flow = member({
				...groupTicket,
				group_size: null,
				group_members: [],
				tier: { payment_method: 'free', price_type: 'fixed' }
			});
			await flow.checkInMemberTicket(TICKET_SCAN);
			expect(flow.showCheckInDialog).toBe(false);
			expect(payloadMock).toHaveBeenCalled();
		});

		it('posts directly for a single active at_the_door PWYC ticket, like its group sibling', async () => {
			payloadMock.mockReturnValue(checkedIn({}));
			const flow = member({ ...groupTicket, group_size: null, group_members: [] });
			await flow.checkInMemberTicket(TICKET_SCAN);
			expect(flow.showCheckInDialog).toBe(false);
			expect(payloadMock).toHaveBeenCalled();
		});
	});
});

describe('createTicketScanCheckIn banned holder', () => {
	const TICKET_SCAN = '22222222-2222-4222-8222-222222222222';
	const MEMBER_SCAN = 'member:33333333-3333-4333-8333-333333333333';
	const WARNING =
		'Checked in. This person is banned from Night Club. You decide whether they can stay.';
	const lasting = { description: 'Ada L', duration: Number.POSITIVE_INFINITY, closeButton: true };
	const ticket = {
		id: TICKET_SCAN,
		status: 'active',
		user: { first_name: 'Ada' },
		tier: { payment_method: 'at_the_door', price_type: 'pwyc', pwyc_min: '5.00' }
	};

	function banned(extra: Record<string, unknown> = {}) {
		return checkedIn({ holder_banned: true, ...extra });
	}
	function makeNamed() {
		return createTicketScanCheckIn({
			getEventId: () => 'evt',
			getAccessToken: () => 'tok',
			getOrganizationName: () => 'Night Club'
		});
	}
	/** Well past the 200 ms delay of the warning, so "no warning" means none. */
	const settle = () => vi.advanceTimersByTimeAsync(1000);

	beforeEach(() => {
		vi.useFakeTimers();
		payloadMock.mockReset();
		toastSuccess.mockReset();
		toastError.mockReset();
		toastWarning.mockReset();
		mutationError.current = null;
		vi.mocked(eventadminticketsGetTicket).mockReset();
		vi.mocked(eventadminticketsGetTicket).mockResolvedValue({
			data: ticket,
			response: { status: 200 }
		} as never);
	});
	afterEach(() => {
		vi.clearAllTimers();
		vi.useRealTimers();
	});

	it.each([
		['pass', SERIES_SCAN],
		['member-card', MEMBER_SCAN]
	])('warns after a %s scan that checks in, and keeps the success toast', async (_k, code) => {
		payloadMock.mockReturnValue(banned());
		await makeNamed().handleQRScan(code);
		await settle();

		expect(toastWarning).toHaveBeenCalledExactlyOnceWith(WARNING, lasting);
		expect(toastSuccess).toHaveBeenCalledTimes(1);
	});

	it('does not warn when the holder is not banned', async () => {
		payloadMock.mockReturnValue(checkedIn({ holder_banned: false }));
		const flow = makeNamed();
		await flow.handleQRScan(SERIES_SCAN);
		await flow.handleQRScan(TICKET_SCAN);
		flow.submitCheckIn('12.00');
		await settle();

		expect(toastWarning).not.toHaveBeenCalled();
		expect(toastSuccess).toHaveBeenCalledTimes(1);
	});

	it('warns after a confirm-dialog check-in with a typed price', async () => {
		payloadMock.mockReturnValue(banned());
		const flow = makeNamed();
		await flow.handleQRScan(TICKET_SCAN);
		flow.submitCheckIn('12.00');
		await settle();

		expect(flow.showCheckInDialog).toBe(false);
		expect(toastWarning).toHaveBeenCalledExactlyOnceWith(WARNING, lasting);
	});

	it('warns after a ticket picked in the member report', async () => {
		payloadMock.mockReturnValue(banned());
		vi.mocked(eventadminticketsGetTicket).mockResolvedValue({
			data: { ...ticket, tier: { payment_method: 'free', price_type: 'fixed' } },
			response: { status: 200 }
		} as never);
		await makeNamed().checkInMemberTicket(TICKET_SCAN);
		await settle();

		expect(toastWarning).toHaveBeenCalledExactlyOnceWith(WARNING, lasting);
	});

	it('holds the warning in the note dialog and repeats it once after the close', async () => {
		payloadMock.mockReturnValue(banned({ private_note: 'Watch out' }));
		const flow = makeNamed();
		await flow.handleQRScan(SERIES_SCAN);
		await settle();

		expect(flow.scanNote?.bannedWarning).toBe(WARNING);
		expect(toastWarning).not.toHaveBeenCalled();

		flow.dismissScanNote();
		flow.dismissScanNote();
		await settle();
		expect(toastWarning).toHaveBeenCalledExactlyOnceWith(WARNING, lasting);
	});

	it('warns at once when the confirm dialog already showed the note', async () => {
		vi.mocked(eventadminticketsGetTicket).mockResolvedValue({
			data: { ...ticket, private_note: 'Watch out' },
			response: { status: 200 }
		} as never);
		payloadMock.mockReturnValue(banned({ private_note: 'Watch out' }));
		const flow = makeNamed();
		await flow.handleQRScan(TICKET_SCAN);
		flow.submitCheckIn('12.00');
		await settle();

		expect(flow.scanNote).toBeNull();
		expect(toastWarning).toHaveBeenCalledExactlyOnceWith(WARNING, lasting);
	});

	it('keeps the warning of a note that a second check-in replaces', async () => {
		payloadMock.mockReturnValueOnce(banned({ private_note: 'Watch out' }));
		const flow = makeNamed();
		await flow.handleQRScan(SERIES_SCAN);
		payloadMock.mockReturnValueOnce(checkedIn({}));
		await flow.handleQRScan(SERIES_SCAN);
		await settle();

		expect(flow.scanNote).toBeNull();
		expect(toastWarning).toHaveBeenCalledExactlyOnceWith(WARNING, lasting);
	});

	it('holds a replaced warning until the note that replaced it closes', async () => {
		payloadMock.mockReturnValueOnce(banned({ private_note: 'First' }));
		const flow = makeNamed();
		await flow.handleQRScan(SERIES_SCAN);
		payloadMock.mockReturnValueOnce(checkedIn({ private_note: 'Second' }));
		await flow.handleQRScan(SERIES_SCAN);
		await settle();
		expect(flow.scanNote?.body).toBe('Second');
		expect(toastWarning).not.toHaveBeenCalled();

		flow.dismissScanNote();
		await settle();
		expect(toastWarning).toHaveBeenCalledExactlyOnceWith(WARNING, lasting);
	});

	it.each(['before', 'after'])(
		'warns when staff leave the page %s the answer with a note',
		async (moment) => {
			payloadMock.mockReturnValue(banned({ private_note: 'Watch out' }));
			const flow = makeNamed();
			if (moment === 'before') flow.release();
			await flow.handleQRScan(SERIES_SCAN);
			if (moment === 'after') flow.release();
			await settle();

			expect(flow.scanNote).toBeNull();
			expect(toastWarning).toHaveBeenCalledExactlyOnceWith(WARNING, lasting);
		}
	);

	it('names the organization in which the check-in started', async () => {
		let current = 'Night Club';
		payloadMock.mockImplementation(() => {
			current = 'Other Org'; // staff open another organization before the answer
			return banned();
		});
		const flow = createTicketScanCheckIn({
			getEventId: () => 'evt',
			getAccessToken: () => 'tok',
			getOrganizationName: () => current
		});
		await flow.handleQRScan(SERIES_SCAN);
		await settle();

		expect(toastWarning).toHaveBeenCalledExactlyOnceWith(WARNING, lasting);
	});

	it('does not warn for a member report, where nothing was checked in', async () => {
		payloadMock.mockReturnValue({ kind: 'member', holder_banned: true, tickets: [] });
		const flow = makeNamed();
		await flow.handleQRScan(MEMBER_SCAN);
		await settle();

		expect(flow.memberReport).not.toBeNull();
		expect(toastWarning).not.toHaveBeenCalled();
	});

	it('says "your organization" without an organization name', async () => {
		payloadMock.mockReturnValue(banned());
		await make().handleQRScan(SERIES_SCAN);
		await settle();

		expect(toastWarning).toHaveBeenCalledExactlyOnceWith(
			expect.stringContaining('banned from your organization.'),
			lasting
		);
	});
});
