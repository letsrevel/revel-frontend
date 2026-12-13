import { describe, it, expect } from 'vitest';
import { mergeLoadedResources } from './resource-merge';

describe('mergeLoadedResources (#1470)', () => {
	it('takes the server list when there are no edits', () => {
		expect(mergeLoadedResources(['r1', 'r2'], [], [])).toEqual({
			saved: ['r1', 'r2'],
			selected: ['r1', 'r2']
		});
	});

	it('keeps picks added before the load as unsaved additions', () => {
		expect(mergeLoadedResources(['r1'], [], ['r2'])).toEqual({
			saved: ['r1'],
			selected: ['r1', 'r2']
		});
	});

	it('keeps an id removed before the load removed', () => {
		expect(mergeLoadedResources(['r1', 'r3'], ['r3'], [])).toEqual({
			saved: ['r1', 'r3'],
			selected: ['r1']
		});
	});

	it('keeps a resource created in the editor saved and selected', () => {
		expect(mergeLoadedResources(['r1'], ['new'], ['new'])).toEqual({
			saved: ['r1', 'new'],
			selected: ['r1', 'new']
		});
	});
});
