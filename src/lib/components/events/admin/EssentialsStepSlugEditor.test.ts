import { render, screen, waitFor } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { QueryClient } from '@tanstack/svelte-query';
import QueryClientTestWrapper from '$lib/test-utils/QueryClientTestWrapper.svelte';
import EssentialsStepSlugEditor from './EssentialsStepSlugEditor.svelte';

const sdk = vi.hoisted(() => ({
	eventadmincoreEditSlug: vi.fn(),
	eventadmincoreGetEventAdmin: vi.fn()
}));
vi.mock('$lib/api/generated/sdk.gen', () => sdk);
vi.mock('$lib/stores/auth.svelte', () => ({ authStore: { accessToken: 'test-token' } }));

async function editSlug(
	onEtag: (etag: string) => void,
	extra: Record<string, unknown> = {}
): Promise<ReturnType<typeof render>> {
	const view = render(QueryClientTestWrapper, {
		props: {
			client: new QueryClient({ defaultOptions: { mutations: { retry: false } } }),
			component: EssentialsStepSlugEditor,
			componentProps: {
				eventId: 'e1',
				eventSlug: 'party',
				organizationSlug: 'acme',
				onEtag,
				...extra
			}
		}
	});
	const user = userEvent.setup();
	await user.click(screen.getByRole('button', { name: /edit/i }));
	const input = screen.getByRole('textbox');
	await user.clear(input);
	await user.type(input, 'new-party');
	await user.click(screen.getByRole('button', { name: 'Save slug' }));
	return view;
}

const slugSaved = () => ({
	data: { slug: 'new-party' },
	error: undefined,
	response: new Response(null, { status: 200, headers: { ETag: '"v2"' } })
});
const adminGet = (etag: string | null) => ({
	data: { id: 'e1' },
	error: undefined,
	response: new Response(null, { status: 200, headers: etag ? { ETag: etag } : {} })
});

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

describe('EssentialsStepSlugEditor: held ETag check (#1400)', () => {
	beforeEach(() => vi.clearAllMocks());

	it('changes the slug and adopts the new ETag when the event still has the held ETag', async () => {
		sdk.eventadmincoreGetEventAdmin.mockResolvedValue(adminGet('"v1"'));
		sdk.eventadmincoreEditSlug.mockResolvedValue(slugSaved());
		const onEtag = vi.fn();
		await editSlug(onEtag, { heldEtag: '"v1"' });
		await waitFor(() => expect(onEtag).toHaveBeenCalledWith('"v2"'));
		expect(sdk.eventadmincoreGetEventAdmin).toHaveBeenCalledTimes(1);
		expect(sdk.eventadmincoreEditSlug).toHaveBeenCalledTimes(1);
	});

	it('treats a weakened ETag of the same version as unchanged (Cloudflare adds W/)', async () => {
		sdk.eventadmincoreGetEventAdmin.mockResolvedValue(adminGet('W/"v1"'));
		sdk.eventadmincoreEditSlug.mockResolvedValue(slugSaved());
		const onEtag = vi.fn();
		const onConflict = vi.fn();
		await editSlug(onEtag, { heldEtag: '"v1"', onConflict });
		await waitFor(() => expect(onEtag).toHaveBeenCalledWith('"v2"'));
		expect(onConflict).not.toHaveBeenCalled();
	});

	it('does not change the slug and reports a conflict when the event changed elsewhere', async () => {
		sdk.eventadmincoreGetEventAdmin.mockResolvedValue(adminGet('"other"'));
		const onEtag = vi.fn();
		const onConflict = vi.fn();
		await editSlug(onEtag, { heldEtag: '"v1"', onConflict });
		await waitFor(() => expect(onConflict).toHaveBeenCalledTimes(1));
		expect(sdk.eventadmincoreEditSlug).not.toHaveBeenCalled();
		expect(onEtag).not.toHaveBeenCalled();
		expect(screen.queryByRole('alert')).toBeNull();
	});

	it('sends the held ETag as If-Match on the slug change', async () => {
		sdk.eventadmincoreGetEventAdmin.mockResolvedValue(adminGet('W/"v1-gzip"'));
		sdk.eventadmincoreEditSlug.mockResolvedValue(slugSaved());
		await editSlug(vi.fn(), { heldEtag: '"v1"' });
		await waitFor(() => expect(sdk.eventadmincoreEditSlug).toHaveBeenCalledTimes(1));
		expect(sdk.eventadmincoreEditSlug.mock.calls[0][0].headers).toMatchObject({
			'If-Match': '"v1"'
		});
	});

	it('reports a conflict and adopts no ETag when the slug change gets a 412', async () => {
		sdk.eventadmincoreGetEventAdmin.mockResolvedValue(adminGet('"v1"'));
		sdk.eventadmincoreEditSlug.mockResolvedValue({
			data: undefined,
			error: { detail: 'changed' },
			response: new Response(null, { status: 412 })
		});
		const onEtag = vi.fn();
		const onConflict = vi.fn();
		await editSlug(onEtag, { heldEtag: '"v1"', onConflict });
		await waitFor(() => expect(onConflict).toHaveBeenCalledTimes(1));
		expect(onEtag).not.toHaveBeenCalled();
		expect(screen.queryByRole('alert')).toBeNull();
	});

	it('changes the slug but keeps the old ETag when the check fails', async () => {
		sdk.eventadmincoreGetEventAdmin.mockResolvedValue({
			data: undefined,
			error: { detail: 'boom' },
			response: new Response(null, { status: 500 })
		});
		sdk.eventadmincoreEditSlug.mockResolvedValue(slugSaved());
		const onEtag = vi.fn();
		await editSlug(onEtag, { heldEtag: '"v1"' });
		await waitFor(() => expect(sdk.eventadmincoreEditSlug).toHaveBeenCalledTimes(1));
		await waitFor(() => expect(screen.getByText('new-party')).toBeInTheDocument());
		expect(onEtag).not.toHaveBeenCalled();
	});

	it('changes the slug but keeps the old ETag when the check has no ETag', async () => {
		sdk.eventadmincoreGetEventAdmin.mockResolvedValue(adminGet(null));
		sdk.eventadmincoreEditSlug.mockResolvedValue(slugSaved());
		const onEtag = vi.fn();
		await editSlug(onEtag, { heldEtag: '"v1"' });
		await waitFor(() => expect(sdk.eventadmincoreEditSlug).toHaveBeenCalledTimes(1));
		expect(onEtag).not.toHaveBeenCalled();
	});

	it('makes no check without a held ETag', async () => {
		sdk.eventadmincoreEditSlug.mockResolvedValue(slugSaved());
		const onEtag = vi.fn();
		await editSlug(onEtag);
		await waitFor(() => expect(onEtag).toHaveBeenCalledWith('"v2"'));
		expect(sdk.eventadmincoreGetEventAdmin).not.toHaveBeenCalled();
	});
});

describe('EssentialsStepSlugEditor: busy states (#1400)', () => {
	beforeEach(() => vi.clearAllMocks());

	function mountEditor(extra: Record<string, unknown>) {
		return render(QueryClientTestWrapper, {
			props: {
				client: new QueryClient({ defaultOptions: { mutations: { retry: false } } }),
				component: EssentialsStepSlugEditor,
				componentProps: { eventId: 'e1', eventSlug: 'party', organizationSlug: 'acme', ...extra }
			}
		});
	}

	it('cannot start an edit while the editor is disabled', () => {
		mountEditor({ disabled: true });
		expect(screen.getByRole('button', { name: /edit/i })).toBeDisabled();
	});

	it('reports a pending state while the slug change runs', async () => {
		let release!: (v: unknown) => void;
		sdk.eventadmincoreEditSlug.mockReturnValue(new Promise((r) => (release = r)));
		const onPendingChange = vi.fn();
		await editSlug(vi.fn(), { onPendingChange });
		await waitFor(() => expect(onPendingChange).toHaveBeenLastCalledWith(true));
		release(slugSaved());
		await waitFor(() => expect(onPendingChange).toHaveBeenLastCalledWith(false));
	});

	it('stays pending after it unmounts mid-change, until the request ends (tab switch)', async () => {
		let release!: (v: unknown) => void;
		sdk.eventadmincoreEditSlug.mockReturnValue(new Promise((r) => (release = r)));
		const onPendingChange = vi.fn();
		const view = await editSlug(vi.fn(), { onPendingChange });
		await waitFor(() => expect(onPendingChange).toHaveBeenLastCalledWith(true));
		view.unmount();
		expect(onPendingChange).toHaveBeenLastCalledWith(true);
		release(slugSaved());
		await waitFor(() => expect(onPendingChange).toHaveBeenLastCalledWith(false));
	});
});
