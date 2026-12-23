import { describe, it, expect } from 'vitest';
import type { OrganizationPermissionsSchema } from '$lib/api/generated/types.gen';
import { showPoweredBy } from './powered-by';

const permissions = (orgs: Record<string, unknown>) =>
	({ memberships: {}, organization_permissions: orgs }) as unknown as OrganizationPermissionsSchema;
const guest = { onTenantDomain: false, isSignedIn: false, permissions: null };

describe('showPoweredBy', () => {
	it('shows to an anonymous visitor', () => {
		expect(showPoweredBy(guest)).toBe(true);
	});

	it('shows to a signed-in person who organizes nothing', () => {
		expect(showPoweredBy({ ...guest, isSignedIn: true, permissions: permissions({}) })).toBe(true);
	});

	it.each([
		['owner', 'owner'],
		['staff', { create_event: true }]
	])('is hidden from the %s of any organization', (_role, value) => {
		const viewer = { ...guest, isSignedIn: true, permissions: permissions({ other: value }) };
		expect(showPoweredBy(viewer)).toBe(false);
	});

	it('is hidden when a signed-in visitor has no permissions loaded', () => {
		expect(showPoweredBy({ ...guest, isSignedIn: true })).toBe(false);
	});

	it('is hidden on a custom domain', () => {
		expect(showPoweredBy({ ...guest, onTenantDomain: true })).toBe(false);
	});
});
