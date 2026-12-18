/**
 * The auth store's bootstrap gate. While the post-load token bootstrap is
 * pending, API requests must NOT go out without an Authorization header (they
 * would surface "Unauthorized" errors or empty states to a signed-in user). The
 * root layout arms the gate synchronously during hydration when the server
 * session exists but the in-memory store is still empty. It settles as soon as
 * a token lands or the session is truly gone.
 */
export class BootstrapGate {
	private gate: { promise: Promise<void>; resolve: () => void } | null = null;

	/** Arm the gate. A no-op while a gate is already pending (re-armable after it settled). */
	arm(): void {
		if (this.gate) return;
		let resolve!: () => void;
		const promise = new Promise<void>((r) => {
			resolve = r;
		});
		this.gate = { promise, resolve };
	}

	/** Release every request that waits on the gate. */
	settle(): void {
		this.gate?.resolve();
		this.gate = null;
	}

	/**
	 * Resolve when no bootstrap is pending or the pending one settled. Bounded so a
	 * stalled bootstrap request can never hang the API layer: after `capMs`,
	 * requests proceed and surface their real 401s.
	 */
	async wait(capMs = 15_000): Promise<void> {
		const gate = this.gate;
		if (!gate) return;
		let timeoutId: ReturnType<typeof setTimeout> | undefined = undefined;
		await Promise.race([
			gate.promise,
			new Promise<void>((r) => {
				timeoutId = setTimeout(r, capMs);
			})
		]);
		clearTimeout(timeoutId);
	}
}
