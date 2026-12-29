import { describe, it, expect, vi, beforeEach } from 'vitest';

const toastSuccess = vi.hoisted(() => vi.fn());
const toastError = vi.hoisted(() => vi.fn());
const warn = vi.hoisted(() => vi.fn());

vi.mock('$lib/api', () => ({
	eventadminticketsCheckInTicket: vi.fn(),
	eventadminticketsGetTicket: vi.fn()
}));
vi.mock('svelte-sonner', () => ({
	toast: { success: toastSuccess, error: toastError, warning: vi.fn() }
}));
vi.mock('$app/navigation', () => ({ invalidateAll: vi.fn() }));
vi.mock('./banned-holder-warning', async (importOriginal) => ({
	...(await importOriginal<typeof import('./banned-holder-warning')>()),
	warnBannedHolder: warn
}));
// Runs the REAL mutationFn and the callbacks, like TanStack.
vi.mock('@tanstack/svelte-query', () => ({
	createMutation: (
		build: () => {
			mutationFn: (v: unknown) => Promise<unknown>;
			onMutate: () => unknown;
			onSuccess: (d: unknown, v: unknown, context: unknown) => void;
			onError: (e: unknown, v: unknown) => void;
		}
	) => {
		const run = async (vars: unknown) => {
			const opts = build();
			const context = opts.onMutate();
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
			mutate: (vars: unknown, callOpts?: { onSuccess?: (d: unknown) => void }) => {
				void run(vars).then(callOpts?.onSuccess, () => undefined);
			}
		};
	}
}));

import { eventadminticketsCheckInTicket, eventadminticketsGetTicket } from '$lib/api';
import { createTicketScanCheckIn } from './ticket-scan-checkin.svelte';

const TICKET_ID = '22222222-2222-4222-8222-222222222222';
const SERIES = 'series:11111111-1111-4111-8111-111111111111';
const MEMBER = 'member:33333333-3333-4333-8333-333333333333';

const waiting = {
	state: 'waiting',
	full_name: 'Kim Person',
	informed: true,
	banned: false,
	name_check: false
};
const ticket = (extra: Record<string, unknown> = {}) => ({
	id: TICKET_ID,
	status: 'active',
	user: { first_name: 'Bea', last_name: 'Buyer' },
	tier: { payment_method: 'free', price_type: 'fixed' },
	day_member: waiting,
	...extra
});
const refusal = (code: string, extra: Record<string, unknown> = {}) => ({
	error: { detail: 'translated', code, ...extra },
	response: { status: 409 }
});
const checkIn = vi.mocked(eventadminticketsCheckInTicket);
const getTicket = vi.mocked(eventadminticketsGetTicket);
const answers = (...list: unknown[]) =>
	list.forEach((answer) => checkIn.mockResolvedValueOnce(answer as never));
const flush = () => new Promise((r) => setTimeout(r, 0));

type Flow = ReturnType<typeof createTicketScanCheckIn>;
const make = (): Flow =>
	createTicketScanCheckIn({
		getEventId: () => 'evt',
		getAccessToken: () => 'tok',
		getOrganizationName: () => 'Night Club'
	});

beforeEach(() => {
	vi.resetAllMocks();
	getTicket.mockResolvedValue({ data: ticket(), response: { status: 200 } } as never);
});

const row = (extra: Record<string, unknown> = {}) =>
	ticket({ day_member: { state: 'waiting', full_name: 'Kim Person' }, ...extra }) as never;
const banned = { ...waiting, banned: true };
const detail = (extra: Record<string, unknown> = {}) =>
	({ data: ticket({ day_member: banned, ...extra }), response: { status: 200 } }) as never;
/** Holds the next ticket lookup until the returned function answers it. */
function holdLookup(): (answer: unknown) => void {
	let respond: (v: unknown) => void = () => undefined;
	getTicket.mockReturnValueOnce(new Promise((r) => (respond = r)) as never);
	return respond;
}

describe('check-in from a list row', () => {
	it('opens a ticket without day_member at once, with no lookup', () => {
		const flow = make();
		void flow.openCheckInFromRow(row({ day_member: null }));
		expect(flow.showCheckInDialog).toBe(true);
		expect(getTicket).not.toHaveBeenCalled();
	});

	it('loads the detail of a ticket of another person, once for two clicks', async () => {
		const respond = holdLookup();
		const flow = make();
		const first = flow.openCheckInFromRow(row());
		void flow.openCheckInFromRow(row());
		expect(flow.rowLookupPending).toBe(true);
		expect(flow.showCheckInDialog).toBe(false);
		respond(detail());
		await first;

		expect(getTicket).toHaveBeenCalledExactlyOnceWith(
			expect.objectContaining({ path: { event_id: 'evt', ticket_id: TICKET_ID } })
		);
		expect(flow.ticketToCheckIn?.day_member?.banned).toBe(true);
		expect(flow.rowLookupPending).toBe(false);
	});

	it.each([
		['the scanner is open', (flow: Flow) => void (flow.showQRScanner = true)],
		[
			'the scanner was opened and closed',
			(flow: Flow) => {
				flow.showQRScanner = true;
				flow.showQRScanner = false;
			}
		],
		[
			'another ticket was opened and closed',
			(flow: Flow) => {
				flow.openCheckIn(ticket({ id: 'other' }) as never);
				flow.closeCheckIn();
			}
		]
	])('drops a late answer when %s', async (_name, act) => {
		const respond = holdLookup();
		const flow = make();
		const load = flow.openCheckInFromRow(row());
		act(flow);
		respond(detail());
		await load;
		expect(flow.showCheckInDialog).toBe(false);
		expect(flow.ticketToCheckIn).toBeNull();
	});

	it('does not open over another dialog of the page', async () => {
		const respond = holdLookup();
		const flow = make();
		void flow.openCheckInFromRow(row());
		const other = document.createElement('div');
		other.setAttribute('role', 'dialog');
		document.body.append(other);
		respond(detail());
		await flush();
		other.remove();
		expect(flow.showCheckInDialog).toBe(false);
	});

	it('opens although the closed mobile menu is in the page', async () => {
		const respond = holdLookup();
		const flow = make();
		const load = flow.openCheckInFromRow(row());
		// `MobileNav` keeps its closed menu in the DOM: a dialog that is inert.
		const menu = document.createElement('div');
		menu.setAttribute('role', 'dialog');
		menu.setAttribute('aria-hidden', 'true');
		menu.setAttribute('inert', '');
		document.body.append(menu);
		respond(detail());
		await load;
		menu.remove();
		expect(flow.showCheckInDialog).toBe(true);
	});

	it('does not replace the dialog of another ticket', async () => {
		const respond = holdLookup();
		const flow = make();
		const load = flow.openCheckInFromRow(row());
		flow.openCheckIn(ticket({ id: 'other' }) as never);
		respond(detail());
		await load;
		expect(flow.ticketToCheckIn?.id).toBe('other');
	});

	it.each([
		['an error answer', () => Promise.resolve({ error: {}, response: { status: 500 } })],
		['a network failure', () => Promise.reject(new TypeError('Failed to fetch'))]
	])('toasts and opens nothing on %s', async (_name, answer) => {
		getTicket.mockImplementationOnce(answer as never);
		const flow = make();
		await flow.openCheckInFromRow(row());
		expect(toastError).toHaveBeenCalledOnce();
		expect(flow.showCheckInDialog).toBe(false);
		expect(flow.rowLookupPending).toBe(false);
	});
});

describe('the ban flag of a 409 confirm_person', () => {
	const refused = (isBanned?: boolean) =>
		refusal('day_member_confirm_person', { full_name: 'Kim Person', banned: isBanned });

	it.each([TICKET_ID, MEMBER, SERIES])(
		'reaches the question for %s, with no lookup',
		async (code) => {
			answers(refused(true));
			const flow = make();
			if (code === TICKET_ID) {
				flow.openCheckIn(ticket({ day_member: null }) as never);
				flow.submitCheckIn();
				await flush();
			} else await flow.handleQRScan(code);
			expect(getTicket).not.toHaveBeenCalled();
			expect(flow.personQuestion?.attempt.preview?.person).toMatchObject({
				full_name: 'Kim Person',
				banned: true
			});
		}
	);

	it('wins over what the dialog showed before, and keeps the name flag', async () => {
		answers(refused(true));
		const flow = make();
		flow.openCheckIn(ticket({ day_member: { ...waiting, name_check: true } }) as never);
		flow.submitCheckIn();
		await flush();
		expect(flow.personQuestion?.attempt.preview?.person).toMatchObject({
			banned: true,
			name_check: true
		});
	});

	it('keeps the warning of the dialog when the answer has no flag', async () => {
		answers(refused());
		const flow = make();
		flow.openCheckIn(ticket({ day_member: banned }) as never);
		flow.submitCheckIn();
		await flush();
		expect(flow.personQuestion?.attempt.preview?.person?.banned).toBe(true);
	});
});
