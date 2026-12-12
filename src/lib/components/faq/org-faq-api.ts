import {
	organizationadmincoreGetOrganization,
	organizationadmincoreUpdateOrganizationFaq
} from '$lib/api/generated/sdk.gen';
import { ifMatchHeaders, readEtag } from '$lib/components/events/admin/editor/etag';
import { toScopeResult, type ScopeReloadFn, type ScopeSaveFn } from './faq-scope-save';

/** Save and reload callbacks of the organization FAQ editor. `token` is read at call time. */
export function orgFaqApi(
	slug: string,
	token: () => string | null | undefined
): { save: ScopeSaveFn; reload: ScopeReloadFn } {
	const auth = () => ({ Authorization: `Bearer ${token()}` });
	return {
		save: async (entries, etag) =>
			toScopeResult(
				await organizationadmincoreUpdateOrganizationFaq({
					path: { slug },
					body: { entries },
					headers: { ...auth(), ...ifMatchHeaders(etag) }
				})
			),
		reload: async () => {
			const res = await organizationadmincoreGetOrganization({
				path: { slug },
				headers: auth()
			});
			if (!res.data) throw new Error('Failed to reload the organization');
			return { entries: res.data.faq ?? [], etag: readEtag(res) };
		}
	};
}
