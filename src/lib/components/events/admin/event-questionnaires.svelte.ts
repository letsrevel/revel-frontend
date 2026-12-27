import { questionnaireListOrgQuestionnaires } from '$lib/api/generated/sdk.gen';
import type { OrganizationQuestionnaireInListSchema } from '$lib/api/generated/types.gen';
import { authStore } from '$lib/stores/auth.svelte';

/**
 * Load the questionnaires linked to the edited event and, separately, those of its
 * series (#1330). Call once at component init (it uses runes).
 */
export function createEventQuestionnaires(input: {
	organizationId: () => string;
	/** The saved event; a reloaded object (same id) loads again. Undefined = create mode. */
	event: () => { id?: string | null } | undefined;
	/** The series picked in the form. */
	seriesId: () => string | null | undefined;
}) {
	// Derived: a token refresh or an unrelated form edit must not send a request again.
	const hasToken = $derived(!!authStore.accessToken);
	const seriesId = $derived(input.seriesId() || null);

	let eventList = $state<OrganizationQuestionnaireInListSchema[]>([]);
	let series = $state.raw<{ id: string; list: OrganizationQuestionnaireInListSchema[] } | null>(
		null
	);
	let eventSettledFor = $state<string | null>(null);
	let seriesSettledFor = $state<string | null>(null);
	let readyFor = $state<string | null>(null);

	$effect(() => {
		const id = input.event()?.id;
		if (!id || !hasToken) return;
		let superseded = false; // a newer reload started: drop this reply
		questionnaireListOrgQuestionnaires({
			query: { organization_id: input.organizationId(), event_id: id }
		})
			.then((response) => {
				if (!superseded && response.data?.results) eventList = response.data.results;
			})
			.catch(() => undefined) // network failure: keep the list, but settle
			.finally(() => {
				if (!superseded) eventSettledFor = id;
			});
		return () => (superseded = true);
	});

	$effect(() => {
		const id = seriesId;
		if (!input.event()?.id || !id || !hasToken) return;
		let superseded = false;
		questionnaireListOrgQuestionnaires({
			query: { organization_id: input.organizationId(), event_series_id: id }
		})
			.then((response) => {
				if (!superseded && response.data?.results) series = { id, list: response.data.results };
			})
			.catch(() => undefined)
			.finally(() => {
				if (!superseded) seriesSettledFor = id;
			});
		return () => (superseded = true);
	});

	const settled = $derived.by(() => {
		const id = input.event()?.id;
		if (!id) return true;
		if (readyFor === id) return true;
		return eventSettledFor === id && (!seriesId || seriesSettledFor === seriesId);
	});
	// Latched: a series picked later must not take "ready" back.
	$effect(() => {
		const id = input.event()?.id;
		if (id && settled) readyFor = id;
	});

	return {
		get questionnaires() {
			return eventList;
		},
		get seriesQuestionnaires() {
			return series && series.id === seriesId ? series.list : [];
		},
		/** Every needed request has settled (success or failure) at least once for this event. */
		get ready() {
			return settled;
		}
	};
}
