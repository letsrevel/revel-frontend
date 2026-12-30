import { tick } from 'svelte';

/** The part of a TanStack query result that a retry needs. */
interface RetryableQuery {
	readonly isError: boolean;
	readonly data: unknown;
	refetch: () => Promise<unknown>;
}

/**
 * The state of a retry for a query that failed without data. Use it with `LoadError.svelte`.
 *
 * A refetch without data goes back to "loading". The `retrying` flag keeps the focused retry
 * button on the page. After a success the button is gone: the focus target gets the focus,
 * unless the user moved the focus elsewhere in the meantime. In a dialog, the focus trap moves
 * the focus to another control of the dialog first, and the target does not take it.
 */
export class LoadRetry {
	retrying = $state(false);
	readonly #query: () => RetryableQuery;
	readonly #focusTarget: () => HTMLElement | null | undefined;

	constructor(
		query: () => RetryableQuery,
		focusTarget: () => HTMLElement | null | undefined = () => null
	) {
		this.#query = query;
		this.#focusTarget = focusTarget;
	}

	/** True while the error (and its retry button) must be on the page. */
	get failed(): boolean {
		const query = this.#query();
		return (query.isError || this.retrying) && query.data === undefined;
	}

	async retry(): Promise<void> {
		if (this.retrying) return;
		this.retrying = true;
		await this.#query().refetch();
		this.retrying = false;
		await tick();
		if (this.#query().data !== undefined && document.activeElement === document.body) {
			this.#focusTarget()?.focus();
		}
	}
}
