/**
 * Folds the event's server resource list into the editor's selection (#1470).
 *
 * The first successful load can arrive after the user already edited the selection
 * (a failed load retries on a later reload). The edits made since the last saved state
 * stay on top of the server list: added picks stay added and removed picks stay removed,
 * so they still read as unsaved changes.
 */
export function mergeLoadedResources(
	loaded: string[],
	saved: string[],
	selected: string[]
): { saved: string[]; selected: string[] } {
	const added = selected.filter((id) => !saved.includes(id));
	const removed = new Set(saved.filter((id) => !selected.includes(id)));
	// Ids already in the saved state (e.g. a resource created from the editor) stay saved.
	const nextSaved = [...new Set([...loaded, ...saved])];
	const nextSelected = [...new Set([...nextSaved, ...added])].filter((id) => !removed.has(id));
	return { saved: nextSaved, selected: nextSelected };
}
