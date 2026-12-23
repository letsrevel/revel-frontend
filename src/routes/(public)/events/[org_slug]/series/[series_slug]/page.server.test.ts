import { describe, it, expect, vi, beforeEach } from 'vitest';

const myPermissions = vi.hoisted(() => vi.fn());
vi.mock('$lib/api', () => ({
	eventseriesGetEventSeriesBySlugs: vi.fn(async () => ({
		data: { id: 's', organization: { id: 'org' } },
		response: new Response(null, { status: 200 })
	})),
	eventpublicdiscoveryListEvents: vi.fn(async () => ({ data: { results: [], count: 0 } })),
	seriespassListSeriesPasses: vi.fn(async () => ({ data: [] })),
	permissionMyPermissions: myPermissions
}));
vi.mock('$lib/server/logger', () => ({
	log: { warning: vi.fn(), error: vi.fn(), debug: vi.fn(), info: vi.fn() }
}));
vi.mock('$lib/server/faq', () => ({ startEventParentFaqs: vi.fn() }));
vi.mock('$lib/server/tenant-canonical', () => ({
	canonicalTenantRedirect: vi.fn(),
	serverLinkContext: vi.fn()
}));
vi.mock('$lib/seo', () => ({ buildSeo: vi.fn(() => ({})) }));
vi.mock('$lib/seo/server', () => ({ resolveLang: vi.fn(() => 'en') }));

import { load } from './+page.server';

async function flag(locals: { user: object | null; tenant: object | null }): Promise<boolean> {
	const url = new URL('https://x.example/events/o/series/s');
	const result = await load({
		params: { org_slug: 'o', series_slug: 's' },
		locals,
		fetch: vi.fn(),
		url,
		request: new Request(url),
		setHeaders: vi.fn(),
		cookies: { get: () => undefined }
	} as unknown as Parameters<typeof load>[0]);
	return (result as { showPoweredBy: boolean }).showPoweredBy;
}

describe('public series loader "Powered by Revel" flag', () => {
	const user = { accessToken: 't' };
	beforeEach(() => {
		myPermissions.mockReset();
	});

	it('is on for a guest, without a permissions request', async () => {
		expect(await flag({ user: null, tenant: null })).toBe(true);
		expect(myPermissions).not.toHaveBeenCalled();
	});

	it('is off on a custom domain', async () => {
		expect(await flag({ user: null, tenant: { id: 'org' } })).toBe(false);
	});

	it('is on for a signed-in person who organizes nothing', async () => {
		myPermissions.mockResolvedValue({ data: { organization_permissions: {} } });
		expect(await flag({ user, tenant: null })).toBe(true);
	});

	it('is off for an organizer and when permissions fail to load', async () => {
		myPermissions.mockResolvedValue({ data: { organization_permissions: { x: 'owner' } } });
		expect(await flag({ user, tenant: null })).toBe(false);
		myPermissions.mockRejectedValue(new Error('down'));
		expect(await flag({ user, tenant: null })).toBe(false);
	});
});
