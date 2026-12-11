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
 * event. Shared verbatim between EventWizard and EventEditor (identical logic).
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
 * endpoints. Returns the new "initial tags" snapshot: `currentTags`, with the
 * stored casing kept for a tag whose key did not change. The caller assigns it
 * back to its tracking state for future comparisons. This keeps the
 * reassignment side effect in the component while sharing the diff logic
 * verbatim between EventWizard and EventEditor.
 */
export async function saveTagAssociations(params: {
	eventId: string;
	currentTags: string[];
	initialTags: string[];
}): Promise<string[]> {
	const { eventId, currentTags, initialTags } = params;

	// Determine which tags were added and removed
	const { added: addedTags, removed: removedTags } = diffTags(initialTags, currentTags);

	// Add new tags
	if (addedTags.length > 0) {
		const response = await eventadmincoreAddTags({
			path: { event_id: eventId },
			body: { tags: addedTags }
		});
		if (response.error) {
			throw new SaveStepError(refusalMessage(response.error, m['eventEditor.saveTagsFailed']()));
		}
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
				savedTags: keepStoredCasing([...initialTags, ...addedTags], initialTags)
			});
		}
	}

	// Return the new initial-tags snapshot for the caller to persist. A case-only
	// edit sent no request, so the snapshot keeps the stored casing.
	return keepStoredCasing(currentTags, initialTags);
}
