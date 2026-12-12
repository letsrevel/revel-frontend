import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('$lib/api/generated/sdk.gen', () => ({
	apiApiVersion: vi.fn()
}));

import { apiApiVersion } from '$lib/api/generated/sdk.gen';
import {
	getFeatures,
	getDemoMode,
	getSsoProviders,
	getDemoBookingUrl,
	getSupportEmail,
	getTurnstileSiteKey,
	__resetFeaturesCache
} from './features';
import { DEFAULT_FEATURES } from '$lib/utils/features';

const mockedApiApiVersion = vi.mocked(apiApiVersion);
const fakeFetch = vi.fn() as unknown as typeof globalThis.fetch;

beforeEach(() => {
	__resetFeaturesCache();
	mockedApiApiVersion.mockReset();
});

describe('getFeatures', () => {
	it('resolves features from the /version payload', async () => {
		mockedApiApiVersion.mockResolvedValue({
			data: {
				version: '1.0.0',
				features: {
					organization_creation: false,
					telegram: true,
					llm_evaluation: true
				}
			},
			error: undefined
		} as never);

		const result = await getFeatures(fakeFetch);
		expect(result.organization_creation).toBe(false);
		expect(result.telegram).toBe(true);
	});

	it('returns fail-open defaults when the call throws', async () => {
		mockedApiApiVersion.mockRejectedValue(new Error('network'));
		const result = await getFeatures(fakeFetch);
		expect(result).toEqual(DEFAULT_FEATURES);
	});

	it('returns fail-open defaults when the response carries an error', async () => {
		mockedApiApiVersion.mockResolvedValue({ data: undefined, error: { status: 500 } } as never);
		const result = await getFeatures(fakeFetch);
		expect(result).toEqual(DEFAULT_FEATURES);
	});

	it('caches the result (one upstream call for two invocations)', async () => {
		mockedApiApiVersion.mockResolvedValue({
			data: { version: '1.0.0', features: DEFAULT_FEATURES },
			error: undefined
		} as never);

		await getFeatures(fakeFetch);
		await getFeatures(fakeFetch);
		expect(mockedApiApiVersion).toHaveBeenCalledTimes(1);
	});
});

describe('getDemoMode', () => {
	it('resolves demo from the /version payload', async () => {
		mockedApiApiVersion.mockResolvedValue({
			data: { version: '1.0.0', demo: true, features: DEFAULT_FEATURES },
			error: undefined
		} as never);

		expect(await getDemoMode(fakeFetch)).toBe(true);
	});

	it('defaults to false when /version omits demo', async () => {
		mockedApiApiVersion.mockResolvedValue({
			data: { version: '1.0.0', features: DEFAULT_FEATURES },
			error: undefined
		} as never);

		expect(await getDemoMode(fakeFetch)).toBe(false);
	});

	it('defaults to false when the call fails', async () => {
		mockedApiApiVersion.mockRejectedValue(new Error('network'));
		expect(await getDemoMode(fakeFetch)).toBe(false);
	});

	it('shares the cache with getFeatures (one upstream call total)', async () => {
		mockedApiApiVersion.mockResolvedValue({
			data: { version: '1.0.0', demo: true, features: DEFAULT_FEATURES },
			error: undefined
		} as never);

		await getFeatures(fakeFetch);
		expect(await getDemoMode(fakeFetch)).toBe(true);
		expect(mockedApiApiVersion).toHaveBeenCalledTimes(1);
	});
});

describe('getSsoProviders', () => {
	it('returns the providers from the /version payload', async () => {
		mockedApiApiVersion.mockResolvedValue({
			data: {
				version: '1.0.0',
				features: DEFAULT_FEATURES,
				sso_providers: [{ key: 'google', name: 'Google' }]
			},
			error: undefined
		} as never);

		expect(await getSsoProviders(fakeFetch)).toEqual([{ key: 'google', name: 'Google' }]);
	});

	it('fails CLOSED to [] when the call throws', async () => {
		mockedApiApiVersion.mockRejectedValue(new Error('boom'));
		expect(await getSsoProviders(fakeFetch)).toEqual([]);
	});

	it('fails CLOSED to [] when sso_providers is absent from the payload', async () => {
		mockedApiApiVersion.mockResolvedValue({
			data: { version: '1.0.0', features: DEFAULT_FEATURES },
			error: undefined
		} as never);
		expect(await getSsoProviders(fakeFetch)).toEqual([]);
	});

	it('drops malformed provider entries but keeps valid ones', async () => {
		mockedApiApiVersion.mockResolvedValue({
			data: {
				version: '1.0.0',
				features: DEFAULT_FEATURES,
				sso_providers: [
					{ key: 'google', name: 'Google' },
					{ key: '', name: 'empty key' },
					{ name: 'no key at all' },
					{ key: 'empty-name', name: '' },
					{ key: 'no-name-at-all' },
					'not-an-object'
				]
			},
			error: undefined
		} as never);

		expect(await getSsoProviders(fakeFetch)).toEqual([{ key: 'google', name: 'Google' }]);
	});

	it('fails CLOSED to [] when sso_providers is not an array', async () => {
		mockedApiApiVersion.mockResolvedValue({
			data: { version: '1.0.0', features: DEFAULT_FEATURES, sso_providers: 'garbage' },
			error: undefined
		} as never);

		expect(await getSsoProviders(fakeFetch)).toEqual([]);
	});

	it('shares the cache with getFeatures (one upstream call total)', async () => {
		mockedApiApiVersion.mockResolvedValue({
			data: { version: '1.0.0', features: DEFAULT_FEATURES, sso_providers: [] },
			error: undefined
		} as never);
		await getFeatures(fakeFetch);
		await getSsoProviders(fakeFetch);
		expect(mockedApiApiVersion).toHaveBeenCalledTimes(1);
	});
});

describe('getDemoBookingUrl', () => {
	it('returns the URL from the /version payload', async () => {
		mockedApiApiVersion.mockResolvedValue({
			data: {
				version: '1.0.0',
				features: DEFAULT_FEATURES,
				demo_booking_url: 'https://cal.example.com/revel'
			},
			error: undefined
		} as never);

		expect(await getDemoBookingUrl(fakeFetch)).toBe('https://cal.example.com/revel');
	});

	it('fails CLOSED to null when the call throws', async () => {
		mockedApiApiVersion.mockRejectedValue(new Error('network'));
		expect(await getDemoBookingUrl(fakeFetch)).toBeNull();
	});

	it('fails CLOSED to null when the field is absent or null', async () => {
		mockedApiApiVersion.mockResolvedValue({
			data: { version: '1.0.0', features: DEFAULT_FEATURES, demo_booking_url: null },
			error: undefined
		} as never);

		expect(await getDemoBookingUrl(fakeFetch)).toBeNull();
	});

	it('rejects non-http(s) values (a link href must never be javascript:)', async () => {
		mockedApiApiVersion.mockResolvedValue({
			data: {
				version: '1.0.0',
				features: DEFAULT_FEATURES,
				demo_booking_url: 'javascript:alert(1)'
			},
			error: undefined
		} as never);

		expect(await getDemoBookingUrl(fakeFetch)).toBeNull();
	});

	it('shares the cache with getFeatures (one upstream call total)', async () => {
		mockedApiApiVersion.mockResolvedValue({
			data: { version: '1.0.0', features: DEFAULT_FEATURES, demo_booking_url: null },
			error: undefined
		} as never);
		await getFeatures(fakeFetch);
		await getDemoBookingUrl(fakeFetch);
		expect(mockedApiApiVersion).toHaveBeenCalledTimes(1);
	});
});

describe('getSupportEmail', () => {
	it('returns the address from the /version payload', async () => {
		mockedApiApiVersion.mockResolvedValue({
			data: { version: '1.0.0', features: DEFAULT_FEATURES, support_email: 'help@example.com' },
			error: undefined
		} as never);
		expect(await getSupportEmail(fakeFetch)).toBe('help@example.com');
	});

	it('fails CLOSED to null when the call throws', async () => {
		mockedApiApiVersion.mockRejectedValue(new Error('network'));
		expect(await getSupportEmail(fakeFetch)).toBeNull();
	});

	it('fails CLOSED to null when the field is absent or null', async () => {
		mockedApiApiVersion.mockResolvedValue({
			data: { version: '1.0.0', features: DEFAULT_FEATURES, support_email: null },
			error: undefined
		} as never);
		expect(await getSupportEmail(fakeFetch)).toBeNull();
	});

	it('rejects values that are not a plain address (they feed a mailto: href)', async () => {
		mockedApiApiVersion.mockResolvedValue({
			data: {
				version: '1.0.0',
				features: DEFAULT_FEATURES,
				support_email: 'help@example.com?bcc=evil@example.com'
			},
			error: undefined
		} as never);
		expect(await getSupportEmail(fakeFetch)).toBeNull();
	});

	it.each(['a@b.co,c.d', 'a@b.co;c@d.co', 'a@b.co#frag', 'a@b.co&cc=x.y', 'a@b.co/path'])(
		'rejects %s',
		async (value) => {
			mockedApiApiVersion.mockResolvedValue({
				data: { version: '1.0.0', features: DEFAULT_FEATURES, support_email: value },
				error: undefined
			} as never);
			expect(await getSupportEmail(fakeFetch)).toBeNull();
		}
	);
});

describe('getTurnstileSiteKey', () => {
	it('returns the site key from the /version payload', async () => {
		mockedApiApiVersion.mockResolvedValue({
			data: { version: '1.0.0', features: DEFAULT_FEATURES, turnstile_site_key: '0x4AAAAAAA' },
			error: undefined
		} as never);
		expect(await getTurnstileSiteKey(fakeFetch)).toBe('0x4AAAAAAA');
	});

	it('re-reads a null key after the short TTL so a newly enabled key shows up', async () => {
		vi.useFakeTimers();
		try {
			mockedApiApiVersion.mockResolvedValueOnce({
				data: { version: '1.0.0', features: DEFAULT_FEATURES, turnstile_site_key: null },
				error: undefined
			} as never);
			mockedApiApiVersion.mockResolvedValueOnce({
				data: { version: '1.0.0', features: DEFAULT_FEATURES, turnstile_site_key: '1x00000AA' },
				error: undefined
			} as never);
			expect(await getTurnstileSiteKey(fakeFetch)).toBeNull();
			vi.advanceTimersByTime(6_000);
			expect(await getTurnstileSiteKey(fakeFetch)).toBe('1x00000AA');
			expect(mockedApiApiVersion).toHaveBeenCalledTimes(2);
		} finally {
			vi.useRealTimers();
		}
	});

	it('keeps a non-null key cached for the full TTL', async () => {
		vi.useFakeTimers();
		try {
			mockedApiApiVersion.mockResolvedValue({
				data: { version: '1.0.0', features: DEFAULT_FEATURES, turnstile_site_key: '1x00000AA' },
				error: undefined
			} as never);
			await getTurnstileSiteKey(fakeFetch);
			vi.advanceTimersByTime(60_000);
			await getTurnstileSiteKey(fakeFetch);
			expect(mockedApiApiVersion).toHaveBeenCalledTimes(1);
		} finally {
			vi.useRealTimers();
		}
	});

	it('is null when the backend has Turnstile disabled', async () => {
		mockedApiApiVersion.mockResolvedValue({
			data: { version: '1.0.0', features: DEFAULT_FEATURES, turnstile_site_key: null },
			error: undefined
		} as never);
		expect(await getTurnstileSiteKey(fakeFetch)).toBeNull();
	});

	it('is null when the field is absent or not a non-empty string', async () => {
		mockedApiApiVersion.mockResolvedValue({
			data: { version: '1.0.0', features: DEFAULT_FEATURES, turnstile_site_key: '' },
			error: undefined
		} as never);
		expect(await getTurnstileSiteKey(fakeFetch)).toBeNull();
	});

	it('is null for a whitespace-only key', async () => {
		mockedApiApiVersion.mockResolvedValue({
			data: { version: '1.0.0', features: DEFAULT_FEATURES, turnstile_site_key: '   ' },
			error: undefined
		} as never);
		expect(await getTurnstileSiteKey(fakeFetch)).toBeNull();
	});

	it('is null when the call throws', async () => {
		mockedApiApiVersion.mockRejectedValue(new Error('boom'));
		expect(await getTurnstileSiteKey(fakeFetch)).toBeNull();
	});
});
