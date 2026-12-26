import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { toast } from 'svelte-sonner';
import {
	bannedHolderMessage,
	setBannedWarningSession,
	warnBannedHolder,
	type BannedHolderAction
} from './banned-holder-warning';

vi.mock('svelte-sonner', () => ({ toast: { warning: vi.fn(), dismiss: vi.fn() } }));

const TEXTS: [BannedHolderAction, (from: string) => string][] = [
	[
		'ticketPayment',
		(from) =>
			`Payment confirmed. This person is banned ${from}: keep the ticket, or cancel and refund it.`
	],
	[
		'passPayment',
		(from) =>
			`Payment confirmed. This person is banned ${from}: keep the pass, or cancel and refund it.`
	],
	[
		'checkIn',
		(from) => `Checked in. This person is banned ${from}. You decide whether they can stay.`
	],
	['sale', (from) => `Ticket sold. This person is banned ${from}: keep the ticket, or cancel it.`],
	['rsvp', (from) => `RSVP saved. This person is banned ${from}: keep the RSVP, or delete it.`]
];

describe('bannedHolderMessage', () => {
	it.each(TEXTS)('%s names the organization', (action, text) => {
		expect(bannedHolderMessage(action, 'Night Club')).toBe(text('from Night Club'));
	});

	it.each([null, undefined, '', '   '])('says "your organization" for the name %j', (name) => {
		for (const [action, text] of TEXTS) {
			expect(bannedHolderMessage(action, name)).toBe(text('from your organization'));
		}
	});
});

describe('warnBannedHolder', () => {
	beforeEach(() => {
		vi.useFakeTimers();
		setBannedWarningSession(false);
		setBannedWarningSession(true);
		vi.mocked(toast.dismiss).mockReset();
		vi.mocked(toast.warning).mockReset();
	});
	afterEach(() => vi.useRealTimers());

	it('raises a warning that stays until staff close it, after the dialog exit', () => {
		warnBannedHolder('Banned!', 'Ada');
		vi.advanceTimersByTime(199);
		expect(toast.warning).not.toHaveBeenCalled();
		vi.advanceTimersByTime(1);
		expect(toast.warning).toHaveBeenCalledExactlyOnceWith('Banned!', {
			description: 'Ada',
			duration: Number.POSITIVE_INFINITY,
			closeButton: true
		});
	});

	it('removes shown warnings and cancels waiting ones when the session ends', () => {
		vi.mocked(toast.warning).mockReturnValue('toast-1');
		warnBannedHolder('Banned!', 'Ada');
		vi.advanceTimersByTime(200);
		warnBannedHolder('Banned!', 'Bo');
		setBannedWarningSession(false);
		vi.advanceTimersByTime(1000);

		expect(toast.dismiss).toHaveBeenCalledExactlyOnceWith('toast-1');
		expect(toast.warning).toHaveBeenCalledOnce();
	});

	it('raises nothing for a late answer after the session ended, until the next sign-in', () => {
		setBannedWarningSession(false);
		warnBannedHolder('Banned!', 'Ada');
		vi.advanceTimersByTime(1000);
		expect(toast.warning).not.toHaveBeenCalled();

		setBannedWarningSession(true);
		warnBannedHolder('Banned!', 'Bo');
		vi.advanceTimersByTime(1000);
		expect(toast.warning).toHaveBeenCalledOnce();
	});
});
