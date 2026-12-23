import { describe, it, expect, vi, beforeEach } from 'vitest';

const getBySlugs = vi.hoisted(() => vi.fn());
const myPermissions = vi.hoisted(() => vi.fn());
vi.mock('$lib/api', () => ({
	eventpublicdetailsGetEventBySlugs: getBySlugs,
	eventpublicattendanceGetMyEventStatus: vi.fn(),
	potluckListPotluckItems: vi.fn(),
	permissionMyPermissions: myPermissions,
	eventpublicdetailsListResources: vi.fn(),
	eventpublicticketsListTiers: vi.fn(),
	eventpublicdiscoveryGetEventTokenDetails: vi.fn(),
	userpreferencesGetGeneralPreferences: vi.fn()
}));
vi.mock('$lib/server/logger', () => ({
	log: { warning: vi.fn(), error: vi.fn(), debug: vi.fn(), info: vi.fn() }
}));
vi.mock('$app/server', () => ({ getRequestEvent: () => ({ setHeaders: vi.fn() }) }));
vi.mock('$lib/server/features', () => ({ getTurnstileSiteKey: vi.fn(async () => null) }));
vi.mock('$lib/server/faq', () => ({ startEventParentFaqs: vi.fn(() => ({})) }));
vi.mock('$lib/server/tenant-canonical', () => ({
	canonicalTenantRedirect: vi.fn(),
	serverLinkContext: vi.fn()
}));
vi.mock('$lib/seo', () => ({ buildSeo: vi.fn(() => ({})) }));
vi.mock('$lib/seo/server', () => ({ resolveLang: vi.fn(() => 'en') }));

import { load } from './+page.server';

async function statusFor(status: number): Promise<number | null> {
	getBySlugs.mockResolvedValue({ data: undefined, response: new Response(null, { status }) });
	try {
		await load({
			params: { org_slug: 'o', event_slug: 'e' },
			locals: { user: null, tenant: null },
			fetch: vi.fn(),
			url: new URL('https://x.example/events/o/e'),
			request: new Request('https://x.example/events/o/e'),
			setHeaders: vi.fn(),
			cookies: { get: () => undefined }
		} as unknown as Parameters<typeof load>[0]);
	} catch (err) {
		return (err as { status: number }).status;
	}
	return null;
}

describe('public event loader upstream status mapping', () => {
	beforeEach(() => getBySlugs.mockReset());

	it.each([400, 401, 403])('keeps an upstream %i as that status, not 404', async (status) => {
		expect(await statusFor(status)).toBe(status);
	});

	it.each([404, 410])('keeps %i unchanged', async (status) => {
		expect(await statusFor(status)).toBe(status);
	});

	it('maps 5xx to 503', async () => {
		expect(await statusFor(502)).toBe(503);
	});
});

describe('public event loader "Powered by Revel" flag', () => {
	beforeEach(() => {
		getBySlugs.mockReset();
		myPermissions.mockReset();
		getBySlugs.mockResolvedValue({
			data: { id: 'ev', organization: { id: 'org' }, attendee_count: 0 },
			response: new Response(null, { status: 200 })
		});
	});

	async function flag(locals: { user: object | null; tenant: object | null }): Promise<boolean> {
		const result = await load({
			params: { org_slug: 'o', event_slug: 'e' },
			locals,
			fetch: vi.fn(),
			url: new URL('https://x.example/events/o/e'),
			request: new Request('https://x.example/events/o/e'),
			setHeaders: vi.fn(),
			cookies: { get: () => undefined }
		} as unknown as Parameters<typeof load>[0]);
		return (result as { showPoweredBy: boolean }).showPoweredBy;
	}

	const user = { accessToken: 't' };

	it('is on for a guest, without a permissions request', async () => {
		expect(await flag({ user: null, tenant: null })).toBe(true);
		expect(myPermissions).not.toHaveBeenCalled();
	});

	it('is off on a custom domain', async () => {
		expect(await flag({ user: null, tenant: { id: 'org' } })).toBe(false);
	});

	it('follows the permissions of a signed-in person', async () => {
		myPermissions.mockResolvedValue({ data: { organization_permissions: {} } });
		expect(await flag({ user, tenant: null })).toBe(true);
		myPermissions.mockResolvedValue({ data: { organization_permissions: { x: 'owner' } } });
		expect(await flag({ user, tenant: null })).toBe(false);
	});
});
