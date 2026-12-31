/** Texts that changed inside a node that was already in the page, as a screen reader hears them. */
export function recordLiveTexts(): () => string[] {
	const observer = new MutationObserver(() => undefined);
	observer.observe(document.body, { subtree: true, childList: true, characterData: true });
	return () =>
		observer
			.takeRecords()
			.filter(({ target }) => {
				const element = target instanceof Element ? target : target.parentElement;
				return element?.closest('[role="status"]');
			})
			.map(({ target }) => target.textContent ?? '');
}
