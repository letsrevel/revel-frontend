import { requireWebhooksAccess } from '../gate';
import type { PageServerLoad } from './$types';

// Gate only. The page fetches destinations on the client with the user's token.
export const load: PageServerLoad = async ({ parent }) => {
	await requireWebhooksAccess(parent);
};
