/**
 * The draft of a guest's questionnaire answers, kept in this tab only (sessionStorage),
 * one entry per event. It never holds the email, the name or the pronouns. Best effort:
 * on the server, or when storage throws, there is simply no draft.
 */
import { z } from 'zod';

const VERSION = 1;
export const GUEST_DRAFT_MAX_AGE_MS = 24 * 60 * 60 * 1000;
const KEY_PREFIX = 'revel:guest-questionnaire-draft:';

const storedDraftSchema = z.object({
	version: z.literal(VERSION),
	savedAt: z.number(),
	step: z.number().int().nonnegative(),
	skipped: z.array(z.string()),
	answers: z.record(z.string(), z.unknown())
});

export type StoredGuestDraft = z.infer<typeof storedDraftSchema>;
export type GuestDraft = Pick<StoredGuestDraft, 'step' | 'skipped' | 'answers'>;

function storage(): Storage | null {
	return typeof window === 'undefined' ? null : window.sessionStorage;
}

export function clearGuestDraft(eventId: string): void {
	try {
		storage()?.removeItem(KEY_PREFIX + eventId);
	} catch {
		// Storage unavailable: there is nothing to remove.
	}
}

/** The draft of an event. A draft that is too old, from the future or broken is removed. */
export function readGuestDraft(eventId: string, now: number = Date.now()): StoredGuestDraft | null {
	try {
		const raw = storage()?.getItem(KEY_PREFIX + eventId);
		if (raw === null || raw === undefined) return null;
		const parsed = storedDraftSchema.safeParse(JSON.parse(raw));
		if (parsed.success) {
			const age = now - parsed.data.savedAt;
			if (age >= 0 && age <= GUEST_DRAFT_MAX_AGE_MS) return parsed.data;
		}
	} catch {
		// Not JSON, or storage unavailable.
	}
	clearGuestDraft(eventId);
	return null;
}

/** `firstSavedAt`: the time of the first save, for a caller that removed the entry since. */
export function writeGuestDraft(eventId: string, draft: GuestDraft, firstSavedAt?: number): void {
	// Field by field: whatever else the caller's object holds (an email) stays out.
	const stored: StoredGuestDraft = {
		version: VERSION,
		// The first save counts, so that no answer is kept for more than 24 hours.
		savedAt: readGuestDraft(eventId)?.savedAt ?? firstSavedAt ?? Date.now(),
		step: draft.step,
		skipped: draft.skipped,
		answers: draft.answers
	};
	try {
		storage()?.setItem(KEY_PREFIX + eventId, JSON.stringify(stored));
	} catch {
		// Private mode or quota: a reload then loses the answers.
	}
}

/** The saved answers of one questionnaire, or null. */
export function questionnaireDraft(eventId: string, questionnaireId: string): unknown {
	return readGuestDraft(eventId)?.answers[questionnaireId] ?? null;
}

/** Forget one questionnaire's answers, and the whole draft when none is left. */
export function dropQuestionnaireDraft(eventId: string, questionnaireId: string): void {
	const draft = readGuestDraft(eventId);
	if (!draft) return;
	const answers = Object.fromEntries(
		Object.entries(draft.answers).filter(([id]) => id !== questionnaireId)
	);
	if (Object.keys(answers).length === 0) clearGuestDraft(eventId);
	else writeGuestDraft(eventId, { ...draft, answers });
}
