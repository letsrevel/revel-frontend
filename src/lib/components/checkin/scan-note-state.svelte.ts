import { warnFromNote, type ScanNote } from './scan-note';

/**
 * The staff note dialog after a check-in, and the banned warnings that wait for it.
 * A warning raised behind an open dialog may not be announced, so the warning of a
 * closed or replaced note waits until no note is open.
 */
export function createScanNoteState() {
	let current = $state<ScanNote | null>(null);
	let waiting: ScanNote[] = [];
	let released = false;

	/** Show `next` (null closes the dialog). */
	function show(next: ScanNote | null): void {
		if (current) waiting.push(current);
		// Nothing renders the dialog any more: only the lasting warning can reach staff.
		if (released && next) waiting.push(next);
		current = released ? null : next;
		if (current) return;
		waiting.forEach(warnFromNote);
		waiting = [];
	}

	return {
		get current() {
			return current;
		},
		show,
		dismiss: (): void => show(null),
		/** The page is gone: a check-in that is still running can only warn. */
		release(): void {
			released = true;
			show(null);
		}
	};
}
