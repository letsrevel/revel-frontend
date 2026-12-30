import {
	organizationadminresourcesGetResource,
	organizationadminresourcesUpdateResource,
	eventadmincoreAddTags,
	eventadmincoreRemoveTags
} from '$lib/api/generated/sdk.gen';
import * as m from '$lib/paraglide/messages.js';
import { SaveStepError, refusalMessage } from './editor/save-errors';
import { diffTags, keepStoredCasing } from '$lib/utils/tags';

/**
 * Save resource associations for an event.
 *
 * Diffs the currently-selected resource ids against the initial set and
 * updates each affected resource so its `event_ids` array gains/loses this
 * event.
 */
export async function saveResourceAssociations(params: {
	organizationSlug: string;
	selectedResourceIds: string[];
	initialResourceIds: string[];
	eventId: string;
}): Promise<void> {
	const { organizationSlug, selectedResourceIds, initialResourceIds, eventId } = params;

	// Determine which resources were added and removed
	const addedResourceIds = selectedResourceIds.filter((id) => !initialResourceIds.includes(id));
	const removedResourceIds = initialResourceIds.filter((id) => !selectedResourceIds.includes(id));

	// Link or unlink this event on one resource: read its current event ids, write them back.
	async function updateResource(resourceId: string, add: boolean): Promise<void> {
		const fallback = m['resourceModal.error_failedToUpdate']();
		const resourceResponse = await organizationadminresourcesGetResource({
			path: { slug: organizationSlug, resource_id: resourceId }
		});
		// Unlinking a resource that is gone: the goal state already holds.
		if (!add && resourceResponse.response?.status === 404) return;
		if (!resourceResponse.data) {
			throw new SaveStepError(refusalMessage(resourceResponse.error, fallback));
		}
		const currentEventIds = resourceResponse.data.event_ids || [];
		if (add && currentEventIds.includes(eventId)) return;
		const updateResponse = await organizationadminresourcesUpdateResource({
			path: { slug: organizationSlug, resource_id: resourceId },
			body: {
				event_ids: add
					? [...currentEventIds, eventId]
					: currentEventIds.filter((id) => id !== eventId)
			}
		});
		if (!add && updateResponse.response?.status === 404) return;
		if (updateResponse.error) {
			throw new SaveStepError(refusalMessage(updateResponse.error, fallback));
		}
	}

	// Run every update, then report the first refusal: one refused resource must not hide the others' result.
	const results = await Promise.allSettled([
		...addedResourceIds.map((id) => updateResource(id, true)),
		...removedResourceIds.map((id) => updateResource(id, false))
	]);
	const refused = results.find((r): r is PromiseRejectedResult => r.status === 'rejected');
	if (refused) throw refused.reason;
}

/**
 * Save tag associations (add/remove tags) for an event.
 *
 * Diffs the current tags against the initial set and calls the add/remove tag
 * endpoints. Returns the new "initial tags" snapshot: `currentTags`, each with
 * the casing the backend stores. That casing comes from the last response (or
 * from `initialTags` when no request was sent, as for a case-only edit). A tag
 * that another person added is in the response, but not in the snapshot. The
 * caller assigns the snapshot back to its tracking state.
 *
 * A refused removal throws a `SaveStepError` whose `savedTags` holds what the
 * server stores for this editor after the additions.
 */
export async function saveTagAssociations(params: {
	eventId: string;
	currentTags: string[];
	initialTags: string[];
}): Promise<string[]> {
	const { eventId, currentTags, initialTags } = params;

	// Determine which tags were added and removed
	const { added: addedTags, removed: removedTags } = diffTags(initialTags, currentTags);

	// The casing the backend stores, as far as this save knows it.
	let storedTags = initialTags;

	// Add new tags
	if (addedTags.length > 0) {
		const response = await eventadmincoreAddTags({
			path: { event_id: eventId },
			body: { tags: addedTags }
		});
		if (response.error) {
			throw new SaveStepError(refusalMessage(response.error, m['eventEditor.saveTagsFailed']()));
		}
		storedTags = response.data?.map((tag) => tag.name) ?? storedTags;
	}

	// Remove deleted tags
	if (removedTags.length > 0) {
		const response = await eventadmincoreRemoveTags({
			path: { event_id: eventId },
			body: { tags: removedTags }
		});
		if (response.error) {
			// The additions above are stored: report them, so a retry does not diff against stale tags.
			throw new SaveStepError(refusalMessage(response.error, m['eventEditor.saveTagsFailed']()), {
				savedTags: keepStoredCasing([...initialTags, ...addedTags], storedTags)
			});
		}
		storedTags = response.data?.map((tag) => tag.name) ?? storedTags;
	}

	// Map `currentTags` only: the response must not add tags to the snapshot.
	return keepStoredCasing(currentTags, storedTags);
}
