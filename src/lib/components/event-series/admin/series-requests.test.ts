import { describe, it, expect, vi, beforeEach, type Mock } from 'vitest';

vi.mock('$lib/api/generated/sdk.gen', () => ({
	eventseriesadminAddTags: vi.fn(),
	organizationadminrecurringeventsCreateRecurringEvent: vi.fn(),
	organizationadminrecurringeventsGenerateEvents: vi.fn(),
	organizationadminrecurringeventsUpdateTemplate: vi.fn()
}));
import {
	eventseriesadminAddTags as addTags,
	organizationadminrecurringeventsCreateRecurringEvent as create,
	organizationadminrecurringeventsGenerateEvents as generate,
	organizationadminrecurringeventsUpdateTemplate as update
} from '$lib/api/generated/sdk.gen';
import { OrgVisibilityCancelled } from '$lib/components/organization/org-visibility-prompt.svelte';
import {
	createRecurringSeries,
	generateSeriesEvents,
	saveSeriesTags,
	seriesErrorMessage,
	updateSeriesTemplate
} from './series-requests';

const TOO_LOW = { code: 'org_visibility_too_low', required_min: 'unlisted' };

function makePrompt(choice: 'public' | null): {
	ask: Mock;
	inform: Mock;
} {
	return { ask: vi.fn().mockResolvedValue(choice), inform: vi.fn().mockResolvedValue(undefined) };
}

const sites = [
	{
		name: 'generate',
		fn: vi.mocked(generate),
		ok: [] as unknown[],
		call: (prompt: ReturnType<typeof makePrompt>, onOrgChanged?: () => void) =>
			generateSeriesEvents({
				slug: 'acme',
				seriesId: 's1',
				until: '2030-01-01T00:00:00Z',
				accessToken: 'tok',
				prompt,
				onOrgChanged
			}),
		body: (fn: { mock: { calls: unknown[][] } }, n: number) =>
			(fn.mock.calls[n][0] as { body: unknown }).body,
		firstBody: { until: '2030-01-01T00:00:00Z' }
	},
	{
		name: 'template',
		fn: vi.mocked(update),
		ok: {},
		call: (prompt: ReturnType<typeof makePrompt>, onOrgChanged?: () => void) =>
			updateSeriesTemplate({
				slug: 'acme',
				seriesId: 's1',
				propagate: 'future_unmodified',
				diff: { name: 'New' },
				accessToken: 'tok',
				prompt,
				onOrgChanged
			}),
		body: (fn: { mock: { calls: unknown[][] } }, n: number) =>
			(fn.mock.calls[n][0] as { body: unknown }).body,
		firstBody: { name: 'New' }
	},
	{
		name: 'create',
		fn: vi.mocked(create),
		ok: { id: 'series-1' },
		call: (prompt: ReturnType<typeof makePrompt>, onOrgChanged?: () => void) =>
			createRecurringSeries({
				slug: 'acme',
				body: { series_name: 'Weekly', auto_publish: true, event: { name: 'Run' } } as never,
				prompt,
				onOrgChanged,
				toError: (p) => new Error(seriesErrorMessage(p, 'fallback'))
			}),
		body: (fn: { mock: { calls: unknown[][] } }, n: number) =>
			(fn.mock.calls[n][0] as { body: unknown }).body,
		firstBody: { series_name: 'Weekly', auto_publish: true, event: { name: 'Run' } },
		withChoice: {
			series_name: 'Weekly',
			auto_publish: true,
			event: { name: 'Run', org_visibility: 'public' }
		}
	}
];

describe.each(sites)('$name request with the org visibility retry', (site) => {
	beforeEach(() => vi.clearAllMocks());

	it('sends no org_visibility first, then retries with the chosen one after a 409', async () => {
		site.fn
			.mockResolvedValueOnce({ error: TOO_LOW } as never)
			.mockResolvedValueOnce({ data: site.ok } as never);
		const prompt = makePrompt('public');
		await expect(site.call(prompt)).resolves.toEqual(site.ok);
		expect(site.fn).toHaveBeenCalledTimes(2);
		expect(site.body(site.fn, 0)).toEqual(site.firstBody);
		expect(site.body(site.fn, 1)).toEqual(
			'withChoice' in site ? site.withChoice : { ...site.firstBody, org_visibility: 'public' }
		);
		expect(prompt.ask).toHaveBeenCalledWith({ requiredMin: 'unlisted', allowed: undefined });
	});

	it('forwards onOrgChanged once, only after the retry with a choice succeeded', async () => {
		site.fn
			.mockResolvedValueOnce({ error: TOO_LOW } as never)
			.mockResolvedValueOnce({ data: site.ok } as never);
		const onOrgChanged = vi.fn();
		await site.call(makePrompt('public'), onOrgChanged);
		expect(onOrgChanged).toHaveBeenCalledOnce();

		onOrgChanged.mockClear();
		site.fn.mockResolvedValueOnce({ data: site.ok } as never);
		await site.call(makePrompt('public'), onOrgChanged);
		expect(onOrgChanged).not.toHaveBeenCalled();
	});

	it('throws OrgVisibilityCancelled after a single send when the prompt is dismissed', async () => {
		site.fn.mockResolvedValue({ error: TOO_LOW } as never);
		await expect(site.call(makePrompt(null))).rejects.toBeInstanceOf(OrgVisibilityCancelled);
		expect(site.fn).toHaveBeenCalledOnce();
	});

	it('informs, with no retry, when the user cannot change the organization', async () => {
		site.fn.mockResolvedValue({ error: { ...TOO_LOW, can_change_org: false } } as never);
		const prompt = makePrompt('public');
		await expect(site.call(prompt)).rejects.toBeInstanceOf(OrgVisibilityCancelled);
		expect(site.fn).toHaveBeenCalledOnce();
		expect(prompt.ask).not.toHaveBeenCalled();
		expect(prompt.inform).toHaveBeenCalledOnce();
	});

	it('surfaces other errors as a normal Error', async () => {
		site.fn.mockResolvedValue({ error: { detail: 'Series is paused' } } as never);
		await expect(site.call(makePrompt('public'))).rejects.toThrow('Series is paused');
		expect(site.fn).toHaveBeenCalledOnce();
	});
});

describe('generateSeriesEvents body', () => {
	beforeEach(() => vi.clearAllMocks());

	it('sends a null body without a date and the choice alone on retry', async () => {
		vi.mocked(generate)
			.mockResolvedValueOnce({ error: TOO_LOW } as never)
			.mockResolvedValueOnce({ data: [] } as never);
		await generateSeriesEvents({
			slug: 'acme',
			seriesId: 's1',
			until: '  ',
			accessToken: 'tok',
			prompt: makePrompt('public')
		});
		expect(vi.mocked(generate).mock.calls[0][0].body).toBeNull();
		expect(vi.mocked(generate).mock.calls[1][0].body).toEqual({ org_visibility: 'public' });
	});
});

describe('seriesErrorMessage', () => {
	it('reads detail, then the first field error, then the fallback', () => {
		expect(seriesErrorMessage({ detail: 'd' }, 'f')).toBe('d');
		expect(seriesErrorMessage({ errors: { a: ['first', 'second'] } }, 'f')).toBe('first');
		expect(seriesErrorMessage({ errors: { a: 'plain' } }, 'f')).toBe('plain');
		expect(seriesErrorMessage({}, 'f')).toBe('f');
		expect(seriesErrorMessage(null, 'f')).toBe('f');
	});
});

describe('saveSeriesTags', () => {
	beforeEach(() => vi.clearAllMocks());

	it('adds the deduplicated tags to the series', async () => {
		vi.mocked(addTags).mockResolvedValue({ data: [] } as never);
		await expect(
			saveSeriesTags({ seriesId: 's1', tags: ['Jazz', 'jazz', '  ', 'Art'] })
		).resolves.toBe(true);
		expect(addTags).toHaveBeenCalledExactlyOnceWith({
			path: { series_id: 's1' },
			body: { tags: ['Jazz', 'Art'] }
		});
	});

	it.each([[[]], [['  ', '#']]])('sends no request for %j', async (tags) => {
		await expect(saveSeriesTags({ seriesId: 's1', tags })).resolves.toBe(true);
		expect(addTags).not.toHaveBeenCalled();
	});

	it('returns false on an error response', async () => {
		vi.mocked(addTags).mockResolvedValue({ error: { detail: 'Forbidden' } } as never);
		await expect(saveSeriesTags({ seriesId: 's1', tags: ['Jazz'] })).resolves.toBe(false);
	});

	it('returns false when the call throws', async () => {
		vi.mocked(addTags).mockRejectedValue(new TypeError('Failed to fetch'));
		await expect(saveSeriesTags({ seriesId: 's1', tags: ['Jazz'] })).resolves.toBe(false);
	});
});
