/**
 * Demo personas, server side. Everything here does nothing unless the backend
 * runs in demo mode.
 */
import { redirect, type Cookies, type Handle } from '@sveltejs/kit';
import {
	PERSONA_CLEARED_COOKIE,
	PERSONA_COOKIE,
	PERSONA_COOKIE_MAX_AGE,
	PERSONA_PARAM,
	parseDemoPersona,
	type DemoPersona
} from '$lib/constants/demo-personas';
import { getDemoMode } from '$lib/server/features';

/**
 * A `?persona=<known key>` landing on a demo stores the persona in a cookie and
 * redirects to the same page without the param, so it never reaches filter URLs
 * and cannot re-apply itself.
 */
export const handlePersona: Handle = async ({ event, resolve }) => {
	const persona = parseDemoPersona(event.url.searchParams.get(PERSONA_PARAM));
	if (
		!persona ||
		event.request.method !== 'GET' ||
		event.isDataRequest ||
		!event.route.id ||
		!(await getDemoMode(event.fetch))
	) {
		return resolve(event);
	}

	event.cookies.set(PERSONA_COOKIE, persona, {
		path: '/',
		httpOnly: true,
		sameSite: 'lax',
		maxAge: PERSONA_COOKIE_MAX_AGE
	});
	event.cookies.delete(PERSONA_CLEARED_COOKIE, { path: '/' });

	const params = new URLSearchParams(event.url.search);
	params.delete(PERSONA_PARAM);
	const query = params.toString();
	// Same origin only: a path that starts with `//` would name another host.
	const path = `/${event.url.pathname.replace(/^[/\\]+/, '')}`;
	redirect(302, query ? `${path}?${query}` : path);
};

/** The visitor's persona, or null outside demo mode. */
export async function getPersona(
	cookies: Cookies,
	fetch: typeof globalThis.fetch
): Promise<DemoPersona | null> {
	const persona = parseDemoPersona(cookies.get(PERSONA_COOKIE));
	if (!persona || !(await getDemoMode(fetch))) return null;
	return persona;
}

/** The persona for the listing pre-filter: null once the visitor cleared it. */
export async function getPersonaFilter(
	cookies: Cookies,
	fetch: typeof globalThis.fetch
): Promise<DemoPersona | null> {
	const persona = await getPersona(cookies, fetch);
	return cookies.get(PERSONA_CLEARED_COOKIE) === persona ? null : persona;
}
