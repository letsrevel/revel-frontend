import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/svelte';
import MyTicket from './MyTicket.svelte';
import MyTicketModal from './MyTicketModal.svelte';
import QueryClientTestWrapper from '$lib/test-utils/QueryClientTestWrapper.svelte';
import { QueryClient } from '@tanstack/svelte-query';
import type { UserTicketSchema } from '$lib/api/generated/types.gen';

vi.mock('$lib/stores/auth.svelte', () => ({ authStore: { accessToken: 'tok' } }));
vi.mock('qrcode', () => ({
	default: { toDataURL: vi.fn().mockResolvedValue('data:image/png;base64,x') }
}));

function ticket(overrides: Record<string, unknown> = {}): UserTicketSchema {
	return {
		id: 't1',
		status: 'active',
		created_at: '2026-12-01T10:00:00Z',
		group_size: null,
		group_members: [],
		tier: { id: 'tier-1', name: 'Group', payment_method: 'free' },
		...overrides
	} as unknown as UserTicketSchema;
}

const group = { group_size: 3, group_members: [{ id: 'm1', guest_name: 'Bea' }] };

function expectGroup() {
	expect(screen.getByTestId('group-ticket-badge')).toHaveTextContent('Group ticket, admits 3');
	expect(screen.getByTestId('group-ticket-members')).toHaveTextContent('With Bea');
}

function expectSingle() {
	expect(screen.queryByTestId('group-ticket-badge')).not.toBeInTheDocument();
	expect(screen.queryByTestId('group-ticket-members')).not.toBeInTheDocument();
}

describe('MyTicket group ticket (#1770)', () => {
	const render1 = (t: UserTicketSchema) =>
		render(MyTicket, { props: { ticket: t as never, eventName: 'Party' } });

	it('shows the badge and the other names for a group ticket', () => {
		render1(ticket(group));
		expectGroup();
	});

	it('shows neither for a single ticket', () => {
		render1(ticket());
		expectSingle();
	});
});

describe('MyTicketModal group ticket (#1770)', () => {
	const renderModal = (t: UserTicketSchema) =>
		render(QueryClientTestWrapper, {
			props: {
				client: new QueryClient({ defaultOptions: { queries: { retry: false } } }),
				component: MyTicketModal,
				componentProps: { open: true, tickets: t, eventName: 'Party' }
			}
		});

	it('shows the badge and the other names for a group ticket', () => {
		renderModal(ticket(group));
		expectGroup();
	});

	it('shows neither for a single ticket', () => {
		renderModal(ticket());
		expectSingle();
	});
});
