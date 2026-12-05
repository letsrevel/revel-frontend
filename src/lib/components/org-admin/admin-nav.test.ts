import { describe, it, expect } from 'vitest';
import { buildAdminNav, allNavItems, isNavItemActive, activeNavHref } from './admin-nav';

const base = {
	orgSlug: 'acme',
	isOwner: false,
	canVerifyMembers: false,
	canManageWebhooks: false,
	billingWarning: false
};
const ids = (o: Partial<typeof base>) =>
	allNavItems(buildAdminNav({ ...base, ...o })).map((i) => i.id);

describe('buildAdminNav', () => {
	it('hides owner-only items from staff', () => {
		const result = ids({});
		for (const id of ['billing', 'financials', 'integrations', 'custom-domain']) {
			expect(result).not.toContain(id);
		}
		expect(result).toContain('events');
	});

	it('shows owner items, including custom domain whatever the platform switch says', () => {
		expect(ids({ isOwner: true })).toEqual(
			expect.arrayContaining(['billing', 'financials', 'integrations', 'custom-domain'])
		);
	});

	it('shows verify members only when allowed', () => {
		expect(ids({})).not.toContain('verify-members');
		expect(ids({ canVerifyMembers: true })).toContain('verify-members');
	});

	it('shows webhooks only when allowed, right after settings', () => {
		expect(ids({})).not.toContain('webhooks');
		expect(ids({ isOwner: true })).not.toContain('webhooks');
		const org = buildAdminNav({ ...base, canManageWebhooks: true }).groups.find(
			(g) => g.id === 'organization'
		);
		expect(org?.items.map((i) => i.id).slice(0, 2)).toEqual(['settings', 'webhooks']);
		expect(org?.items[1].href).toBe('/org/acme/admin/webhooks');
	});

	it('has one Members entry and no separate member register', () => {
		expect(ids({})).toContain('members');
		expect(ids({ canVerifyMembers: true })).not.toContain('member-register');
	});

	it('flags billing with a warning badge only when needed', () => {
		const find = (w: boolean) =>
			allNavItems(buildAdminNav({ ...base, isOwner: true, billingWarning: w })).find(
				(i) => i.id === 'billing'
			);
		expect(find(true)?.badge).toBe('warning');
		expect(find(false)?.badge).toBeUndefined();
	});

	it('groups items in the expected order', () => {
		const nav = buildAdminNav({ ...base, isOwner: true });
		expect(nav.groups.map((g) => g.id)).toEqual(['events', 'people', 'content', 'organization']);
		expect(nav.dashboard.href).toBe('/org/acme/admin');
		expect(nav.groups.find((g) => g.id === 'organization')?.items[0].id).toBe('settings');
	});
});

describe('isNavItemActive', () => {
	it('matches the dashboard exactly', () => {
		expect(isNavItemActive('/org/a/admin', '/org/a/admin')).toBe(true);
		expect(isNavItemActive('/org/a/admin', '/org/a/admin/events')).toBe(false);
	});
	it('matches exact and nested paths, not look-alike prefixes', () => {
		expect(isNavItemActive('/org/a/admin/events', '/org/a/admin/events')).toBe(true);
		expect(isNavItemActive('/org/a/admin/events', '/org/a/admin/events/x/edit')).toBe(true);
		expect(isNavItemActive('/org/a/admin/events', '/org/a/admin/event-series')).toBe(false);
	});
});

describe('activeNavHref', () => {
	it('prefers the most specific item', () => {
		const nav = buildAdminNav({ ...base, canVerifyMembers: true });
		expect(activeNavHref(nav, '/org/acme/admin/members/verify')).toBe(
			'/org/acme/admin/members/verify'
		);
		expect(activeNavHref(nav, '/org/acme/admin/members')).toBe('/org/acme/admin/members');
		expect(activeNavHref(nav, '/org/acme/admin')).toBe('/org/acme/admin');
		expect(activeNavHref(nav, '/elsewhere')).toBeNull();
	});
});
