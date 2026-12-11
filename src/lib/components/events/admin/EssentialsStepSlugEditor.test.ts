import { render, screen, fireEvent, waitFor } from '@testing-library/svelte';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { QueryClient } from '@tanstack/svelte-query';
import QueryClientTestWrapper from '$lib/test-utils/QueryClientTestWrapper.svelte';
import EssentialsStepSlugEditor from './EssentialsStepSlugEditor.svelte';

const sdk = vi.hoisted(() => ({ eventadmincoreEditSlug: vi.fn() }));
vi.mock('$lib/api/generated/sdk.gen', () => sdk);
vi.mock('$lib/stores/auth.svelte', () => ({ authStore: { accessToken: 'test-token' } }));

async function editSlug(onEtag: (etag: string) => void): Promise<void> {
	render(QueryClientTestWrapper, {
		props: {
			client: new QueryClient({ defaultOptions: { mutations: { retry: false } } }),
			component: EssentialsStepSlugEditor,
			componentProps: { eventId: 'e1', eventSlug: 'party', organizationSlug: 'acme', onEtag }
		}
	});
	await fireEvent.click(screen.getByRole('button', { name: /edit/i }));
	await fireEvent.input(screen.getByRole('textbox'), { target: { value: 'new-party' } });
	await fireEvent.click(screen.getAllByRole('button')[0]);
}

describe('EssentialsStepSlugEditor: ETag after a slug change (#1400)', () => {
	beforeEach(() => vi.clearAllMocks());

	it('reports the fresh ETag of the slug response', async () => {
		sdk.eventadmincoreEditSlug.mockResolvedValue({
			data: { slug: 'new-party' },
			error: undefined,
			response: new Response(null, { status: 200, headers: { ETag: '"v2"' } })
		});
		const onEtag = vi.fn();
		await editSlug(onEtag);
		await waitFor(() => expect(onEtag).toHaveBeenCalledWith('"v2"'));
	});

	it('reports nothing when the response has no ETag', async () => {
		sdk.eventadmincoreEditSlug.mockResolvedValue({
			data: { slug: 'new-party' },
			error: undefined,
			response: new Response(null, { status: 200 })
		});
		const onEtag = vi.fn();
		await editSlug(onEtag);
		await waitFor(() => expect(sdk.eventadmincoreEditSlug).toHaveBeenCalled());
		expect(onEtag).not.toHaveBeenCalled();
	});
});
