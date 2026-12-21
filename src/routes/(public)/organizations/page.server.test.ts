import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('$lib/api', () => ({ organizationListOrganizations: vi.fn() }));
vi.mock('$lib/server/logger', () => ({
	log: { warning: vi.fn(), error: vi.fn(), debug: vi.fn(), info: vi.fn() }
}));
vi.mock('$lib/seo', () => ({ buildSeo: vi.fn(() => ({})) }));
vi.mock('$lib/seo/server', () => ({ resolveLang: vi.fn(() => 'en') }));
vi.mock('$lib/server/features', () => ({ getDemoMode: vi.fn() }));

import { organizationListOrganizations } from '$lib/api';
import { load } from './+page.server';
import { getDemoMode } from '$lib/server/features';

const list = vi.mocked(organizationListOrganizations);

function loadEvent(
	search: string,
	cookies: Record<string, string> = {}
): Parameters<typeof load>[0] {
	return {
		request: new Request('https://example.test/organizations'),
		url: new URL(`https://example.test/organizations${search}`),
		fetch: vi.fn(),
		cookies: { get: (key: string) => cookies[key] },
		locals: { tenant: null, user: null }
	} as unknown as Parameters<typeof load>[0];
}

/** The query the loader sent upstream. */
function sentQuery(): Record<string, unknown> {
	return (list.mock.calls[0][0] as { query: Record<string, unknown> }).query;
}

describe('organizations listing loader', () => {
	beforeEach(() => {
		list.mockReset();
		list.mockResolvedValue({
			data: { results: [], count: 0, next: null, previous: null },
			error: undefined
		} as never);
	});

	it('sends no tags for a tags param that cleans to empty', async () => {
		await load(loadEvent('?tags=%23'));
		expect(sentQuery().tags).toBeUndefined();
	});

	it('removes case duplicates from the tags param', async () => {
		await load(loadEvent('?tags=fun,Fun'));
		expect(sentQuery().tags).toEqual(['fun']);
	});
});

describe('organizations listing demo persona', () => {
	const persona = { demo_persona: 'larp' };
	const run = (s: string, c: Record<string, string>) => load(loadEvent(s, c));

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

	it('ignores an unknown persona', async () => {
		await run('', { demo_persona: 'pirates' });
		expect(sentQuery().tags).toBeUndefined();
	});
});
