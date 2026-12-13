import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { QueryClient } from '@tanstack/svelte-query';
import QueryClientTestWrapper from '$lib/test-utils/QueryClientTestWrapper.svelte';
import { invalidate } from '$app/navigation';
import GenerateNowButton from './GenerateNowButton.svelte';
import type { EventSeriesRecurrenceDetailSchema } from '$lib/api/generated/types.gen';

const sdk = vi.hoisted(() => ({ organizationadminrecurringeventsGenerateEvents: vi.fn() }));
vi.mock('$lib/api/generated/sdk.gen', () => sdk);
vi.mock('$lib/queries/event-series', () => ({ invalidateSeries: vi.fn() }));
vi.mock('$app/navigation', () => ({ invalidate: vi.fn() }));
vi.mock('svelte-sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));

const TOO_LOW = {
	data: undefined,
	error: { code: 'org_visibility_too_low', required_min: 'unlisted' }
};
const generate = sdk.organizationadminrecurringeventsGenerateEvents;

function mount(onClose = vi.fn()) {
	render(QueryClientTestWrapper, {
		props: {
			client: new QueryClient({ defaultOptions: { mutations: { retry: false } } }),
			component: GenerateNowButton,
			componentProps: {
				open: true,
				series: { id: 'series-1', generation_window_weeks: 8 } as EventSeriesRecurrenceDetailSchema,
				organizationSlug: 'acme',
				accessToken: 'tok',
				onClose
			}
		}
	});
	return onClose;
}

describe('GenerateNowButton: organization visibility (#1470)', () => {
	beforeEach(() => vi.clearAllMocks());

	it('asks, then retries the request with the chosen visibility', async () => {
		generate.mockResolvedValueOnce(TOO_LOW).mockResolvedValueOnce({ data: [], error: undefined });
		const onClose = mount();
		const user = userEvent.setup();
		await user.click(screen.getByTestId('generate-now-submit'));
		await screen.findByTestId('org-visibility-dialog');
		await user.click(screen.getByTestId('org-visibility-option-public'));
		await user.click(screen.getByTestId('org-visibility-confirm'));
		await waitFor(() => expect(generate).toHaveBeenCalledTimes(2));
		expect(generate.mock.calls[1][0].body).toEqual({ org_visibility: 'public' });
		await waitFor(() => expect(onClose).toHaveBeenCalled());
		await waitFor(() => expect(invalidate).toHaveBeenCalledOnce());
		expect(invalidate).toHaveBeenCalledWith('app:org-admin');
	});

	it('does not reload the admin layout when no choice was needed', async () => {
		generate.mockResolvedValue({ data: [], error: undefined });
		const onClose = mount();
		await userEvent.setup().click(screen.getByTestId('generate-now-submit'));
		await waitFor(() => expect(onClose).toHaveBeenCalled());
		expect(invalidate).not.toHaveBeenCalled();
	});

	it('stays open with no error banner when the prompt is cancelled', async () => {
		generate.mockResolvedValue(TOO_LOW);
		const onClose = mount();
		const user = userEvent.setup();
		await user.click(screen.getByTestId('generate-now-submit'));
		await screen.findByTestId('org-visibility-dialog');
		await user.keyboard('{Escape}');
		await waitFor(() => expect(screen.queryByTestId('org-visibility-dialog')).toBeNull());
		await waitFor(() => expect(screen.getByTestId('generate-now-submit')).toBeEnabled());
		expect(generate).toHaveBeenCalledTimes(1);
		expect(screen.queryByTestId('generate-now-error')).toBeNull();
		expect(onClose).not.toHaveBeenCalled();
	});
});
