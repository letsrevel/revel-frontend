import {
	eventseriesGetEventSeries,
	eventseriesadminUpdateEventSeriesFaq
} from '$lib/api/generated/sdk.gen';
import { ifMatchHeaders, readEtag } from '$lib/components/events/admin/editor/etag';
import { toScopeResult, type ScopeReloadFn, type ScopeSaveFn } from './faq-scope-save';

/** Save and reload callbacks of the series FAQ editor. `token` is read at call time. */
export function seriesFaqApi(
	seriesId: string,
	token: () => string | null | undefined
): { save: ScopeSaveFn; reload: ScopeReloadFn } {
	const auth = () => ({ Authorization: `Bearer ${token()}` });
	return {
		save: async (entries, etag) =>
			toScopeResult(
				await eventseriesadminUpdateEventSeriesFaq({
					path: { series_id: seriesId },
					body: { entries },
					headers: { ...auth(), ...ifMatchHeaders(etag) }
				})
			),
		reload: async () => {
			const res = await eventseriesGetEventSeries({
				path: { series_id: seriesId },
				headers: auth()
			});
			if (!res.data) throw new Error('Failed to reload the series');
			return { entries: res.data.faq ?? [], etag: readEtag(res) };
		}
	};
}
