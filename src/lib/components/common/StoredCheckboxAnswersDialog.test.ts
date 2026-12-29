import { render, screen, within } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClient } from '@tanstack/svelte-query';
import * as m from '$lib/paraglide/messages.js';
import QueryClientTestWrapper from '$lib/test-utils/QueryClientTestWrapper.svelte';
import type { StoredAnswers } from '$lib/utils/stored-checkbox-answers';
import StoredCheckboxAnswersDialog from './StoredCheckboxAnswersDialog.svelte';

const stored: StoredAnswers = {
	answers: [{ scope: 'event', text: 'House rules.', required: true, accepted: true }],
	answeredAt: '2026-12-01T10:00:00Z'
};

function open(load: () => Promise<StoredAnswers>) {
	const onClose = vi.fn();
	render(QueryClientTestWrapper, {
		props: {
			client: new QueryClient({ defaultOptions: { queries: { retry: false } } }),
			component: StoredCheckboxAnswersDialog as never,
			componentProps: { name: 'Alex Doe', queryKey: ['answers', 'a'], load, onClose }
		}
	});
	return { onClose };
}

const dialogName = () => m['checkboxes.answersOpenFor']({ name: 'Alex Doe' });

describe('StoredCheckboxAnswersDialog', () => {
	beforeEach(() => {
		document.body.style.pointerEvents = '';
	});

	it('announces the loading, in a dialog named by the person', async () => {
		open(() => new Promise<StoredAnswers>(() => undefined));

		const dialog = await screen.findByRole('dialog', { name: dialogName() });
		expect(within(dialog).getByRole('status')).toHaveTextContent(m['checkboxes.answersLoading']());
	});

	it('shows an alert when the answers cannot be read', async () => {
		open(() => Promise.reject(new Error('nope')));

		expect(await screen.findByRole('alert')).toHaveTextContent(m['checkboxes.answersError']());
		expect(screen.queryByText(m['checkboxes.answersEmpty']())).not.toBeInTheDocument();
	});

	it('shows the answers in a scroll area that the keyboard reaches', async () => {
		open(() => Promise.resolve(stored));

		expect(await screen.findByText('House rules.')).toBeInTheDocument();
		const area = screen.getByRole('group', { name: m['checkboxes.answersTitle']() });
		expect(area).toHaveAttribute('tabindex', '0');
		expect(area).toHaveClass('overflow-y-auto');
	});

	it('closes on Escape', async () => {
		const { onClose } = open(() => Promise.resolve(stored));
		await screen.findByRole('dialog');

		await userEvent.keyboard('{Escape}');

		expect(onClose).toHaveBeenCalledOnce();
	});
});
