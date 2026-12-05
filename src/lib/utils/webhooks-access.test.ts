import { describe, it, expect } from 'vitest';
import { canManageWebhooks } from './webhooks-access';
import type { OrganizationPermissionsSchema } from '$lib/types/auth';

const ORG = 'org-1';
const staff = (grant: boolean): OrganizationPermissionsSchema =>
	({
		organization_permissions: { [ORG]: { default: { manage_webhooks: grant } } }
	}) as unknown as OrganizationPermissionsSchema;
const owner = { organization_permissions: { [ORG]: 'owner' } } as OrganizationPermissionsSchema;
const on = { org_webhooks: true };
const off = { org_webhooks: false };

describe('canManageWebhooks', () => {
	it('lets the owner in when the flag is on', () => {
		expect(canManageWebhooks({ features: on, isOwner: true, permissions: owner, orgId: ORG })).toBe(
			true
		);
	});

	it('lets staff in only with manage_webhooks', () => {
		expect(
			canManageWebhooks({ features: on, isOwner: false, permissions: staff(true), orgId: ORG })
		).toBe(true);
		expect(
			canManageWebhooks({ features: on, isOwner: false, permissions: staff(false), orgId: ORG })
		).toBe(false);
	});

	it('refuses everyone, the owner included, when the flag is off or unknown', () => {
		expect(canManageWebhooks({ features: off, isOwner: true, permissions: owner, orgId: ORG })).toBe(
			false
		);
		expect(
			canManageWebhooks({ features: undefined, isOwner: true, permissions: owner, orgId: ORG })
		).toBe(false);
	});

	it('refuses staff of another organization', () => {
		expect(
			canManageWebhooks({ features: on, isOwner: false, permissions: staff(true), orgId: 'other' })
		).toBe(false);
	});
});
