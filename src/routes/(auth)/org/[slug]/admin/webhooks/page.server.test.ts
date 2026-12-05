import { describe, it, expect } from 'vitest';
import { load as listLoad } from './+page.server';
import { load as newLoad } from './new/+page.server';
import { load as editLoad } from './[id]/+page.server';

const ORG = 'org-1';
const staffWith = (grant: boolean) => ({
	organization_permissions: { [ORG]: { default: { manage_webhooks: grant } } }
});

function parent(over: { flag?: boolean | undefined; isOwner?: boolean; permissions?: unknown }) {
	return async () => ({
		features: over.flag === undefined ? {} : { org_webhooks: over.flag },
		isOwner: over.isOwner ?? false,
		permissions: over.permissions ?? null,
		organization: { id: ORG }
	});
}

type AnyLoad = (e: never) => Promise<unknown> | unknown;
const loaders: Array<[string, AnyLoad]> = [
	['list', listLoad as unknown as AnyLoad],
	['new', newLoad as unknown as AnyLoad],
	['edit', editLoad as unknown as AnyLoad]
];

describe.each(loaders)('webhooks %s page gate', (_name, load) => {
	const run = (p: ReturnType<typeof parent>) =>
		Promise.resolve(load({ parent: p, params: { id: 'd1' } } as never));

	it('404s when the platform flag is off, even for the owner', async () => {
		await expect(run(parent({ flag: false, isOwner: true }))).rejects.toMatchObject({
			status: 404
		});
	});

	it('404s when the flag is missing (fail closed)', async () => {
		await expect(run(parent({ flag: undefined, isOwner: true }))).rejects.toMatchObject({
			status: 404
		});
	});

	it('403s staff without the permission', async () => {
		await expect(run(parent({ flag: true, permissions: staffWith(false) }))).rejects.toMatchObject({
			status: 403
		});
	});

	it('403s a user with no permissions at all', async () => {
		await expect(run(parent({ flag: true }))).rejects.toMatchObject({ status: 403 });
	});

	it('lets staff with the permission in', async () => {
		await expect(run(parent({ flag: true, permissions: staffWith(true) }))).resolves.not.toThrow();
	});

	it('lets the owner in', async () => {
		await expect(run(parent({ flag: true, isOwner: true }))).resolves.not.toThrow();
	});
});

describe('edit page loader', () => {
	it('returns only the id from the URL', async () => {
		const out = await editLoad({
			parent: parent({ flag: true, isOwner: true }),
			params: { id: 'd1' }
		} as never);
		expect(out).toEqual({ destinationId: 'd1' });
	});
});
