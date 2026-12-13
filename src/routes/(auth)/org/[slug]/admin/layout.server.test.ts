import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('$lib/api', () => ({
	organizationadmincoreGetOrganization: vi.fn(),
	permissionMyPermissions: vi.fn()
}));
vi.mock('$lib/server/logger', () => ({ log: { error: vi.fn() } }));

import { organizationadmincoreGetOrganization, permissionMyPermissions } from '$lib/api';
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
