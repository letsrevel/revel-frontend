import { render, screen, waitFor, within } from '@testing-library/svelte';
import { userEvent } from '@testing-library/user-event';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { QueryClient } from '@tanstack/svelte-query';
import RenameTicketHolderDialog from './RenameTicketHolderDialog.svelte';
import QueryClientTestWrapper from '$lib/test-utils/QueryClientTestWrapper.svelte';
import * as m from '$lib/paraglide/messages.js';

const dashboardUpdateTicketGuestName = vi.hoisted(() => vi.fn());
const eventadminticketsUpdateTicketGuestName = vi.hoisted(() => vi.fn());
vi.mock('$lib/api', () => ({
	dashboardUpdateTicketGuestName,
	eventadminticketsUpdateTicketGuestName
}));

function renderDialog(props: Record<string, unknown> = {}) {
	const onClose = vi.fn();
	const onRenamed = vi.fn();
	const queryClient = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
	render(QueryClientTestWrapper, {
		props: {
			client: queryClient,
			component: RenameTicketHolderDialog,
			componentProps: {
				open: true,
				ticketId: 'tick-1',
				eventId: null,
				currentName: 'Old Name',
				accessToken: 'tok',
				onClose,
				onRenamed,
				...props
			}
		}
	});
	return { onClose, onRenamed };
}

describe('RenameTicketHolderDialog', () => {
	beforeEach(() => {
		vi.clearAllMocks();
	});

	it('prefills the current holder name', () => {
		renderDialog();
		expect(screen.getByRole('textbox')).toHaveValue('Old Name');
	});

	it('submits the trimmed name to the dashboard endpoint and reports success', async () => {
		const user = userEvent.setup();
		dashboardUpdateTicketGuestName.mockResolvedValue({ data: { id: 'tick-1' }, error: undefined });
		const { onRenamed } = renderDialog();
		const input = screen.getByRole('textbox');
		await user.clear(input);
		await user.type(input, '  New Holder  ');
		await user.click(screen.getByRole('button', { name: 'Save' }));
		await waitFor(() => expect(onRenamed).toHaveBeenCalled());
		expect(dashboardUpdateTicketGuestName).toHaveBeenCalledWith(
			expect.objectContaining({
				path: { ticket_id: 'tick-1' },
				body: { guest_name: 'New Holder' }
			})
		);
		expect(eventadminticketsUpdateTicketGuestName).not.toHaveBeenCalled();
	});

	it('uses the event-admin endpoint when an eventId is given', async () => {
		const user = userEvent.setup();
		eventadminticketsUpdateTicketGuestName.mockResolvedValue({
			data: { id: 'tick-1' },
			error: undefined
		});
		renderDialog({ eventId: 'ev-1' });
		await user.click(screen.getByRole('button', { name: 'Save' }));
		await waitFor(() =>
			expect(eventadminticketsUpdateTicketGuestName).toHaveBeenCalledWith(
				expect.objectContaining({ path: { event_id: 'ev-1', ticket_id: 'tick-1' } })
			)
		);
	});

	it('shows an inline error on a 409 (checked-in/cancelled) and does not close', async () => {
		const user = userEvent.setup();
		dashboardUpdateTicketGuestName.mockResolvedValue({
			data: undefined,
			error: { detail: 'conflict' },
			response: { status: 409 }
		});
		const { onClose, onRenamed } = renderDialog();
		await user.click(screen.getByRole('button', { name: 'Save' }));
		expect(await screen.findByRole('alert')).toBeInTheDocument();
		expect(onRenamed).not.toHaveBeenCalled();
		expect(onClose).not.toHaveBeenCalled();
	});

	it('surfaces the backend detail on a 400 (clear refused)', async () => {
		const user = userEvent.setup();
		dashboardUpdateTicketGuestName.mockResolvedValue({
			data: undefined,
			error: { detail: 'This event requires a name on every ticket.' },
			response: { status: 400 }
		});
		renderDialog();
		const input = screen.getByRole('textbox');
		await user.clear(input);
		await user.click(screen.getByRole('button', { name: 'Save' }));
		expect(
			await screen.findByText('This event requires a name on every ticket.')
		).toBeInTheDocument();
	});

	it('never fires the mutation without an access token', async () => {
		const user = userEvent.setup();
		renderDialog({ accessToken: null });
		const save = screen.getByRole('button', { name: 'Save' });
		expect(save).toBeDisabled();
		await user.click(save);
		expect(dashboardUpdateTicketGuestName).not.toHaveBeenCalled();
		expect(eventadminticketsUpdateTicketGuestName).not.toHaveBeenCalled();
	});

	it('shows no person select for a single ticket', () => {
		renderDialog();
		expect(screen.queryByRole('combobox')).toBeNull();
	});

	describe('group ticket', () => {
		const members = [
			{ id: 'mem-1', guest_name: 'Bea' },
			{ id: 'mem-2', guest_name: 'Cy' }
		];

		it('lists the holder first, then each member, in a labelled select', () => {
			renderDialog({ groupMembers: members });
			const select = screen.getByRole('combobox', { name: 'Whose name do you want to change?' });
			const options = within(select)
				.getAllByRole('option')
				.map((o) => [(o as HTMLOptionElement).value, o.textContent]);
			expect(options).toEqual([
				['tick-1', 'Old Name'],
				['mem-1', 'Bea'],
				['mem-2', 'Cy']
			]);
			expect(screen.getByRole('textbox')).toHaveValue('Old Name');
		});

		it('prefills the chosen member name and PATCHes with the member id', async () => {
			const user = userEvent.setup();
			dashboardUpdateTicketGuestName.mockResolvedValue({ data: { id: 'mem-2' }, error: undefined });
			const { onRenamed } = renderDialog({ groupMembers: members });
			await user.selectOptions(screen.getByRole('combobox'), 'mem-2');
			const input = screen.getByRole('textbox');
			expect(input).toHaveValue('Cy');
			await user.clear(input);
			await user.type(input, 'Dee');
			await user.click(screen.getByRole('button', { name: 'Save' }));
			await waitFor(() => expect(onRenamed).toHaveBeenCalled());
			expect(dashboardUpdateTicketGuestName).toHaveBeenCalledWith(
				expect.objectContaining({
					path: { ticket_id: 'mem-2' },
					body: { guest_name: 'Dee' }
				})
			);
		});

		it('PATCHes with the ticket id when the holder stays selected', async () => {
			const user = userEvent.setup();
			dashboardUpdateTicketGuestName.mockResolvedValue({
				data: { id: 'tick-1' },
				error: undefined
			});
			renderDialog({ groupMembers: members });
			await user.click(screen.getByRole('button', { name: 'Save' }));
			await waitFor(() =>
				expect(dashboardUpdateTicketGuestName).toHaveBeenCalledWith(
					expect.objectContaining({ path: { ticket_id: 'tick-1' } })
				)
			);
		});

		it('uses the event-admin endpoint with the member id in admin mode', async () => {
			const user = userEvent.setup();
			eventadminticketsUpdateTicketGuestName.mockResolvedValue({
				data: { id: 'mem-1' },
				error: undefined
			});
			renderDialog({ groupMembers: members, eventId: 'ev-1' });
			await user.selectOptions(screen.getByRole('combobox'), 'mem-1');
			await user.click(screen.getByRole('button', { name: 'Save' }));
			await waitFor(() =>
				expect(eventadminticketsUpdateTicketGuestName).toHaveBeenCalledWith(
					expect.objectContaining({ path: { event_id: 'ev-1', ticket_id: 'mem-1' } })
				)
			);
		});

		it('lets a member on a tier without required names clear the name', async () => {
			const user = userEvent.setup();
			dashboardUpdateTicketGuestName.mockResolvedValue({ data: { id: 'mem-1' }, error: undefined });
			renderDialog({ groupMembers: members, requireName: false });
			await user.selectOptions(screen.getByRole('combobox'), 'mem-1');
			await user.clear(screen.getByRole('textbox'));
			const save = screen.getByRole('button', { name: /save/i });
			expect(save).toBeEnabled();
			await user.click(save);
			expect(dashboardUpdateTicketGuestName).toHaveBeenCalledWith(
				expect.objectContaining({ path: { ticket_id: 'mem-1' }, body: { guest_name: '' } })
			);
		});

		it('requires a name for a member when the tier requires guest names', async () => {
			const user = userEvent.setup();
			renderDialog({ groupMembers: members, requireName: true });
			await user.selectOptions(screen.getByRole('combobox'), 'mem-1');
			await user.clear(screen.getByRole('textbox'));
			expect(screen.getByRole('button', { name: /save/i })).toBeDisabled();
			const input = screen.getByRole('textbox');
			expect(input).toBeRequired();
			// The disabled Save is explained next to the input (WCAG 3.3.1).
			expect(input).toHaveAttribute('aria-invalid', 'true');
			expect(input).toHaveAccessibleDescription(m['groupTickets.rename.nameRequired']());

			await user.type(input, 'Bo');
			expect(input).not.toHaveAttribute('aria-invalid');
			expect(screen.queryByText(m['groupTickets.rename.nameRequired']())).toBeNull();
		});

		it('keeps the holder on the existing rule even when names are required', async () => {
			const user = userEvent.setup();
			renderDialog({ groupMembers: members, requireName: true });
			await user.clear(screen.getByRole('textbox'));
			expect(screen.getByRole('button', { name: /save/i })).toBeEnabled();
		});
	});
});
