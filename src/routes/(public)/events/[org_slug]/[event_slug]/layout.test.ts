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

	it('remounts when a link leads to another questionnaire of the same event', () => {
		let mounts = 0;
		const children = createRawSnippet(() => {
			mounts++;
			return { render: () => '<p>child</p>' };
		});
		params.id = 'q-1';
		render(Layout, { children });
		params.id = 'q-2';
		flushSync();
		expect(mounts).toBe(2);
	});

	it('does not remount when only the query or hash changes', () => {
		let mounts = 0;
		const children = createRawSnippet(() => {
			mounts++;
			return { render: () => '<p>child</p>' };
		});
		params.event_slug = 'a';
		render(Layout, { children });
		url.search = '?et=token';
		url.hash = '#tickets';
		flushSync();
		expect(mounts).toBe(1);
	});

	it('remounts when only the organization slug changes', () => {
		let mounts = 0;
		const children = createRawSnippet(() => {
			mounts++;
			return { render: () => '<p>child</p>' };
		});
		params.org_slug = 'o';
		params.event_slug = 'a';
		render(Layout, { children });
		params.org_slug = 'other';
		flushSync();
		expect(mounts).toBe(2);
	});
});
