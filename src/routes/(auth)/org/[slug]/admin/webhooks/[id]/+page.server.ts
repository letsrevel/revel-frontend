import { requireWebhooksAccess } from '../gate';
import type { PageServerLoad } from './$types';

// Gate only. The page fetches the destination on the client with the user's token;
// the only value returned is the id from the URL.
export const load: PageServerLoad = async ({ parent, params }) => {
	await requireWebhooksAccess(parent);
	return { destinationId: params.id };
};
