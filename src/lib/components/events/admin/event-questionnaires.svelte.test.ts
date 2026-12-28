import { flushSync } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { authStore } from '$lib/stores/auth.svelte';
import { questionnaireListOrgQuestionnaires } from '$lib/api/generated/sdk.gen';
import { createEventQuestionnaires } from './event-questionnaires.svelte';

vi.mock('$lib/api/generated/sdk.gen', async (importOriginal) => ({
	...(await importOriginal<typeof import('$lib/api/generated/sdk.gen')>()),
	questionnaireListOrgQuestionnaires: vi.fn()
}));

const sdk = vi.mocked(questionnaireListOrgQuestionnaires);
type Reply = { resolve: (ids: string[]) => void; fail: () => void; reject: () => void };
let replies: Reply[] = [];

function setup(initial: { eventId?: string; seriesId?: string | null }) {
	let event = $state.raw(initial.eventId ? { id: initial.eventId } : undefined);
	let form = $state.raw({ event_series_id: initial.seriesId ?? null, name: 'x' });
	let linked!: ReturnType<typeof createEventQuestionnaires>;
	const destroy = $effect.root(() => {
		linked = createEventQuestionnaires({
			organizationId: () => 'o1',
			event: () => event,
			seriesId: () => form.event_series_id
		});
	});
	flushSync();
	return {
		destroy,
		get linked() {
			return linked;
		},
		edit(patch: Partial<typeof form>) {
			form = { ...form, ...patch };
			flushSync();
		},
		reload() {
			event = event && { ...event };
			flushSync();
		}
	};
}

async function settle(): Promise<void> {
	await new Promise((r) => setTimeout(r, 0));
	flushSync();
}
const ids = (list: Array<{ id: string }>) => list.map((q) => q.id);

describe('createEventQuestionnaires', () => {
	let ctx: ReturnType<typeof setup> | undefined;
	beforeEach(() => {
		replies = [];
		sdk.mockReset();
		sdk.mockImplementation((() => {
			let resolve!: (v: unknown) => void;
			let reject!: (e: unknown) => void;
			const promise = new Promise((res, rej) => {
				resolve = res;
				reject = rej;
			});
			replies.push({
				resolve: (list) => resolve({ data: { results: list.map((id) => ({ id })) } }),
				fail: () => resolve({ data: undefined, error: { detail: 'no' } }),
				reject: () => reject(new TypeError('Failed to fetch'))
			});
			return promise;
		}) as never);
		authStore.setAccessToken('token-1');
	});
	afterEach(() => {
		ctx?.destroy();
		authStore.resetForSwap();
	});

	it('loads event and series lists separately and is ready when both settled', async () => {
		ctx = setup({ eventId: 'e1', seriesId: 's1' });
		expect(sdk.mock.calls.map((c) => c[0]?.query)).toEqual([
			{ organization_id: 'o1', event_id: 'e1' },
			{ organization_id: 'o1', event_series_id: 's1' }
		]);
		replies[0].resolve(['q-event']);
		await settle();
		expect(ctx.linked.ready).toBe(false);
		replies[1].resolve(['q-series']);
		await settle();
		expect(ctx.linked.ready).toBe(true);
		expect(ids(ctx.linked.questionnaires)).toEqual(['q-event']);
		expect(ids(ctx.linked.seriesQuestionnaires)).toEqual(['q-series']);
	});

	it('needs only the event request without a series', async () => {
		ctx = setup({ eventId: 'e1' });
		expect(sdk).toHaveBeenCalledTimes(1);
		expect(ctx.linked.ready).toBe(false);
		replies[0].resolve([]);
		await settle();
		expect(ctx.linked.ready).toBe(true);
	});

	it('is ready at once and loads nothing in create mode', () => {
		ctx = setup({ seriesId: 's1' });
		expect(ctx.linked.ready).toBe(true);
		expect(sdk).not.toHaveBeenCalled();
	});

	it.each([
		['event', 0, 1],
		['series', 1, 0]
	])('settles when the %s request rejects and the other errors', async (_, rejected, failed) => {
		ctx = setup({ eventId: 'e1', seriesId: 's1' });
		replies[rejected].reject();
		replies[failed].fail();
		await settle();
		expect(ctx.linked.ready).toBe(true);
		expect(ctx.linked.questionnaires).toEqual([]);
		expect(ctx.linked.seriesQuestionnaires).toEqual([]);
	});

	it('reloads the series on its id alone, clears the old list and stays ready', async () => {
		ctx = setup({ eventId: 'e1', seriesId: 's1' });
		replies[0].resolve([]);
		replies[1].resolve(['q-s1']);
		await settle();
		ctx.edit({ name: 'y' });
		expect(sdk).toHaveBeenCalledTimes(2);
		ctx.edit({ event_series_id: 's2' });
		expect(sdk).toHaveBeenCalledTimes(3);
		expect(ctx.linked.seriesQuestionnaires).toEqual([]);
		expect(ctx.linked.ready).toBe(true);
		ctx.edit({ event_series_id: null });
		expect(sdk).toHaveBeenCalledTimes(3);
		expect(ctx.linked.seriesQuestionnaires).toEqual([]);
	});

	it('keeps the list of the saved series after another one is picked (#1597)', async () => {
		ctx = setup({ eventId: 'e1', seriesId: 's1' });
		replies[0].resolve([]);
		replies[1].resolve(['q-s1']);
		await settle();
		ctx.edit({ event_series_id: 's2' });
		replies[2].resolve(['q-s2']);
		await settle();
		expect(ids(ctx.linked.forSeries('s1'))).toEqual(['q-s1']);
		expect(ids(ctx.linked.forSeries('s2'))).toEqual(['q-s2']);
	});

	it('waits for the saved series and keeps its late reply (#1597)', async () => {
		ctx = setup({ eventId: 'e1', seriesId: 's1' });
		replies[0].resolve([]);
		ctx.edit({ event_series_id: null });
		await settle();
		expect(ctx.linked.ready).toBe(false);
		replies[1].resolve(['q-s1']);
		await settle();
		expect(ctx.linked.ready).toBe(true);
		expect(ids(ctx.linked.forSeries('s1'))).toEqual(['q-s1']);
	});

	it('drops an older reply for the same series', async () => {
		ctx = setup({ eventId: 'e1', seriesId: 's1' });
		ctx.reload();
		replies[3].resolve(['new']);
		await settle();
		replies[1].resolve(['old']);
		await settle();
		expect(ids(ctx.linked.seriesQuestionnaires)).toEqual(['new']);
	});

	it('does not show the reply of a series that is no longer picked', async () => {
		ctx = setup({ eventId: 'e1', seriesId: 's1' });
		replies[0].resolve([]);
		ctx.edit({ event_series_id: 's2' });
		replies[2].resolve(['q-s2']);
		await settle();
		replies[1].resolve(['q-s1']);
		await settle();
		expect(ids(ctx.linked.seriesQuestionnaires)).toEqual(['q-s2']);
	});

	it('keeps the series list while a reloaded event loads again', async () => {
		ctx = setup({ eventId: 'e1', seriesId: 's1' });
		replies[0].resolve([]);
		replies[1].resolve(['q-s1']);
		await settle();
		ctx.reload();
		expect(sdk).toHaveBeenCalledTimes(4);
		expect(ids(ctx.linked.seriesQuestionnaires)).toEqual(['q-s1']);
	});
});
