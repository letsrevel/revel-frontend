import { onDestroy } from 'svelte';
import { invalidate } from '$app/navigation';
import {
	isOrgVisibilityChangeNotPermitted,
	ORG_ADMIN_DEPENDENCY,
	orgVisibilityChoices,
	parseOrgVisibilityTooLow,
	type OrgVisibility,
	type OrgVisibilityTooLow
} from '$lib/utils/org-visibility-error';

export interface OrgVisibilityAskRequest {
	requiredMin: OrgVisibility;
	allowed?: OrgVisibility[];
}

export interface OrgVisibilityInformRequest {
	requiredMin: OrgVisibility;
}

/** The controller returned by `createOrgVisibilityPrompt`. */
export interface OrgVisibilityPrompt {
	ask(request: OrgVisibilityAskRequest): Promise<OrgVisibility | null>;
	/** Information mode: the user cannot change the organization. Resolves on close. */
	inform(request: OrgVisibilityInformRequest): Promise<void>;
	choose(value: OrgVisibility): void;
	cancel(): void;
	readonly open: boolean;
	readonly mode: 'choose' | 'inform';
	readonly choices: OrgVisibility[];
	readonly requiredMin: OrgVisibility;
}

/**
 * Promise-based prompt for "make the organization more visible", shaped like
 * `createConfirm`. Create ONE per page during component init and render a single
 * `<OrgVisibilityPublishDialog {prompt} />`.
 *
 * - `ask()` resolves with the chosen visibility, or `null` on cancel.
 * - `inform()` shows the same dialog without choices and resolves when it closes.
 * - A second `ask()` while one is pending settles the first as `null`.
 * - Unmounting the owner settles a pending ask as `null`. After that, `ask()` resolves `null`
 *   and `inform()` resolves at once, so a send that is still running ends as cancelled.
 */
export function createOrgVisibilityPrompt(): OrgVisibilityPrompt {
	let open = $state(false);
	let mode = $state<'choose' | 'inform'>('choose');
	let requiredMin = $state<OrgVisibility>('unlisted');
	let choices = $state<OrgVisibility[]>([]);
	let resolver: ((value: OrgVisibility | null) => void) | null = null;
	let destroyed = false;

	function settle(value: OrgVisibility | null): void {
		const resolve = resolver;
		resolver = null;
		open = false;
		resolve?.(value);
	}

	function ask(request: OrgVisibilityAskRequest): Promise<OrgVisibility | null> {
		if (destroyed) return Promise.resolve(null);
		settle(null);
		mode = 'choose';
		requiredMin = request.requiredMin;
		choices = orgVisibilityChoices(request.requiredMin, request.allowed);
		open = true;
		return new Promise<OrgVisibility | null>((resolve) => {
			resolver = resolve;
		});
	}

	async function inform(request: OrgVisibilityInformRequest): Promise<void> {
		if (destroyed) return;
		settle(null);
		mode = 'inform';
		requiredMin = request.requiredMin;
		choices = [];
		open = true;
		await new Promise<OrgVisibility | null>((resolve) => {
			resolver = resolve;
		});
	}

	onDestroy(() => {
		destroyed = true;
		settle(null);
	});

	return {
		ask,
		inform,
		choose: (value) => settle(value),
		cancel: () => settle(null),
		get open() {
			return open;
		},
		get mode() {
			return mode;
		},
		get choices() {
			return choices;
		},
		get requiredMin() {
			return requiredMin;
		}
	};
}

/** The organizer dismissed the visibility prompt. Callers should stay silent. */
export class OrgVisibilityCancelled extends Error {
	constructor() {
		super('Organization visibility choice cancelled');
		this.name = 'OrgVisibilityCancelled';
	}
}

/** Thrown by a `send` callback when the backend answered `org_visibility_too_low`. */
export class OrgVisibilityRequiredError extends Error {
	readonly body: OrgVisibilityTooLow;
	constructor(body: OrgVisibilityTooLow) {
		super(body.detail ?? 'Organization visibility is too low');
		this.name = 'OrgVisibilityRequiredError';
		this.body = body;
	}
}

/** Thrown by a `send` callback when the backend answered `org_visibility_change_not_permitted`. */
export class OrgVisibilityNotPermittedError extends Error {
	constructor() {
		super('The user may not change the organization visibility');
		this.name = 'OrgVisibilityNotPermittedError';
	}
}

/**
 * Call first in the error branch of a `send` callback: throws
 * `OrgVisibilityRequiredError` when `error` is the `org_visibility_too_low`
 * body, `OrgVisibilityNotPermittedError` for the 403 code, and returns otherwise
 * so the caller handles other errors as usual.
 */
export function throwIfOrgVisibilityRequired(error: unknown): void {
	const body = parseOrgVisibilityTooLow(error);
	if (body) throw new OrgVisibilityRequiredError(body);
	if (isOrgVisibilityChangeNotPermitted(error)) throw new OrgVisibilityNotPermittedError();
}

export interface WithOrgVisibilityOptions {
	/**
	 * Called once after a retry that sent an `org_visibility` choice succeeded. The default
	 * is a no-op: `withOrgVisibility` never reloads data itself, because it runs before the
	 * caller's own success handling (reload, navigation, closing a dialog). A caller records
	 * the change here and calls `invalidateOrgAdmin()` (or navigates with `invalidateAll`)
	 * after its own success handling. A caller that reloads the window needs no callback.
	 */
	onOrgChanged?: () => void;
}

/**
 * Reloads the organization the admin layout loaded (settings page, dashboard strip, setup card).
 * Call it after the caller's own success handling, never from inside a navigation it starts.
 */
export function invalidateOrgAdmin(): void {
	void invalidate(ORG_ADMIN_DEPENDENCY);
}

/**
 * Runs `send()`. If it throws `OrgVisibilityRequiredError`:
 *
 * - when the user may change the organization, asks the prompt and retries
 *   `send(choice)` once. Cancel throws `OrgVisibilityCancelled`.
 * - when `canChangeOrg` is false, shows the information dialog and throws
 *   `OrgVisibilityCancelled` without a second send.
 *
 * If the retry fails with `OrgVisibilityNotPermittedError`, the information
 * dialog shows and `OrgVisibilityCancelled` is thrown. Every other error,
 * including a second `OrgVisibilityRequiredError` on the retry, is rethrown
 * unchanged.
 *
 * Contract: `send` must call `throwIfOrgVisibilityRequired(response.error)`
 * before its own error handling, and pass `orgVisibility` as the request's
 * `org_visibility` field when it is defined.
 */
export async function withOrgVisibility<T>(
	send: (orgVisibility?: OrgVisibility) => Promise<T>,
	prompt: Pick<OrgVisibilityPrompt, 'ask' | 'inform'>,
	options: WithOrgVisibilityOptions = {}
): Promise<T> {
	try {
		return await send(undefined);
	} catch (err) {
		if (!(err instanceof OrgVisibilityRequiredError)) throw err;
		const { requiredMin, allowed, canChangeOrg } = err.body;
		if (!canChangeOrg) {
			await prompt.inform({ requiredMin });
			throw new OrgVisibilityCancelled();
		}
		const choice = await prompt.ask({ requiredMin, allowed });
		if (choice === null) throw new OrgVisibilityCancelled();
		try {
			const result = await send(choice);
			// The retry widened the organization: tell the caller. It decides when to reload.
			options.onOrgChanged?.();
			return result;
		} catch (retryErr) {
			if (!(retryErr instanceof OrgVisibilityNotPermittedError)) throw retryErr;
			await prompt.inform({ requiredMin });
			throw new OrgVisibilityCancelled();
		}
	}
}
