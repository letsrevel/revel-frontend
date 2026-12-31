import { describe, it, expect, vi, beforeEach } from 'vitest';

const { eventadmincoreAddTags, eventadmincoreRemoveTags } = vi.hoisted(() => ({
	eventadmincoreAddTags: vi.fn(),
	eventadmincoreRemoveTags: vi.fn()
}));

const { getResource, updateResource } = vi.hoisted(() => ({
	getResource: vi.fn(),
	updateResource: vi.fn()
}));

vi.mock('$lib/api/generated/sdk.gen', () => ({
	eventadmincoreAddTags,
	eventadmincoreRemoveTags,
	organizationadminresourcesGetResource: getResource,
	organizationadminresourcesUpdateResource: updateResource
}));

import { saveResourceAssociations, saveTagAssociations } from './event-associations';
import { SaveStepError } from './editor/save-errors';

describe('saveTagAssociations', () => {
	beforeEach(() => {
		eventadmincoreAddTags.mockReset().mockResolvedValue({});
		eventadmincoreRemoveTags.mockReset().mockResolvedValue({});
	});

	it('sends neither add nor remove when only the letter case changes', async () => {
		const snapshot = await saveTagAssociations({
			eventId: 'e1',
			currentTags: ['fun'],
			initialTags: ['Fun']
		});

		expect(eventadmincoreAddTags).not.toHaveBeenCalled();
		expect(eventadmincoreRemoveTags).not.toHaveBeenCalled();
		expect(snapshot).toEqual(['Fun']);
	});

	it('adds only the new tag and keeps the stored casing when both happen', async () => {
		const snapshot = await saveTagAssociations({
			eventId: 'e1',
			currentTags: ['fun', 'new'],
			initialTags: ['Fun']
		});

		expect(eventadmincoreAddTags).toHaveBeenCalledTimes(1);
		expect(eventadmincoreAddTags).toHaveBeenCalledWith(
			expect.objectContaining({ body: { tags: ['new'] } })
		);
		expect(eventadmincoreRemoveTags).not.toHaveBeenCalled();
		expect(snapshot).toEqual(['Fun', 'new']);
	});

	it('adds new tags and removes deleted tags', async () => {
		await saveTagAssociations({
			eventId: 'e1',
			currentTags: ['keep', 'new'],
			initialTags: ['keep', 'old']
		});

		expect(eventadmincoreAddTags).toHaveBeenCalledWith({
			path: { event_id: 'e1' },
			body: { tags: ['new'] }
		});
		expect(eventadmincoreRemoveTags).toHaveBeenCalledWith({
			path: { event_id: 'e1' },
			body: { tags: ['old'] }
		});
	});
});

describe('saveTagAssociations: stored casing (#1325)', () => {
	const stored = (...names: string[]) => ({ data: names.map((name) => ({ name })) });

	beforeEach(() => {
		eventadmincoreAddTags.mockReset();
		eventadmincoreRemoveTags.mockReset();
	});

	it('takes the casing of a typed tag from the add response', async () => {
		eventadmincoreAddTags.mockResolvedValue(stored('Fun'));
		const snapshot = await saveTagAssociations({
			eventId: 'e1',
			currentTags: ['fun'],
			initialTags: []
		});
		expect(snapshot).toEqual(['Fun']);
	});

	it('takes the casing from the remove response, which is the last one', async () => {
		eventadmincoreAddTags.mockResolvedValue(stored('new', 'old'));
		eventadmincoreRemoveTags.mockResolvedValue(stored('New'));
		const snapshot = await saveTagAssociations({
			eventId: 'e1',
			currentTags: ['new'],
			initialTags: ['old']
		});
		expect(snapshot).toEqual(['New']);
	});

	it('does not adopt a tag that only the response holds', async () => {
		eventadmincoreAddTags.mockResolvedValue(stored('Other', 'Fun'));
		const snapshot = await saveTagAssociations({
			eventId: 'e1',
			currentTags: ['fun'],
			initialTags: []
		});
		expect(snapshot).toEqual(['Fun']);
	});

	it('reports the added casing in savedTags when the removal is refused', async () => {
		eventadmincoreAddTags.mockResolvedValue(stored('a', 'Fun', 'Other'));
		eventadmincoreRemoveTags.mockResolvedValue({ error: { detail: 'No.' } });
		const error = await saveTagAssociations({
			eventId: 'e1',
			currentTags: ['fun'],
			initialTags: ['a']
		}).catch((e: unknown) => e);
		expect((error as SaveStepError).savedTags).toEqual(['a', 'Fun']);
	});
});

describe('saveTagAssociations: refusals', () => {
	beforeEach(() => {
		eventadmincoreAddTags.mockReset();
		eventadmincoreRemoveTags.mockReset();
	});

	it('throws the backend reason when adding tags is refused', async () => {
		eventadmincoreAddTags.mockResolvedValue({ error: { errors: { tags: ['Too many tags.'] } } });
		const run = saveTagAssociations({ eventId: 'e1', currentTags: ['a'], initialTags: [] });
		await expect(run).rejects.toBeInstanceOf(SaveStepError);
		await expect(run).rejects.toThrow('Too many tags.');
	});

	it('throws a fallback when removing tags is refused without a reason', async () => {
		eventadmincoreRemoveTags.mockResolvedValue({ error: {} });
		await expect(
			saveTagAssociations({ eventId: 'e1', currentTags: [], initialTags: ['a'] })
		).rejects.toThrow('Failed to save the tags. Please try again.');
	});

	it('reports the tags the server holds when the add worked and the removal was refused', async () => {
		eventadmincoreAddTags.mockResolvedValue({ data: [] });
		eventadmincoreRemoveTags.mockResolvedValue({ error: { detail: 'No.' } });
		const error = await saveTagAssociations({
			eventId: 'e1',
			currentTags: ['b'],
			initialTags: ['a']
		}).catch((e: unknown) => e);
		expect(error).toBeInstanceOf(SaveStepError);
		expect((error as SaveStepError).savedTags).toEqual(['a', 'b']);
	});
});

describe('saveResourceAssociations: refusals', () => {
	const params = {
		organizationSlug: 'acme',
		selectedResourceIds: ['r1', 'r2'],
		initialResourceIds: [],
		eventId: 'e1'
	};
	beforeEach(() => {
		getResource.mockReset().mockResolvedValue({ data: { event_ids: [] } });
		updateResource.mockReset().mockResolvedValue({ data: {} });
	});

	it('throws the backend reason when the resource update is refused', async () => {
		updateResource.mockResolvedValue({ error: { detail: 'Resource is locked.' } });
		await expect(saveResourceAssociations(params)).rejects.toThrow('Resource is locked.');
	});

	it('throws when the resource read is refused, after the other resource is still processed', async () => {
		getResource.mockImplementation(async ({ path }: { path: { resource_id: string } }) =>
			path.resource_id === 'r1'
				? { data: undefined, error: { detail: 'Not found.' } }
				: { data: { event_ids: [] } }
		);
		await expect(saveResourceAssociations(params)).rejects.toThrow('Not found.');
		expect(updateResource).toHaveBeenCalledTimes(1);
	});

	it('resolves when every resource is saved', async () => {
		await expect(saveResourceAssociations(params)).resolves.toBeUndefined();
		expect(updateResource).toHaveBeenCalledTimes(2);
	});
});

describe('saveResourceAssociations: a resource that is gone', () => {
	const gone = { data: undefined, error: { detail: 'Not found.' }, response: { status: 404 } };
	const unlink = {
		organizationSlug: 'acme',
		selectedResourceIds: [],
		initialResourceIds: ['r1'],
		eventId: 'e1'
	};
	beforeEach(() => {
		getResource.mockReset().mockResolvedValue({ data: { event_ids: ['e1'] } });
		updateResource.mockReset().mockResolvedValue({ data: {} });
	});

	it('treats a 404 on the read as done when the resource is unlinked', async () => {
		getResource.mockResolvedValue(gone);
		await expect(saveResourceAssociations(unlink)).resolves.toBeUndefined();
		expect(updateResource).not.toHaveBeenCalled();
	});

	it('treats a 404 on the write as done when the resource is unlinked', async () => {
		updateResource.mockResolvedValue(gone);
		await expect(saveResourceAssociations(unlink)).resolves.toBeUndefined();
	});

	it('still refuses a 404 when the resource is linked', async () => {
		getResource.mockResolvedValue(gone);
		await expect(
			saveResourceAssociations({ ...unlink, selectedResourceIds: ['r1'], initialResourceIds: [] })
		).rejects.toThrow('Not found.');
	});
});
