/**
 * The ticks, marks and notice of one list of checkboxes in a dialog (#1610):
 * the RSVP dialogs and the series pass dialog each hold one.
 */
import * as m from '$lib/paraglide/messages.js';
import type { CheckboxSchema } from '$lib/api/generated/types.gen';
import {
	checkboxRefusalAction,
	keepTicksFor,
	missingRequired,
	type CheckboxRefusedError,
	type CheckboxTicks
} from '$lib/utils/checkbox-answers';

interface RefusalContext {
	/** The boxes that the page has now. */
	boxes: CheckboxSchema[];
	/** Load the boxes again. Throws when it cannot. */
	load: () => Promise<CheckboxSchema[]>;
	/** Use the loaded boxes from now on. */
	adopt: (boxes: CheckboxSchema[]) => void;
}

export class CheckboxFormState {
	ticks = $state<CheckboxTicks>({});
	errorIds = $state<string[]>([]);
	notice = $state<string | null>(null);
	/** True while the focus must still move to the first problem. */
	focusPending = $state(false);
	/** Changes at each reset: a late answer must not write into a new opening. */
	session = 0;

	reset(): void {
		this.session += 1;
		this.ticks = {};
		this.errorIds = [];
		this.notice = null;
		this.focusPending = false;
	}

	toggle = (id: string, accepted: boolean): void => {
		this.ticks = { ...this.ticks, [id]: accepted };
		if (accepted) this.errorIds = this.errorIds.filter((other) => other !== id);
	};

	/** Mark the required boxes without a tick. True when there is one. */
	markMissing(boxes: CheckboxSchema[]): boolean {
		const missing = missingRequired(boxes, this.ticks);
		if (missing.length === 0) return false;
		this.errorIds = missing;
		this.focusPending = true;
		return true;
	}

	/**
	 * Apply a refusal of the server. False when the dialog has nothing to do
	 * with it and the server text must show as for other errors.
	 */
	async refuse(error: CheckboxRefusedError, context: RefusalContext): Promise<boolean> {
		const action = checkboxRefusalAction(error, context.boxes);
		if (action === 'show') return false;

		this.notice = null;
		if (action === 'mark') {
			this.errorIds = error.checkboxIds;
			this.focusPending = true;
			return true;
		}

		const session = this.session;
		let fresh: CheckboxSchema[];
		try {
			fresh = await context.load();
		} catch {
			if (session === this.session) {
				this.notice = m['checkboxes.reloadFailed']();
				this.focusPending = true;
			}
			return true;
		}
		context.adopt(fresh);
		if (session !== this.session) return true;

		if (action === 'reload-untick') {
			this.ticks = {};
			this.errorIds = [];
			this.notice = m['checkboxes.changed']();
		} else {
			this.ticks = keepTicksFor(fresh, this.ticks);
			// Only boxes that are on the page now: a mark on another one would take the focus nowhere.
			this.errorIds = fresh
				.map((box) => box.id)
				.filter((id) => error.checkboxIds.includes(id) && this.ticks[id] !== true);
			this.notice = m['checkboxes.updated']();
		}
		this.focusPending = true;
		return true;
	}
}
