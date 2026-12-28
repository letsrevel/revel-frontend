import { untrack } from 'svelte';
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
	// Kept per series: the saved one stays known after another one is picked.
	let bySeries = $state.raw<Record<string, OrganizationQuestionnaireInListSchema[]>>({});
	let eventSettledFor = $state<string | null>(null);
	// Every series that was asked for; true after its reply.
	let seriesSettled = $state.raw<Record<string, boolean>>({});
	const latestRequest: Record<string, number> = {};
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
		// A late reply still counts after another series is picked: only a newer request for the same one replaces it.
		const request = (latestRequest[id] ?? 0) + 1;
		latestRequest[id] = request;
		untrack(() => {
			if (!(id in seriesSettled)) seriesSettled = { ...seriesSettled, [id]: false };
		});
		questionnaireListOrgQuestionnaires({
			query: { organization_id: input.organizationId(), event_series_id: id }
		})
			.then((response) => {
				if (latestRequest[id] !== request || !response.data?.results) return;
				bySeries = { ...bySeries, [id]: response.data.results };
			})
			.catch(() => undefined)
			.finally(() => {
				if (latestRequest[id] === request) seriesSettled = { ...seriesSettled, [id]: true };
			});
	});

	const settled = $derived.by(() => {
		const id = input.event()?.id;
		if (!id) return true;
		if (readyFor === id) return true;
		// Also the saved series, when another one is picked before its reply.
		return (
			eventSettledFor === id &&
			(!seriesId || !!seriesSettled[seriesId]) &&
			Object.values(seriesSettled).every(Boolean)
		);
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
			return seriesId ? (bySeries[seriesId] ?? []) : [];
		},
		/** The list of a series that is or was picked; empty when it did not load. */
		forSeries(id: string | null | undefined) {
			return id ? (bySeries[id] ?? []) : [];
		},
		/** Every needed request has settled (success or failure) at least once for this event. */
		get ready() {
			return settled;
		}
	};
}
