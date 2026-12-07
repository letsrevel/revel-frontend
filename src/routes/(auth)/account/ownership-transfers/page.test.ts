import { render, screen, waitFor, within } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import * as m from '$lib/paraglide/messages.js';
import type { OwnershipTransferSchema } from '$lib/api/generated/types.gen';
import { invalidateAll } from '$app/navigation';
import { applyAction } from '$app/forms';
import Page from './+page.svelte';

type EnhanceResult =
	| { type: 'success'; data?: unknown }
	| { type: 'failure'; data?: { cancelError?: string } }
	| { type: 'redirect'; status: number; location: string };
const holder = vi.hoisted(() => ({
	next: null as unknown,
	// What the enhance mock saw when the form was submitted.
	seen: { action: '', transferId: '' as FormDataEntryValue | null }
}));
vi.mock('$app/forms', () => ({
	applyAction: vi.fn(),
	enhance: (form: HTMLFormElement, submit: () => (o: { result: unknown }) => Promise<void>) => {
		const onSubmit = (e: Event) => {
			e.preventDefault();
			holder.seen = {
				action: form.getAttribute('action') ?? '',
				transferId: new FormData(form).get('transfer_id')
			};
			const done = submit();
			void done?.({ result: holder.next });
		};
		form.addEventListener('submit', onSubmit);
		return { destroy: () => form.removeEventListener('submit', onSubmit) };
	}
}));
vi.mock('$app/navigation', () => ({ invalidateAll: vi.fn() }));

function transfer(over: Partial<OwnershipTransferSchema>): OwnershipTransferSchema {
	return {
		id: 't1',
		organization: { id: 'o1', name: 'Acme Club', slug: 'acme' },
		status: 'accepted',
		recipient_email: 'a@b.c',
		previous_owner_role: 'staff',
		disconnect_integrations: false,
		created_at: '2026-12-01T10:00:00Z',
		completes_at: '2026-12-20T10:00:00Z',
		...over
	} as OwnershipTransferSchema;
}

function renderPage(transfers: OwnershipTransferSchema[], loadError: string | null = null) {
	return render(Page, { props: { data: { transfers, loadError } as never } });
}

beforeEach(() => {
	vi.clearAllMocks();
	holder.next = { type: 'success' } satisfies EnhanceResult;
});

describe('incoming ownership transfers page', () => {
	it('shows the empty state for an empty list', () => {
		renderPage([]);
		expect(screen.getByText(m['ownershipTransfer.incoming.emptyTitle']())).toBeInTheDocument();
	});

	it('shows a mapped error line on a load failure', () => {
		renderPage([], 'Mapped failure text');
		expect(screen.getByRole('alert')).toHaveTextContent('Mapped failure text');
	});

	it('lists an offered transfer with the expiry and the email hint, and no cancel button', () => {
		renderPage([
			transfer({ status: 'offered', expires_at: '2026-12-15T10:00:00Z', completes_at: null })
		]);
		expect(screen.getByText('Acme Club')).toBeInTheDocument();
		expect(screen.getByText(m['ownershipTransfer.incoming.offerInEmail']())).toBeInTheDocument();
		expect(screen.getByTestId('status-badge')).toHaveTextContent(
			m['ownershipTransfer.status.offered']()
		);
		expect(
			screen.queryByRole('button', { name: m['ownershipTransfer.incoming.cancel']() })
		).not.toBeInTheDocument();
	});

	it('shows the completion date for an accepted transfer', () => {
		renderPage([transfer({})]);
		expect(screen.getByText(/The transfer completes on .*2026/)).toBeInTheDocument();
		expect(
			screen.getByRole('button', { name: m['ownershipTransfer.incoming.cancel']() })
		).toBeInTheDocument();
	});

	it('shows the waiting text and no date when completes_at is null', () => {
		renderPage([transfer({ completes_at: null })]);
		expect(screen.getByText(m['ownershipTransfer.legal.waiting']())).toBeInTheDocument();
		expect(screen.queryByText(/completes on/)).not.toBeInTheDocument();
		expect(screen.getByTestId('status-badge')).toHaveTextContent(
			m['ownershipTransfer.status.waiting']()
		);
	});

	it('focuses the cancel result before the list reload settles', async () => {
		// A reload that never settles must not keep the result from being read out.
		vi.mocked(invalidateAll).mockReturnValueOnce(new Promise<void>(() => undefined));
		const user = userEvent.setup();
		renderPage([transfer({})]);
		await user.click(
			screen.getByRole('button', { name: m['ownershipTransfer.incoming.cancel']() })
		);
		const dialog = await screen.findByRole('dialog');
		await user.click(
			within(dialog).getByRole('button', { name: m['ownershipTransfer.incoming.cancelConfirm']() })
		);
		const status = await screen.findByText(
			m['ownershipTransfer.incoming.cancelled']({ organization: 'Acme Club' })
		);
		await waitFor(() => expect(document.activeElement).toBe(status));
	});

	it('cancels after confirming, focuses the result once and refreshes the list', async () => {
		const user = userEvent.setup();
		renderPage([transfer({})]);
		await user.click(
			screen.getByRole('button', { name: m['ownershipTransfer.incoming.cancel']() })
		);
		const dialog = await screen.findByRole('dialog');
		await user.click(
			within(dialog).getByRole('button', { name: m['ownershipTransfer.incoming.cancelConfirm']() })
		);
		const status = await screen.findByText(
			m['ownershipTransfer.incoming.cancelled']({ organization: 'Acme Club' })
		);
		// Focus reads the result; a live region on the same element would read it twice.
		await waitFor(() => expect(document.activeElement).toBe(status));
		expect(status.closest('[aria-live]')).toBeNull();
		expect(status.closest('[role="status"]')).toBeNull();
		expect(invalidateAll).toHaveBeenCalledTimes(1);
	});

	it('shows the mapped error and returns focus to the trigger when the cancel fails', async () => {
		holder.next = { type: 'failure', data: { cancelError: 'Mapped cancel failure' } };
		const user = userEvent.setup();
		renderPage([transfer({})]);
		const trigger = screen.getByRole('button', { name: m['ownershipTransfer.incoming.cancel']() });
		await user.click(trigger);
		const dialog = await screen.findByRole('dialog');
		await user.click(
			within(dialog).getByRole('button', { name: m['ownershipTransfer.incoming.cancelConfirm']() })
		);
		expect(await screen.findByText('Mapped cancel failure')).toBeInTheDocument();
		await waitFor(() => expect(trigger).toHaveFocus());
		expect(invalidateAll).not.toHaveBeenCalled();
	});

	it('cancels the transfer that was clicked, not the first one in the list', async () => {
		const user = userEvent.setup();
		renderPage([
			transfer({ id: 't1', organization: { id: 'o1', name: 'First Club', slug: 'first' } }),
			transfer({ id: 't2', organization: { id: 'o2', name: 'Second Club', slug: 'second' } })
		]);
		const buttons = screen.getAllByRole('button', {
			name: m['ownershipTransfer.incoming.cancel']()
		});
		await user.click(buttons[1]);
		const dialog = await screen.findByRole('dialog');
		await user.click(
			within(dialog).getByRole('button', { name: m['ownershipTransfer.incoming.cancelConfirm']() })
		);
		await screen.findByText(
			m['ownershipTransfer.incoming.cancelled']({ organization: 'Second Club' })
		);
		expect(holder.seen.action).toBe('?/cancel');
		expect(holder.seen.transferId).toBe('t2');
	});

	it('hands a redirect result to applyAction and shows no error', async () => {
		holder.next = { type: 'redirect', status: 303, location: '/login' };
		const user = userEvent.setup();
		renderPage([transfer({})]);
		await user.click(
			screen.getByRole('button', { name: m['ownershipTransfer.incoming.cancel']() })
		);
		const dialog = await screen.findByRole('dialog');
		await user.click(
			within(dialog).getByRole('button', { name: m['ownershipTransfer.incoming.cancelConfirm']() })
		);
		await waitFor(() => expect(applyAction).toHaveBeenCalledWith(holder.next));
		expect(screen.queryByRole('alert')).not.toBeInTheDocument();
		expect(invalidateAll).not.toHaveBeenCalled();
	});
});
