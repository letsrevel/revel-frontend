import { render, waitFor } from '@testing-library/svelte';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { QueryClient } from '@tanstack/svelte-query';
import QueryClientTestWrapper from '$lib/test-utils/QueryClientTestWrapper.svelte';
import ReferralPage from './+page.svelte';
import { referralstripeConnect } from '$lib/api/generated/sdk.gen';

vi.mock('$lib/api/generated/sdk.gen', async (importOriginal) => ({
	...(await importOriginal<typeof import('$lib/api/generated/sdk.gen')>()),
	referralstripeConnect: vi.fn().mockResolvedValue({ error: { detail: 'no' } }),
	referralstripeVerify: vi.fn().mockResolvedValue({ data: { is_connected: false } }),
	userbillingGetBillingProfile: vi.fn().mockResolvedValue({ data: null })
}));
vi.mock('$app/navigation', () => ({ goto: vi.fn() }));

/** What SvelteKit keeps in the history entry to know the page on Back. */
const kitState = { 'sveltekit:history': 7, 'sveltekit:navigation': 7 };

describe('referral page: return from Stripe', () => {
	beforeEach(() => vi.clearAllMocks());
	afterEach(() => window.history.replaceState(null, '', '/'));

	it.each([
		['stripe_success', 0],
		['stripe_refresh', 1]
	])('removes ?%s from the address and keeps the history state', async (key, restarts) => {
		window.history.replaceState(kitState, '', `/account/referral?${key}=true`);
		render(QueryClientTestWrapper, {
			props: { client: new QueryClient(), component: ReferralPage }
		});

		await waitFor(() => expect(window.location.search).toBe(''));
		expect(window.history.state).toEqual(kitState);
		await waitFor(() => expect(referralstripeConnect).toHaveBeenCalledTimes(restarts));
	});
});
