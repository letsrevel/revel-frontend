/**
 * Call `tick` every `intervalMs` while `active()` is true, for at most `windowMs`.
 *
 * - Must be called during component initialisation: it sets up its own `$effect`.
 * - The interval is cleared when `active()` turns false and on unmount.
 * - A tick is skipped while the tab is hidden.
 * - `expired` is true from the moment the window ends until `restart()`.
 * - `stopped` becomes true at the first expiry and stays true while `active()`
 *   stays true. A caller renders its "Check again" button on `stopped`, so the
 *   button that the user pressed is not removed (focus would drop to <body>,
 *   WCAG 2.4.3) when `restart()` starts the polling again.
 */
export function createPollWhile(
	active: () => boolean,
	tick: () => void,
	opts: { intervalMs?: number; windowMs?: number } = {}
) {
	const intervalMs = opts.intervalMs ?? 10_000;
	const windowMs = opts.windowMs ?? 5 * 60_000;

	let expired = $state(false);
	let stopped = $state(false);
	let restarts = $state(0);

	$effect(() => {
		if (!active()) {
			expired = false;
			stopped = false;
			return;
		}
		void restarts;
		expired = false;
		const startedAt = Date.now();
		const timer = setInterval(() => {
			if (Date.now() - startedAt >= windowMs) {
				clearInterval(timer);
				expired = true;
				stopped = true;
				return;
			}
			if (document.hidden) return;
			tick();
		}, intervalMs);
		return () => clearInterval(timer);
	});

	return {
		get expired(): boolean {
			return expired;
		},
		get stopped(): boolean {
			return stopped;
		},
		restart(): void {
			restarts += 1;
		}
	};
}
