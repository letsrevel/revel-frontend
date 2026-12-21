import { describe, it, expect, vi, beforeEach } from 'vitest';
import { isRedirect, type Redirect } from '@sveltejs/kit';

vi.mock('$lib/server/features', () => ({ getDemoMode: vi.fn() }));

import { getDemoMode } from '$lib/server/features';
import { getPersona, getPersonaFilter, handlePersona } from './persona';

const demo = vi.mocked(getDemoMode);
const set = vi.fn();
const remove = vi.fn();
const resolve = vi.fn(async () => new Response('page'));

interface Options {
	method?: string;
	isDataRequest?: boolean;
	routeId?: string | null;
}

async function run(path: string, options: Options = {}): Promise<Redirect | null> {
	const { method = 'GET', isDataRequest = false, routeId = '/(public)' } = options;
	const url = new URL(`https://demo.example.test${path}`);
	const event = {
		url,
		request: new Request(url, { method }),
		isDataRequest,
		route: { id: routeId },
		fetch: vi.fn(),
		cookies: { set, delete: remove }
	};
	try {
		await handlePersona({ event, resolve } as never);
		return null;
	} catch (error) {
		if (isRedirect(error)) return error;
		throw error;
	}
}

beforeEach(() => {
	vi.clearAllMocks();
	demo.mockResolvedValue(true);
});

describe('handlePersona', () => {
	it('stores the persona and redirects without the param', async () => {
		const result = await run('/?persona=larp&utm_source=mail');
		expect(result?.location).toBe('/?utm_source=mail');
		expect(set).toHaveBeenCalledWith(
			'demo_persona',
			'larp',
			expect.objectContaining({ path: '/', httpOnly: true, sameSite: 'lax' })
		);
		expect(remove).toHaveBeenCalledWith('demo_persona_cleared', { path: '/' });
		expect(resolve).not.toHaveBeenCalled();
	});

	it.each(['//evil.example', '///evil.example/x'])(
		'never redirects to another host (%s)',
		async (path) => {
			const result = await run(`${path}?persona=larp`);
			expect(result?.location).toMatch(/^\/(?![/\\])/);
		}
	);

	it('does nothing outside demo mode', async () => {
		demo.mockResolvedValue(false);
		expect(await run('/events?persona=larp')).toBeNull();
		expect(set).not.toHaveBeenCalled();
		expect(resolve).toHaveBeenCalled();
	});

	it('ignores an unknown key without asking for the demo mode', async () => {
		expect(await run('/?persona=pirates')).toBeNull();
		expect(set).not.toHaveBeenCalled();
		expect(demo).not.toHaveBeenCalled();
	});

	it.each<[string, Options]>([
		['a POST', { method: 'POST' }],
		['a data request', { isDataRequest: true }],
		['a path with no route', { routeId: null }]
	])('leaves %s alone', async (_label, options) => {
		expect(await run('/?persona=larp', options)).toBeNull();
		expect(set).not.toHaveBeenCalled();
	});
});

describe('getPersona / getPersonaFilter', () => {
	const jar = (values: Record<string, string>) => ({ get: (key: string) => values[key] }) as never;

	it('keeps the persona for login after the filter was cleared', async () => {
		const cookies = jar({ demo_persona: 'tantra', demo_persona_cleared: 'tantra' });
		expect(await getPersona(cookies, fetch)).toBe('tantra');
		expect(await getPersonaFilter(cookies, fetch)).toBeNull();
	});

	it('is null outside demo mode', async () => {
		demo.mockResolvedValue(false);
		expect(await getPersona(jar({ demo_persona: 'tantra' }), fetch)).toBeNull();
	});
});
