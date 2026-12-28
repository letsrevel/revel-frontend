import { render, screen, waitFor, fireEvent } from '@testing-library/svelte';
import { userEvent } from '@testing-library/user-event';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import EndedInvitationAnswer from './EndedInvitationAnswer.svelte';

const eventpublicguestGuestRsvp = vi.hoisted(() => vi.fn());
vi.mock('$lib/api/generated/sdk.gen', () => ({ eventpublicguestGuestRsvp }));
vi.mock('$app/navigation', () => ({ invalidateAll: vi.fn() }));
const authStore = vi.hoisted(() => ({ isAuthenticated: false, accessToken: null }));
vi.mock('$lib/stores/auth.svelte', () => ({ authStore }));

const trigger = () => screen.getByRole('button', { name: 'Change your answer' });

async function openWithKeyboard(user: ReturnType<typeof userEvent.setup>): Promise<void> {
	await user.tab();
	expect(trigger()).toHaveFocus();
	await user.keyboard('{Enter}');
	await screen.findByRole('dialog');
}

describe('EndedInvitationAnswer', () => {
	beforeEach(async () => {
		vi.clearAllMocks();
		authStore.isAuthenticated = false;
		eventpublicguestGuestRsvp.mockResolvedValue({
			data: { message: 'ok' },
			error: undefined,
			response: { ok: true, status: 200 }
		});
		// Let bits-ui finish the teardown of the previous dialog.
		await new Promise((resolve) => setTimeout(resolve, 30));
		document.body.style.pointerEvents = '';
	});

	it('shows the hint and no dialog at first', () => {
		render(EndedInvitationAnswer, { props: { eventId: 'event-9', turnstileSiteKey: null } });

		expect(screen.getByText(/you can still change your answer/i)).toBeInTheDocument();
		expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
	});

	it('opens by keyboard and submits for the given event, without a token', async () => {
		const user = userEvent.setup({ pointerEventsCheck: 0 });
		render(EndedInvitationAnswer, { props: { eventId: 'event-9', turnstileSiteKey: null } });

		await openWithKeyboard(user);
		expect(document.getElementById('rsvp-yes')).toBeNull();
		expect(screen.queryByLabelText(/note/i)).not.toBeInTheDocument();

		await fireEvent.input(screen.getByLabelText(/email address/i), {
			target: { value: 'guest@example.com' }
		});
		await fireEvent.input(screen.getByLabelText(/first name/i), { target: { value: 'Guest' } });
		await fireEvent.input(screen.getByLabelText(/last name/i), { target: { value: 'Example' } });
		await fireEvent.click(screen.getByRole('button', { name: /submit rsvp/i }));

		await waitFor(() => expect(eventpublicguestGuestRsvp).toHaveBeenCalled());
		const options = eventpublicguestGuestRsvp.mock.calls[0][0];
		expect(options.path).toEqual({ event_id: 'event-9', answer: 'no' });
		expect(options.headers ?? {}).not.toHaveProperty('X-Event-Token');
	});

	it.each([
		['Escape', async (user: ReturnType<typeof userEvent.setup>) => user.keyboard('{Escape}')],
		['Cancel', async () => fireEvent.click(screen.getByRole('button', { name: /^cancel$/i }))]
	])('gives the focus back to the button after %s', async (_case, close) => {
		const user = userEvent.setup({ pointerEventsCheck: 0 });
		render(EndedInvitationAnswer, { props: { eventId: 'event-9', turnstileSiteKey: null } });
		await openWithKeyboard(user);

		await close(user);

		await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
		await waitFor(() => expect(trigger()).toHaveFocus());
	});

	it('waits for the bot check when there is a site key', async () => {
		render(EndedInvitationAnswer, { props: { eventId: 'event-9', turnstileSiteKey: 'key' } });

		await fireEvent.click(trigger());

		expect(await screen.findByRole('button', { name: /submit rsvp/i })).toBeDisabled();
	});

	it('does not keep the form for the event of another link', async () => {
		let respond!: (value: unknown) => void;
		eventpublicguestGuestRsvp.mockReturnValueOnce(new Promise((resolve) => (respond = resolve)));
		const { rerender } = render(EndedInvitationAnswer, {
			props: { eventId: 'event-9', turnstileSiteKey: null }
		});
		await fireEvent.click(trigger());
		const email = await screen.findByLabelText<HTMLInputElement>(/email address/i);
		await fireEvent.input(email, { target: { value: 'guest@example.com' } });
		await fireEvent.input(screen.getByLabelText(/first name/i), { target: { value: 'Guest' } });
		await fireEvent.input(screen.getByLabelText(/last name/i), { target: { value: 'Example' } });
		await fireEvent.click(screen.getByRole('button', { name: /submit rsvp/i }));
		await waitFor(() => expect(eventpublicguestGuestRsvp).toHaveBeenCalledOnce());

		await rerender({ eventId: 'event-10' });
		await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

		// The answer for the first event arrives now: the new dialog must not show it.
		await fireEvent.click(screen.getByText('Change your answer'));
		await screen.findByRole('dialog');
		respond({ data: { message: 'ok' }, response: { ok: true, status: 200 } });
		await new Promise((resolve) => setTimeout(resolve, 30));
		expect(screen.getByLabelText(/email address/i)).toHaveValue('');
	});

	it('shows nothing to a signed-in person', () => {
		authStore.isAuthenticated = true;
		render(EndedInvitationAnswer, { props: { eventId: 'event-9', turnstileSiteKey: null } });

		expect(screen.queryByRole('button')).not.toBeInTheDocument();
	});
});
