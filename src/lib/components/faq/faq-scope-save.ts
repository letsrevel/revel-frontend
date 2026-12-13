/**
 * Save logic of the FAQ editor for a series or an organization (a stand-alone save,
 * guarded by an ETag). Kept free of UI so it can be tested on its own.
 */
import type { FaqEntry } from '$lib/api/generated/types.gen';

/** What the caller's SDK wrapper returns for a save. */
export interface ScopeSaveResult {
	/** The saved entries, when the response carries them. */
	entries: FaqEntry[] | null;
	etag: string | null;
	status: number;
	error?: unknown;
}

export type ScopeSaveFn = (entries: FaqEntry[], etag: string | null) => Promise<ScopeSaveResult>;

export interface ScopeState {
	entries: FaqEntry[];
	etag: string | null;
}

export type ScopeReloadFn = () => Promise<ScopeState>;

export type SaveOutcome =
	| ({ kind: 'saved' } & ScopeState)
	/** The FAQ changed elsewhere. `server` is its current state; the organizer's rows are untouched. */
	| { kind: 'conflict'; server: ScopeState }
	| { kind: 'error'; error: unknown };

/** True when both lists hold the same questions and answers in the same order. */
export function sameEntries(a: FaqEntry[], b: FaqEntry[]): boolean {
	return (
		a.length === b.length &&
		a.every((entry, i) => entry.question === b[i].question && entry.answer === b[i].answer)
	);
}

function succeeded(status: number): boolean {
	return status >= 200 && status < 300;
}

/**
 * Save `entries` with `etag`. On a 412 (the parent changed since the ETag was read) reload it:
 * when its FAQ still equals `baseline`, only another field changed, so retry once with the
 * fresh ETag. Otherwise report a conflict and leave the decision to the organizer.
 */
export async function saveWithConflictRetry(args: {
	entries: FaqEntry[];
	etag: string | null;
	/** The FAQ as this editor last loaded or saved it. */
	baseline: FaqEntry[];
	save: ScopeSaveFn;
	reload: ScopeReloadFn;
}): Promise<SaveOutcome> {
	const { entries, baseline, save, reload } = args;
	try {
		let result = await save(entries, args.etag);
		if (result.status === 412) {
			const server = await reload();
			if (!sameEntries(server.entries, baseline)) return { kind: 'conflict', server };
			result = await save(entries, server.etag);
			if (result.status === 412) return { kind: 'conflict', server: await reload() };
		}
		if (!succeeded(result.status)) return { kind: 'error', error: result.error };
		return { kind: 'saved', entries: result.entries ?? entries, etag: result.etag };
	} catch (error) {
		return { kind: 'error', error };
	}
}

/** The part of an SDK result that `toScopeResult` reads. */
interface SdkResult {
	data?: { faq?: FaqEntry[] } | undefined;
	error?: unknown;
	response?: Response;
}

/** Map an SDK result of a FAQ update (the parent is the response body) to a `ScopeSaveResult`. */
export function toScopeResult(result: SdkResult): ScopeSaveResult {
	return {
		entries: result.data?.faq ?? null,
		etag: result.response?.headers?.get('ETag') ?? null,
		status: result.response?.status ?? 0,
		error: result.error
	};
}

export type MountReloadDecision = 'ignore' | 'adopt-etag' | 'reset';

/**
 * What to do with the state a reload at mount returns.
 * - `ignore`: a save ran meanwhile, or the organizer is already editing and the server differs
 *   (a later save gets a 412 and the conflict flow takes over).
 * - `adopt-etag`: the server FAQ equals the baseline, so only the ETag may be stale.
 * - `reset`: the server FAQ differs and the organizer changed nothing, so show the server state.
 */
export function decideMountReload(args: {
	server: FaqEntry[];
	baseline: FaqEntry[];
	/** Complete entries of the draft rows. */
	draft: FaqEntry[];
	/** True when no row is invalid and no row was added or removed. */
	draftPristine: boolean;
	saveRan: boolean;
}): MountReloadDecision {
	if (args.saveRan) return 'ignore';
	if (sameEntries(args.server, args.baseline)) return 'adopt-etag';
	if (args.draftPristine && sameEntries(args.draft, args.baseline)) return 'reset';
	return 'ignore';
}
