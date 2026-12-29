import { render, screen, waitFor, within } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClient } from '@tanstack/svelte-query';
import * as m from '$lib/paraglide/messages.js';
import QueryClientTestWrapper from '$lib/test-utils/QueryClientTestWrapper.svelte';
import type { MembershipRecordSchema } from '$lib/api/generated/types.gen';
import { formatDateTime } from '$lib/utils/date';
import { sheetStateFor } from '$lib/member-register/person-target';
import { makeRecord } from './person-fixtures';

vi.mock('$env/dynamic/public', () => ({ env: { PUBLIC_API_URL: '' } }));
vi.mock('$lib/api/client', () => ({ client: {} }));

const api = vi.hoisted(() => ({ list: vi.fn(), get: vi.fn() }));
vi.mock('$lib/member-register/api', async (importOriginal) => ({
	...(await importOriginal<typeof import('$lib/member-register/api')>()),
	listPersonPeriods: api.list,
	getRecord: api.get
}));

import PersonPeriods from './PersonPeriods.svelte';
import PersonSheet from './PersonSheet.svelte';

const day = (id: string, from: string, overrides: Partial<MembershipRecordSchema> = {}) =>
	makeRecord({
		id,
		kind: 'temporary',
		tier_name: 'Day',
		ticket_id: `ticket-${id}`,
		valid_from: from,
		valid_until: from,
		...overrides
	});

const standard = makeRecord({ id: 'std' });
const first = day('d1', '2026-03-01T10:00:00Z');
// The ticket of this one was deleted: no ticket and no event.
const second = day('d2', '2026-03-01T20:00:00Z', { ticket_id: null });

const buttonName = (record: MembershipRecordSchema) =>
	m['checkboxes.answersOpenFor']({ name: `Day, ${formatDateTime(record.valid_from)}` });

const client = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });

function renderPeriods() {
	render(QueryClientTestWrapper, {
		props: {
			client: client(),
			component: PersonPeriods as never,
			componentProps: { record: standard, slug: 'acme', accessToken: 'tok' }
		}
	});
}

describe('PersonPeriods checkbox answers', () => {
	beforeEach(() => {
		document.body.style.pointerEvents = '';
		api.list.mockReset().mockResolvedValue({ results: [standard, first, second] });
		api.get.mockReset().mockResolvedValue({
			accepted_checkboxes: [
				{
					scope: 'tier',
					tier_name: 'Day',
					text: 'Day rule.',
					required: true,
					accepted: true,
					answered_at: '2026-03-01T09:00:00Z'
				}
			]
		});
	});

	it('offers the answers only for the temporary periods, each with its own name', async () => {
		renderPeriods();

		const buttons = await screen.findAllByTestId('person-period-answers');

		expect(screen.getAllByTestId('person-period')).toHaveLength(3);
		expect(buttons).toHaveLength(2);
		expect(screen.getByRole('button', { name: buttonName(first) })).toBeInTheDocument();
		expect(screen.getByRole('button', { name: buttonName(second) })).toBeInTheDocument();
		expect(api.get).not.toHaveBeenCalled();
	});

	it('reads the entry of the period and shows its answers', async () => {
		renderPeriods();

		await userEvent.click(await screen.findByRole('button', { name: buttonName(second) }));

		const dialog = await screen.findByRole('dialog', {
			name: m['checkboxes.answersOpenFor']({ name: 'Ada Rossi' })
		});
		expect(await within(dialog).findByText('Day rule.')).toBeInTheDocument();
		expect(api.get).toHaveBeenCalledExactlyOnceWith('acme', 'tok', 'd2');
	});

	it('opens above the person sheet; Escape closes only the dialog', async () => {
		const onClose = vi.fn();
		const noop = vi.fn();
		render(QueryClientTestWrapper, {
			props: {
				client: client(),
				component: PersonSheet as never,
				componentProps: {
					sheet: sheetStateFor(first),
					rows: [first],
					slug: 'acme',
					accessToken: 'tok',
					tiers: [],
					staffUserIds: new Set<string>(),
					isOwner: false,
					canOpenPayments: false,
					onClose,
					onOpenRecord: noop,
					onEdit: noop,
					onEnd: noop,
					onDelete: noop,
					onInvite: noop,
					onUnlink: noop,
					onOpenPayments: noop
				}
			}
		});
		const user = userEvent.setup();
		const trigger = await screen.findByRole('button', { name: buttonName(first) });
		await user.click(trigger);
		const name = m['checkboxes.answersOpenFor']({ name: 'Ada Rossi' });
		const dialog = await screen.findByRole('dialog', { name });
		await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));

		await user.keyboard('{Escape}');

		await waitFor(() => expect(screen.queryByRole('dialog', { name })).not.toBeInTheDocument());
		expect(onClose).not.toHaveBeenCalled();
		await waitFor(() => expect(trigger).toHaveFocus());
	});
});
