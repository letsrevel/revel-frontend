import { redirect } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

/**
 * Stripe onboarding sends referrers back here (`?stripe_success=true` or
 * `?stripe_refresh=true`). The settings page is /account/referral, which reads
 * the same query.
 */
export const GET: RequestHandler = ({ url }) => {
	redirect(302, `/account/referral${url.search}`);
};
