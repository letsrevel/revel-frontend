import { toast } from 'svelte-sonner';
import { CheckInWindowError } from './check-in-window';
import { DayMemberCheckInError } from './door-day-member';
import {
	checkInScanFailureMessage,
	isCheckInRefusal,
	type CheckInAttempt,
	type CheckInChoices,
	type CheckInRefusal
} from './checkin-request';

/** A refused check-in that waits for staff to answer or cancel. */
export interface CheckInQuestion<E extends CheckInRefusal = CheckInRefusal> {
	attempt: CheckInAttempt;
	error: E;
	successMessage: (name: string) => string;
}

/** A person that was loaded after the refusal is shown now, so it counts as seen. */
function withShownPerson(question: CheckInQuestion): CheckInQuestion {
	const { attempt, error } = question;
	const person = error instanceof DayMemberCheckInError ? error.person : undefined;
	if (!person) return question;
	return { ...question, attempt: { ...attempt, preview: { ...attempt.preview, person } } };
}

interface Options {
	/** Send the check-in; rejects with a refusal or a failure. */
	send: (attempt: CheckInAttempt) => Promise<unknown>;
	/** Show the result of a check-in that went through. */
	onDone: (data: unknown, question: CheckInQuestion) => void;
}

/**
 * The one open question about a refused check-in, outside the confirm dialog. An
 * answer repeats the SAME attempt with one more choice, so the code and the earlier
 * choices stay together and never reach another ticket.
 */
export function createCheckInQuestion(opts: Options) {
	let current = $state.raw<CheckInQuestion | null>(null);
	let pending = $state(false);
	/** Why the last answer to a question about the person failed. */
	let failure = $state<string | null>(null);

	function ask(question: CheckInQuestion): void {
		failure = null;
		current = withShownPerson(question);
	}

	async function answer(choice: CheckInChoices): Promise<void> {
		const asked = current;
		if (!asked || pending) return;
		pending = true;
		failure = null;
		const attempt = { ...asked.attempt, ...choice };
		try {
			const data = await opts.send(attempt);
			current = null;
			opts.onDone(data, asked);
		} catch (err) {
			const sameWindow =
				err instanceof CheckInWindowError && asked.error instanceof CheckInWindowError;
			if (isCheckInRefusal(err) && !sameWindow) {
				// The next question about the same ticket: keep what staff chose so far.
				current = withShownPerson({ ...asked, attempt, error: err });
			} else if (asked.error instanceof DayMemberCheckInError) {
				// Staff can try again: the dialog stays open and shows the reason.
				failure = checkInScanFailureMessage(err);
			} else {
				toast.error(checkInScanFailureMessage(err));
				current = null;
			}
		} finally {
			pending = false;
		}
	}

	return {
		get isOpen() {
			return current !== null;
		},
		/** Set while the check-in window is the question. */
		get window(): CheckInQuestion<CheckInWindowError> | null {
			const error = current?.error;
			return current && error instanceof CheckInWindowError ? { ...current, error } : null;
		},
		/** Set while the person of the ticket is the question. */
		get person(): CheckInQuestion<DayMemberCheckInError> | null {
			const error = current?.error;
			return current && error instanceof DayMemberCheckInError ? { ...current, error } : null;
		},
		get pending() {
			return pending;
		},
		get failure() {
			return failure;
		},
		ask,
		answer,
		cancel(): void {
			if (pending) return;
			current = null;
			failure = null;
		}
	};
}
