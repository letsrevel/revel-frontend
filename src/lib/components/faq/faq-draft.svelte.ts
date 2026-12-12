import type { FaqEntry } from '$lib/api/generated/types.gen';
import { entriesToRows, faqRowsValid, rowsToEntries, type FaqRow } from './faq-rows';

/** Editable FAQ state for one parent (event, series or organization). */
export class FaqDraft {
	rows = $state<FaqRow[]>([]);
	attempted = $state(false);

	constructor(entries: FaqEntry[] | null | undefined) {
		this.rows = entriesToRows(entries);
	}

	get valid(): boolean {
		return faqRowsValid(this.rows);
	}

	get entries(): FaqEntry[] {
		return rowsToEntries(this.rows);
	}

	/** Content of ALL rows without ids, for dirty tracking. */
	snapshot(): { question: string; answer: string }[] {
		return $state.snapshot(this.rows).map((r) => ({ question: r.question, answer: r.answer }));
	}

	reset(entries: FaqEntry[] | null | undefined): void {
		this.rows = entriesToRows(entries);
		this.attempted = false;
	}
}
