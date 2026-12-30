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
const GUEST = 'guest:44444444-4444-4444-8444-444444444444';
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
const confirmPerson = refusal('day_member_confirm_person', {
	full_name: 'Kim Person',
	organization_name: 'Night Club',
	texts: ['Rules']
});
const windowRefusal = {
	error: {
		detail: 'translated',
		code: 'check_in_not_open',
		opens_at: '2026-12-20T18:00:00Z',
		closes_at: '2026-12-21T02:00:00Z'
	},
	response: { status: 400 }
};
const ok = (extra: Record<string, unknown> = {}) => ({
	data: {
		kind: 'checked_in',
		user: { first_name: 'Bea', last_name: 'Buyer' },
		holder_banned: false,
		day_member: { ...waiting, state: 'confirmed' },
		...extra
	},
	response: { status: 200 }
});

const checkIn = vi.mocked(eventadminticketsCheckInTicket);
const getTicket = vi.mocked(eventadminticketsGetTicket);
const answers = (...list: unknown[]) =>
	list.forEach((answer) => checkIn.mockResolvedValueOnce(answer as never));
const sent = () =>
	checkIn.mock.calls.map(([call]) => ({ code: call.path.code, body: call.body as unknown }));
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

describe("the person's own code", () => {
	it.each([
		['as scanned', GUEST],
		['typed with a space and a capital', ` ${GUEST.replace('guest', 'Guest')} `]
	])('looks up and checks in with the guest: code, %s', async (_name, code) => {
		answers(ok());
		const flow = make();
		await flow.handleQRScan(code);
		expect(getTicket.mock.calls[0][0].path.ticket_id).toBe(GUEST);
		expect(checkIn).not.toHaveBeenCalled();
		expect(flow.showCheckInDialog).toBe(true);

		flow.submitCheckIn();
		await flush();
		expect(sent()).toEqual([{ code: GUEST, body: undefined }]);
		expect(toastSuccess).toHaveBeenCalledExactlyOnceWith('Checked in: Kim Person', {});
	});

	it('keeps the code when the window refuses, and warns in the same dialog', async () => {
		answers(windowRefusal, ok());
		const flow = make();
		await flow.handleQRScan(GUEST);
		flow.submitCheckIn();
		await flush();
		expect(flow.checkInWindowWarning).not.toBeNull();
		flow.submitCheckIn(undefined, { force: true });
		await flush();
		expect(sent()[1]).toEqual({ code: GUEST, body: { force: true } });
	});

	it('sends the ticket id for a row that staff open after the scan', async () => {
		answers(ok());
		const flow = make();
		await flow.handleQRScan(GUEST);
		flow.closeCheckIn();
		flow.openCheckIn(ticket() as never);
		flow.submitCheckIn();
		await flush();
		expect(sent()[0].code).toBe(TICKET_ID);
	});

	it('keeps the code out of the error that the scanner logs', async () => {
		getTicket.mockResolvedValue({
			error: { detail: [{ msg: 'bad', input: GUEST }] },
			response: { status: 422 }
		} as never);
		const err = (await make()
			.handleQRScan(GUEST)
			.catch((e: unknown) => e)) as Error;
		expect(err.message).toBe('Ticket not found for this event');
		expect(err.cause).toBeUndefined();
	});
});

const ways: [string, string, (flow: Flow) => Promise<unknown>][] = [
	[
		"scan of the buyer's copy",
		TICKET_ID,
		async (flow) => {
			await flow.handleQRScan(TICKET_ID);
			flow.submitCheckIn();
		}
	],
	[
		'list row or search result',
		TICKET_ID,
		async (flow) => {
			flow.openCheckIn(ticket() as never);
			flow.submitCheckIn();
		}
	],
	['member card', MEMBER, (flow) => flow.handleQRScan(MEMBER)],
	['series pass', SERIES, (flow) => flow.handleQRScan(SERIES)],
	['ticket of the member report', TICKET_ID, (flow) => flow.checkInMemberTicket(TICKET_ID)]
];

describe.each(ways)('409 from: %s', (_name, code, start) => {
	it('asks for the name, then repeats the same code with confirm_person', async () => {
		answers(confirmPerson, ok());
		const flow = make();
		flow.showQRScanner = true;
		await start(flow);
		await flush();

		expect(flow.personQuestion?.error).toMatchObject({
			code: 'day_member_confirm_person',
			fullName: 'Kim Person',
			texts: ['Rules']
		});
		expect(flow.showCheckInDialog).toBe(false);
		expect(toastError).not.toHaveBeenCalled();

		await flow.confirmPerson();
		expect(sent()).toEqual([
			{ code, body: undefined },
			{ code, body: { confirm_person: true } }
		]);
		expect(flow.personQuestion).toBeNull();
		expect(toastSuccess).toHaveBeenCalledExactlyOnceWith(
			expect.stringMatching(/checked in: Kim Person$/i),
			{}
		);
	});

	it('sends nothing on cancel, and no old choice with the next check-in', async () => {
		answers(confirmPerson, windowRefusal, confirmPerson);
		const flow = make();
		await start(flow);
		await flush();
		await flow.confirmPerson();
		flow.cancelWindowOverride();
		expect(checkIn).toHaveBeenCalledTimes(2);

		await start(flow);
		await flush();
		expect(sent()[2]).toEqual({ code, body: undefined });
		flow.cancelPersonQuestion();
		await flush();
		expect(flow.personQuestion).toBeNull();
		expect(checkIn).toHaveBeenCalledTimes(3);
	});
});

describe('choices add up', () => {
	it('confirm, then the window: the last request has both', async () => {
		answers(confirmPerson, windowRefusal, ok());
		const flow = make();
		await flow.handleQRScan(SERIES);
		await flow.confirmPerson();
		expect(flow.personQuestion).toBeNull();
		expect(flow.windowOverride?.code).toBe(SERIES);
		await flow.confirmWindowOverride();
		expect(sent()[2]).toEqual({ code: SERIES, body: { confirm_person: true, force: true } });
	});

	it('price, window, confirm: the last request has all three', async () => {
		answers(windowRefusal, confirmPerson, ok());
		const flow = make();
		flow.openCheckIn(ticket() as never);
		flow.submitCheckIn('12.00');
		await flush();
		flow.submitCheckIn('12.00', { force: true });
		await flush();
		await flow.confirmPerson();
		expect(sent()[2].body).toEqual({ price_paid: '12.00', force: true, confirm_person: true });
	});

	it.each(['day_member_missing', 'day_member_not_informed'])(
		'%s: only without_membership',
		async (reason) => {
			answers(refusal(reason), ok());
			const flow = make();
			await flow.handleQRScan(MEMBER);
			expect(flow.personQuestion?.error.code).toBe(reason);
			await flow.checkInWithoutMembership();
			expect(sent()[1]).toEqual({ code: MEMBER, body: { without_membership: true } });
		}
	);

	it('goes from "confirm" to "not informed" for the same ticket', async () => {
		answers(confirmPerson, refusal('day_member_not_informed'), ok());
		const flow = make();
		await flow.handleQRScan(SERIES);
		await flow.confirmPerson();
		expect(flow.personQuestion?.error.code).toBe('day_member_not_informed');
		await flow.checkInWithoutMembership();
		expect(sent()[2].body).toEqual({ confirm_person: true, without_membership: true });
	});
});

describe('late and failed answers', () => {
	it('a failed retry keeps the question open with the reason', async () => {
		answers(confirmPerson, { error: { detail: 'Boom' }, response: { status: 500 } }, ok());
		const flow = make();
		await flow.handleQRScan(SERIES);
		await flow.confirmPerson();
		expect(flow.personQuestionError).toBe('Boom');
		expect(flow.personQuestion).not.toBeNull();
		await flow.confirmPerson();
		expect(flow.personQuestion).toBeNull();
		expect(flow.personQuestionError).toBeNull();
	});

	it('sends one request for two clicks, and cannot be cancelled meanwhile', async () => {
		answers(confirmPerson);
		let respond: (v: unknown) => void = () => undefined;
		const flow = make();
		await flow.handleQRScan(SERIES);
		checkIn.mockReturnValueOnce(new Promise((r) => (respond = r)) as never);
		const first = flow.confirmPerson();
		await flow.confirmPerson();
		flow.cancelPersonQuestion();
		expect(flow.personQuestion).not.toBeNull();
		respond(ok());
		await first;
		expect(checkIn).toHaveBeenCalledTimes(2);
	});

	it('a late refusal does not replace the dialog of another ticket', async () => {
		let respond: (v: unknown) => void = () => undefined;
		checkIn.mockReturnValueOnce(new Promise((r) => (respond = r)) as never);
		const flow = make();
		flow.showQRScanner = true;
		const scan = flow.handleQRScan(SERIES).catch((e: unknown) => e as Error);
		flow.showQRScanner = false;
		flow.openCheckIn(ticket({ id: 'other' }) as never);
		respond(confirmPerson);
		const err = (await scan) as Error;

		expect(flow.personQuestion).toBeNull();
		expect(flow.ticketToCheckIn?.id).toBe('other');
		expect(toastError).toHaveBeenCalledExactlyOnceWith('Confirm the name: Kim Person');
		// The scanner logs this error.
		expect(`${err.message} ${JSON.stringify(err.cause)}`).not.toContain('Kim');

		answers(ok());
		flow.submitCheckIn();
		await flush();
		expect(sent()[1]).toEqual({ code: 'other', body: undefined });
	});

	it('a late refusal does not replace an open question', async () => {
		let respond: (v: unknown) => void = () => undefined;
		checkIn.mockReturnValueOnce(new Promise((r) => (respond = r)) as never);
		const flow = make();
		flow.showQRScanner = true;
		const scan = flow.handleQRScan(SERIES).catch(() => undefined);
		flow.showQRScanner = false;
		answers(refusal('day_member_missing'), ok());
		await flow.handleQRScan(MEMBER);
		respond(confirmPerson);
		await scan;
		expect(flow.personQuestion?.attempt.code).toBe(MEMBER);
		await flow.checkInWithoutMembership();
		expect(sent()[2]).toEqual({ code: MEMBER, body: { without_membership: true } });
	});
});

describe('warnings after the check-in', () => {
	const banned = { ...waiting, state: 'confirmed', banned: true };

	it('warns about the banned person, by name', async () => {
		answers(ok({ day_member: banned }));
		await make().handleQRScan(SERIES);
		expect(warn).toHaveBeenCalledExactlyOnceWith(
			'Kim Person is banned from Night Club. This person does not become a member.',
			'Kim Person'
		);
	});

	it('does not warn about a banned buyer', async () => {
		answers(ok({ holder_banned: true }));
		await make().handleQRScan(SERIES);
		expect(warn).not.toHaveBeenCalled();
	});

	it('warns about a similar name only when no dialog showed it', async () => {
		const similar = { ...waiting, name_check: true };
		answers(ok({ day_member: similar }), ok({ day_member: similar }));
		const flow = make();
		await flow.handleQRScan(SERIES);
		expect(warn).toHaveBeenCalledExactlyOnceWith(
			expect.stringContaining('similar to an entry on the ban list'),
			'Kim Person'
		);
		getTicket.mockResolvedValue({ data: ticket({ day_member: similar }) } as never);
		await flow.handleQRScan(GUEST);
		flow.submitCheckIn();
		await flush();
		expect(warn).toHaveBeenCalledTimes(1);
	});

	it('puts the person on the note, and never the buyer when the name is deleted', async () => {
		answers(ok({ private_note: 'Hi' }), ok({ day_member: { ...banned, full_name: null } }));
		const flow = make();
		await flow.handleQRScan(SERIES);
		expect(flow.scanNote?.name).toBe('Kim Person');
		flow.dismissScanNote();
		await flow.handleQRScan(SERIES);
		expect(toastSuccess).toHaveBeenLastCalledWith('Series pass checked in: Unknown User', {});
	});
});

describe('unchanged', () => {
	it.each([
		['an unknown code', refusal('day_member_new_thing')],
		['a confirm code without a name', refusal('day_member_confirm_person')]
	])('shows the detail inline for a 409 with %s', async (_name, answer) => {
		answers(answer);
		const flow = make();
		flow.openCheckIn(ticket() as never);
		flow.submitCheckIn();
		await flush();
		expect(flow.personQuestion).toBeNull();
		expect(flow.checkInDialogError).toBe('translated');
		expect(toastError).toHaveBeenCalledExactlyOnceWith('translated');
	});

	it('names the buyer and stays silent in the dialog without day_member', async () => {
		answers(ok({ day_member: null }), ok({ day_member: null }));
		const flow = make();
		await flow.handleQRScan(SERIES);
		expect(toastSuccess).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('Bea Buyer'), {});
		flow.openCheckIn(ticket({ day_member: null }) as never);
		flow.submitCheckIn();
		await flush();
		expect(toastSuccess).toHaveBeenCalledTimes(1);
	});

	it('opens the dialog for an expired person picked in the member report', async () => {
		getTicket.mockResolvedValue({
			data: ticket({ day_member: { ...waiting, state: 'expired', full_name: null } })
		} as never);
		const flow = make();
		await flow.checkInMemberTicket(TICKET_ID);
		expect(flow.showCheckInDialog).toBe(true);
		expect(checkIn).not.toHaveBeenCalled();
	});
});
