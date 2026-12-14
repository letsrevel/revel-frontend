import { describe, it, expect, vi } from 'vitest';
import { render } from '@testing-library/svelte';
import { flushSync, createRawSnippet } from 'svelte';

vi.mock('$app/state', async () => {
	const { params } = await import('./layout-params.svelte');
	return { page: { params } };
});

import Layout from './+layout.svelte';
import { params } from './layout-params.svelte';

describe('event layout remount', () => {
	it('remounts the children when the event slug changes, not on a re-render', () => {
		let mounts = 0;
		const children = createRawSnippet(() => {
			mounts++;
			return { render: () => '<p>child</p>' };
		});
		params.event_slug = 'a';
		render(Layout, { children });
		expect(mounts).toBe(1);
		params.event_slug = 'b';
		flushSync();
		expect(mounts).toBe(2);
	});
});
