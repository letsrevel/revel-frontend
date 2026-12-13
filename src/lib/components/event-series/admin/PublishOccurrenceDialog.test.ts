import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { QueryClient } from '@tanstack/svelte-query';
import QueryClientTestWrapper from '$lib/test-utils/QueryClientTestWrapper.svelte';
import { invalidate } from '$app/navigation';
import PublishOccurrenceDialog from './PublishOccurrenceDialog.svelte';
import type { EventInListSchema } from '$lib/api/generated/types.gen';

const sdk = vi.hoisted(() => ({ eventadmincoreUpdateEventStatus: vi.fn() }));
vi.mock('$lib/api/generated/sdk.gen', () => sdk);
vi.mock('$lib/queries/event-series', () => ({ invalidateSeries: vi.fn() }));
vi.mock('$app/navigation', () => ({ invalidate: vi.fn() }));
vi.mock('svelte-sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const TOO_LOW = {
	data: undefined,
	error: { code: 'org_visibility_too_low', required_min: 'unlisted', detail: 'Org too hidden' }
};

function mount(onClose = vi.fn()) {
	render(QueryClientTestWrapper, {
		props: {
			client: new QueryClient({ defaultOptions: { mutations: { retry: false } } }),
			component: PublishOccurrenceDialog,
			componentProps: {
				open: true,
				event: { id: 'ev-1', start: '2030-06-01T18:00:00Z' } as EventInListSchema,
				organizationSlug: 'acme',
				seriesId: 'series-1',
				accessToken: 'tok',
				onClose
			}
		}
	});
	return onClose;
}

describe('PublishOccurrenceDialog: organization visibility (#1470)', () => {
	beforeEach(() => vi.clearAllMocks());

	it('asks for a visibility, then retries the publish with the choice', async () => {
		sdk.eventadmincoreUpdateEventStatus
			.mockResolvedValueOnce(TOO_LOW)
			.mockResolvedValueOnce({ data: { id: 'ev-1' }, error: undefined });
		const onClose = mount();
		const user = userEvent.setup();

		await user.click(screen.getByTestId('publish-occurrence-confirm'));
		const prompt = await screen.findByTestId('org-visibility-dialog');
		expect(prompt).toBeInTheDocument();
		await user.click(screen.getByTestId('org-visibility-option-public'));
		await user.click(screen.getByTestId('org-visibility-confirm'));

		await waitFor(() => expect(sdk.eventadmincoreUpdateEventStatus).toHaveBeenCalledTimes(2));
		expect(sdk.eventadmincoreUpdateEventStatus.mock.calls[0][0].body).toBeUndefined();
		expect(sdk.eventadmincoreUpdateEventStatus.mock.calls[1][0].body).toMatchObject({
			org_visibility: 'public'
		});
		await waitFor(() => expect(onClose).toHaveBeenCalled());
		// The organization was widened: the admin layout reloads once, after the dialog closed.
		await waitFor(() => expect(invalidate).toHaveBeenCalledOnce());
		expect(invalidate).toHaveBeenCalledWith('app:org-admin');
	});

	it('does not reload the admin layout when the publish needed no choice', async () => {
		sdk.eventadmincoreUpdateEventStatus.mockResolvedValue({
			data: { id: 'ev-1' },
			error: undefined
		});
		const onClose = mount();
		await userEvent.setup().click(screen.getByTestId('publish-occurrence-confirm'));
		await waitFor(() => expect(onClose).toHaveBeenCalled());
		expect(invalidate).not.toHaveBeenCalled();
	});

	it('stays open and idle, with no error banner, when the prompt is cancelled', async () => {
		sdk.eventadmincoreUpdateEventStatus.mockResolvedValue(TOO_LOW);
		const onClose = mount();
		const user = userEvent.setup();

		await user.click(screen.getByTestId('publish-occurrence-confirm'));
		await screen.findByTestId('org-visibility-dialog');
		await user.keyboard('{Escape}');

		await waitFor(() => expect(screen.queryByTestId('org-visibility-dialog')).toBeNull());
		expect(sdk.eventadmincoreUpdateEventStatus).toHaveBeenCalledTimes(1);
		expect(screen.queryByTestId('publish-occurrence-error')).toBeNull();
		expect(screen.getByTestId('publish-occurrence-dialog')).toBeInTheDocument();
		await waitFor(() => expect(screen.getByTestId('publish-occurrence-confirm')).toBeEnabled());
		expect(screen.queryByTestId('publish-occurrence-error')).toBeNull();
		expect(onClose).not.toHaveBeenCalled();
	});

	it('shows who can change the organization, with no choices and no retry, when the user lacks permission', async () => {
		sdk.eventadmincoreUpdateEventStatus.mockResolvedValue({
			data: undefined,
			error: { ...TOO_LOW.error, can_change_org: false }
		});
		const onClose = mount();
		const user = userEvent.setup();

		await user.click(screen.getByTestId('publish-occurrence-confirm'));
		await screen.findByTestId('org-visibility-close');
		expect(screen.queryAllByRole('radio')).toHaveLength(0);
		await user.click(screen.getByTestId('org-visibility-close'));

		await waitFor(() => expect(screen.queryByTestId('org-visibility-close')).toBeNull());
		expect(sdk.eventadmincoreUpdateEventStatus).toHaveBeenCalledTimes(1);
		expect(screen.queryByTestId('publish-occurrence-error')).toBeNull();
		expect(onClose).not.toHaveBeenCalled();
	});
});
