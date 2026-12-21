import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('$lib/api', () => ({ eventpublicdiscoveryListEvents: vi.fn() }));
vi.mock('$lib/server/logger', () => ({
	log: { warning: vi.fn(), error: vi.fn(), debug: vi.fn(), info: vi.fn() }
}));
vi.mock('$lib/seo', () => ({ buildSeo: vi.fn(() => ({})) }));
vi.mock('$lib/seo/server', () => ({ resolveLang: vi.fn(() => 'en') }));
vi.mock('$lib/server/features', () => ({ getDemoMode: vi.fn() }));

import { eventpublicdiscoveryListEvents } from '$lib/api';
import { load } from './+page.server';
import { getDemoMode } from '$lib/server/features';

const list = vi.mocked(eventpublicdiscoveryListEvents);

function loadEvent(
	search: string,
	tenant: { id: string } | null,
	cookies: Record<string, string> = {}
): Parameters<typeof load>[0] {
	return {
		request: new Request('https://example.test/events'),
		url: new URL(`https://example.test/events${search}`),
		fetch: vi.fn(),
		cookies: { get: (key: string) => cookies[key] },
		locals: { tenant, user: null }
	} as unknown as Parameters<typeof load>[0];
}

/** The query the loader sent upstream. */
function sentQuery(): Record<string, unknown> {
	return (list.mock.calls[0][0] as { query: Record<string, unknown> }).query;
}

describe('events listing loader', () => {
	beforeEach(() => {
		list.mockReset();
		list.mockResolvedValue({
			data: { results: [], count: 0, next: null, previous: null },
			error: undefined
		} as never);
	});

	it('passes the organization filter through on the platform host', async () => {
		await load(loadEvent('?organization=org-from-query', null));
		expect(sentQuery().organization).toBe('org-from-query');
	});

	it('forces the organization filter to the tenant on a tenant host', async () => {
		await load(loadEvent('', { id: 'tenant-org' }));
		expect(sentQuery().organization).toBe('tenant-org');
	});

	it('overrides any organization / organization_slug in the query on a tenant host', async () => {
		const out = await load(
			loadEvent('?organization=other-org&organization_slug=other&search=x', { id: 'tenant-org' })
		);
		expect(sentQuery().organization).toBe('tenant-org');
		expect(sentQuery()).not.toHaveProperty('organization_slug');
		expect(sentQuery().search).toBe('x'); // other filters still apply
		expect((out as { filters: { organization?: string } }).filters.organization).toBe('tenant-org');
	});

	it('sends no tags for a tags param that cleans to empty', async () => {
		await load(loadEvent('?tags=%23', null));
		expect(sentQuery().tags).toBeUndefined();
	});

	it('removes case duplicates from the tags param', async () => {
		await load(loadEvent('?tags=fun,Fun', null));
		expect(sentQuery().tags).toEqual(['fun']);
	});
});

describe('events listing demo persona', () => {
	const persona = { demo_persona: 'larp' };
	const run = (s: string, c: Record<string, string>) => load(loadEvent(s, null, c));

	beforeEach(() => {
		list.mockReset();
		list.mockResolvedValue({
			data: { results: [], count: 0, next: null, previous: null },
			error: undefined
		} as never);
		vi.mocked(getDemoMode).mockResolvedValue(true);
	});

	it('pre-filters to the persona tag', async () => {
		const out = await run('', persona);
		expect(sentQuery().tags).toEqual(['larp']);
		expect(out).toMatchObject({ personaTag: 'larp', filters: { tags: ['larp'] } });
	});

	it('lets tags in the URL win', async () => {
		await run('?tags=queer', persona);
		expect(sentQuery().tags).toEqual(['queer']);
	});

	it('does not pre-filter an organization-scoped list, and keeps the persona', async () => {
		const out = await run('?organization=org-1', persona);
		expect(sentQuery().tags).toBeUndefined();
		expect(out).toMatchObject({ personaTag: 'larp' });
	});

	it('does not pre-filter after the visitor cleared it', async () => {
		const out = await run('', { ...persona, demo_persona_cleared: 'larp' });
		expect(sentQuery().tags).toBeUndefined();
		expect(out).toMatchObject({ personaTag: null });
	});

	it('ignores the cookie outside demo mode', async () => {
		vi.mocked(getDemoMode).mockResolvedValue(false);
		const out = await run('', persona);
		expect(sentQuery().tags).toBeUndefined();
		expect(out).toMatchObject({ personaTag: null });
	});

	it('does not pre-filter a tenant host list', async () => {
		list.mockClear();
		const out = await load(loadEvent('', { id: 'tenant-1' }, persona));
		expect(sentQuery().tags).toBeUndefined();
		expect(out).toMatchObject({ personaTag: null });
	});

	it('pre-filters when the cleared persona is an earlier one', async () => {
		await run('', { ...persona, demo_persona_cleared: 'queer' });
		expect(sentQuery().tags).toEqual(['larp']);
	});

	it('ignores an unknown persona', async () => {
		await run('', { demo_persona: 'pirates' });
		expect(sentQuery().tags).toBeUndefined();
	});
});
