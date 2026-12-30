import { describe, it, expect, vi, beforeEach } from 'vitest';

const setHeaders = vi.hoisted(() => vi.fn());
vi.mock('$lib/api', () => ({
	organizationadmincoreGetOrganization: vi.fn(),
	permissionMyPermissions: vi.fn()
}));
vi.mock('$lib/server/logger', () => ({ log: { error: vi.fn(), warning: vi.fn() } }));
vi.mock('$app/server', () => ({ getRequestEvent: () => ({ setHeaders }) }));

import { organizationadmincoreGetOrganization, permissionMyPermissions } from '$lib/api';
import { log } from '$lib/server/logger';
import { load } from './+layout.server';

const getOrg = vi.mocked(organizationadmincoreGetOrganization);
const getPermissions = vi.mocked(permissionMyPermissions);

type LoadArg = Parameters<typeof load>[0];

const depends = vi.fn();

async function run(orgPermissions: unknown) {
	getOrg.mockResolvedValue({
		data: { id: 'org-1', slug: 'acme' },
		response: { headers: new Headers() }
	} as never);
	getPermissions.mockResolvedValue({
		data: { organization_permissions: { 'org-1': orgPermissions } }
	} as never);
	const event = {
		locals: { user: { accessToken: 'tok' } },
		params: { slug: 'acme' },
		fetch: vi.fn(),
		cookies: { get: vi.fn() },
		depends
	} as unknown as LoadArg;
	return (await load(event)) as { canEditOrganization: boolean; canEditEventSeries: boolean };
}

describe('org admin layout: canEditOrganization', () => {
	beforeEach(() => vi.clearAllMocks());

	it('is true for the owner', async () => {
		expect((await run('owner')).canEditOrganization).toBe(true);
	});

	it('is true for staff with edit_organization', async () => {
		const data = await run({ default: { edit_organization: true } });
		expect(data.canEditOrganization).toBe(true);
		expect(data.canEditEventSeries).toBe(false);
	});

	it('is false for staff without edit_organization', async () => {
		const data = await run({ default: { edit_organization: false, edit_event_series: true } });
		expect(data.canEditOrganization).toBe(false);
		expect(data.canEditEventSeries).toBe(true);
	});
});

describe('org admin layout: dependency key', () => {
	it('declares app:org-admin so a visibility change can reload it', async () => {
		depends.mockClear();
		await run('owner');
		expect(depends).toHaveBeenCalledWith('app:org-admin');
	});
});

describe('org admin layout: failed requests (#1622)', () => {
	const BODY = { detail: 'secret upstream body' };
	const ORG = { data: { id: 'org-1', slug: 'acme' }, response: new Response(null) };
	const PERMISSIONS = { data: { organization_permissions: { 'org-1': 'owner' } } };

	// What the client resolves to: with no answer, no response and an empty error.
	function failed(status: number | undefined, headers?: HeadersInit): never {
		return (
			status === undefined
				? { error: {}, response: undefined }
				: { error: BODY, response: new Response(null, { status, headers }) }
		) as never;
	}

	function thrown(): Promise<{ status: number }> {
		const event = {
			locals: { user: { accessToken: 'tok-secret' } },
			params: { slug: 'acme' },
			fetch: vi.fn(),
			cookies: { get: vi.fn() },
			depends: vi.fn()
		} as unknown as LoadArg;
		return Promise.resolve(load(event)).then(
			() => {
				throw new Error('expected an error');
			},
			(err) => err
		);
	}

	function expectCleanLogs(): void {
		const calls = JSON.stringify([
			...vi.mocked(log.error).mock.calls,
			...vi.mocked(log.warning).mock.calls
		]);
		expect(calls).not.toContain('tok-secret');
		expect(calls).not.toContain('secret upstream body');
	}

	beforeEach(() => {
		vi.clearAllMocks();
		getOrg.mockResolvedValue(ORG as never);
		getPermissions.mockResolvedValue(PERMISSIONS as never);
	});

	const temporary = [
		[undefined, 503],
		[500, 503],
		[503, 503],
		[429, 429]
	] as const;

	it.each(temporary)('organization request: upstream %s gives %i', async (upstream, status) => {
		getOrg.mockResolvedValue(failed(upstream));

		expect((await thrown()).status).toBe(status);
		expect(log.error).toHaveBeenCalledWith('org_admin_organization_unavailable', {
			slug: 'acme',
			upstream_status: upstream
		});
		expect(getPermissions).not.toHaveBeenCalled();
		expectCleanLogs();
	});

	it.each(temporary)('permissions request: upstream %s gives %i', async (upstream, status) => {
		getPermissions.mockResolvedValue(failed(upstream));

		expect((await thrown()).status).toBe(status);
		expect(log.error).toHaveBeenCalledWith('org_admin_permissions_unavailable', {
			slug: 'acme',
			upstream_status: upstream
		});
		expectCleanLogs();
	});

	it('forwards Retry-After on a throttled permissions request', async () => {
		getPermissions.mockResolvedValue(failed(429, { 'retry-after': '30' }));

		await thrown();

		expect(setHeaders).toHaveBeenCalledWith({ 'retry-after': '30' });
	});

	it.each([401, 403, 422])('permissions request: a refusal (%i) gives 403', async (upstream) => {
		getPermissions.mockResolvedValue(failed(upstream));

		expect((await thrown()).status).toBe(403);
		expect(log.warning).toHaveBeenCalledWith('org_admin_permissions_refused', {
			slug: 'acme',
			upstream_status: upstream
		});
		expect(log.error).not.toHaveBeenCalled();
		expectCleanLogs();
	});

	it.each([403, 404])('organization request: a refusal (%i) stays a 404', async (upstream) => {
		getOrg.mockResolvedValue(failed(upstream));

		expect((await thrown()).status).toBe(404);
		expect(log.error).not.toHaveBeenCalled();
	});
});
