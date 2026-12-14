import { describe, it, expect, vi } from 'vitest';
import { render } from '@testing-library/svelte';
import { flushSync, createRawSnippet } from 'svelte';

vi.mock('$app/state', async () => {
	const { params } = await import('./layout-params.svelte');
	const { url } = await import('./layout-params.svelte');
	return { page: { params, url } };
});

import Layout from './+layout.svelte';
import { params, url } from './layout-params.svelte';

describe('org layout remount', () => {
	it('remounts the children when the slug changes, not on a re-render', () => {
		let mounts = 0;
		const children = createRawSnippet(() => {
			mounts++;
			return { render: () => '<p>child</p>' };
		});
		params.slug = 'a';
		render(Layout, { children });
		expect(mounts).toBe(1);
		params.slug = 'b';
		flushSync();
		expect(mounts).toBe(2);
	});

	it('does not remount when only the query or hash changes', () => {
		let mounts = 0;
		const children = createRawSnippet(() => {
			mounts++;
			return { render: () => '<p>child</p>' };
		});
		params.slug = 'a';
		render(Layout, { children });
		url.search = '?et=token';
		url.hash = '#tickets';
		flushSync();
		expect(mounts).toBe(1);
	});
});
