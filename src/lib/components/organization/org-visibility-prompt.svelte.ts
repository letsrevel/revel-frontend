import { onDestroy } from 'svelte';
import {
	orgVisibilityChoices,
	parseOrgVisibilityTooLow,
	type OrgVisibility,
	type OrgVisibilityTooLow
} from '$lib/utils/org-visibility-error';

export interface OrgVisibilityAskRequest {
	requiredMin: OrgVisibility;
	allowed?: OrgVisibility[];
}

/** The controller returned by `createOrgVisibilityPrompt`. */
export interface OrgVisibilityPrompt {
	ask(request: OrgVisibilityAskRequest): Promise<OrgVisibility | null>;
	choose(value: OrgVisibility): void;
	cancel(): void;
	readonly open: boolean;
	readonly choices: OrgVisibility[];
	readonly requiredMin: OrgVisibility;
}

/**
 * Promise-based prompt for "make the organization more visible", shaped like
 * `createConfirm`. Create ONE per page during component init and render a single
 * `<OrgVisibilityPublishDialog {prompt} />`.
 *
 * - `ask()` resolves with the chosen visibility, or `null` on cancel.
 * - A second `ask()` while one is pending settles the first as `null`.
 * - Unmounting the owner settles a pending ask as `null`.
 */
export function createOrgVisibilityPrompt(): OrgVisibilityPrompt {
	let open = $state(false);
	let requiredMin = $state<OrgVisibility>('unlisted');
	let choices = $state<OrgVisibility[]>([]);
	let resolver: ((value: OrgVisibility | null) => void) | null = null;

	function settle(value: OrgVisibility | null): void {
		const resolve = resolver;
		resolver = null;
		open = false;
		resolve?.(value);
	}

	function ask(request: OrgVisibilityAskRequest): Promise<OrgVisibility | null> {
		settle(null);
		requiredMin = request.requiredMin;
		choices = orgVisibilityChoices(request.requiredMin, request.allowed);
		open = true;
		return new Promise<OrgVisibility | null>((resolve) => {
			resolver = resolve;
		});
	}

	onDestroy(() => settle(null));

	return {
		ask,
		choose: (value) => settle(value),
		cancel: () => settle(null),
		get open() {
			return open;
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

/**
 * Call first in the error branch of a `send` callback: throws
 * `OrgVisibilityRequiredError` when `error` is the `org_visibility_too_low`
 * body, and returns otherwise so the caller handles other errors as usual.
 */
export function throwIfOrgVisibilityRequired(error: unknown): void {
	const body = parseOrgVisibilityTooLow(error);
	if (body) throw new OrgVisibilityRequiredError(body);
}

/**
 * Runs `send()`. If it throws `OrgVisibilityRequiredError`, asks the prompt and
 * retries `send(choice)` once. Cancel throws `OrgVisibilityCancelled`. Every
 * other error, including a second `OrgVisibilityRequiredError` on the retry, is
 * rethrown unchanged.
 *
 * Contract: `send` must call `throwIfOrgVisibilityRequired(response.error)`
 * before its own error handling, and pass `orgVisibility` as the request's
 * `org_visibility` field when it is defined.
 */
export async function withOrgVisibility<T>(
	send: (orgVisibility?: OrgVisibility) => Promise<T>,
	prompt: Pick<OrgVisibilityPrompt, 'ask'>
): Promise<T> {
	try {
		return await send(undefined);
	} catch (err) {
		if (!(err instanceof OrgVisibilityRequiredError)) throw err;
		const choice = await prompt.ask({
			requiredMin: err.body.requiredMin,
			allowed: err.body.allowed
		});
		if (choice === null) throw new OrgVisibilityCancelled();
		return send(choice);
	}
}
