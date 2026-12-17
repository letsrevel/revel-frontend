import { describe, it, expect, vi, beforeEach } from 'vitest';

const sdk = vi.hoisted(() => ({
	eventpublicdiscoveryGetEventTokenDetails: vi.fn(),
	eventpublicdetailsGetEvent: vi.fn()
}));
vi.mock('$lib/api/generated/sdk.gen', () => sdk);
vi.mock('$app/server', () => ({ getRequestEvent: vi.fn() }));

import { load } from './+page.server';

function args(search: string) {
	return {
		params: { token_id: 'tok1' },
		url: new URL(`http://localhost/join/event/tok1${search}`),
		fetch: vi.fn()
	} as unknown as Parameters<typeof load>[0];
}

async function thrown(search: string): Promise<{ status: number; location?: string }> {
	try {
		await load(args(search));
	} catch (err) {
		return err as { status: number; location?: string };
	}
	throw new Error('load() did not throw');
}

describe('join/event load, unknown token', () => {
	beforeEach(() => {
		sdk.eventpublicdiscoveryGetEventTokenDetails.mockReset();
		sdk.eventpublicdiscoveryGetEventTokenDetails.mockResolvedValue({
			error: { detail: 'Not found' },
			data: undefined,
			response: { status: 404 }
		});
	});

	it('sends the user to a safe returnUrl instead of a 404', async () => {
		const err = await thrown(`?returnUrl=${encodeURIComponent('/org/acme?ot=x')}`);
		expect(err.status).toBe(303);
		expect(err.location).toBe('/org/acme?ot=x');
	});

	it.each(['//evil.example', 'https://evil.example', ''])(
		'still answers 404 for returnUrl %j',
		async (raw) => {
			const err = await thrown(raw ? `?returnUrl=${encodeURIComponent(raw)}` : '');
			expect(err.status).toBe(404);
		}
	);

	it('keeps a transient upstream failure as 503, even with a returnUrl', async () => {
		sdk.eventpublicdiscoveryGetEventTokenDetails.mockResolvedValue({
			error: { detail: 'x' },
			data: undefined,
			response: { status: 503, headers: new Headers() }
		});
		const err = await thrown(`?returnUrl=${encodeURIComponent('/org/acme')}`);
		expect(err.status).toBe(503);
	});
});
