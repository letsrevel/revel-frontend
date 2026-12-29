import { render, screen, waitFor, fireEvent, cleanup } from '@testing-library/svelte';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import GuestRsvpDialog from './GuestRsvpDialog.svelte';

const invalidateAll = vi.hoisted(() => vi.fn());
vi.mock('$app/navigation', () => ({ invalidateAll }));
const rsvp = vi.hoisted(() => vi.fn());
const getEvent = vi.hoisted(() => vi.fn());
vi.mock('$lib/api/generated/sdk.gen', () => ({
	eventpublicguestGuestRsvp: rsvp,
	eventpublicdetailsGetEvent: getEvent,
	eventpublicticketsListTiers: vi.fn()
}));
vi.mock('$lib/stores/auth.svelte', () => ({
	authStore: { isAuthenticated: false, accessToken: null }
}));

const RULES = { id: 'rules', text: 'I accept the house rules', required: true };
const PHOTOS = { id: 'photos', text: 'You may take photos of me', required: false };
const NEW_RULES = { id: 'rules-2', text: 'I accept the new house rules', required: true };

const ok = { data: { message: 'ok' }, error: undefined, response: { ok: true, status: 200 } };
const refused = (code: string, ids: string[], detail = 'Server text') => ({
	error: { detail, code, checkbox_ids: ids },
	response: { ok: false, status: code === 'checkbox_changed' ? 409 : 400 }
});

const box = (name: RegExp) => screen.getByRole('checkbox', { name });
const submit = () => fireEvent.click(screen.getByRole('button', { name: /submit rsvp/i }));
const tickBox = (name: RegExp) => fireEvent.click(box(name));

async function fill(): Promise<void> {
	await fireEvent.input(screen.getByLabelText(/email address/i), {
		target: { value: 'guest@example.com' }
	});
	await fireEvent.input(screen.getByLabelText(/first name/i), { target: { value: 'Guest' } });
	await fireEvent.input(screen.getByLabelText(/last name/i), { target: { value: 'Example' } });
}

function renderDialog(props: Record<string, unknown> = {}) {
	return render(GuestRsvpDialog, {
		props: {
			open: true,
			eventId: 'event-1',
			eventToken: 'tok-1',
			onClose: vi.fn(),
			checkboxes: [RULES, PHOTOS],
			...props
		}
	});
}

describe('GuestRsvpDialog checkboxes (#1610)', () => {
	beforeEach(async () => {
		vi.clearAllMocks();
		rsvp.mockResolvedValue(ok);
		await new Promise((resolve) => setTimeout(resolve, 30));
		document.body.style.pointerEvents = '';
	});
	afterEach(() => cleanup());

	it('sends every box with a "yes"', async () => {
		renderDialog();
		await fill();
		await tickBox(/house rules/);
		await submit();

		await waitFor(() => expect(rsvp).toHaveBeenCalledOnce());
		expect(rsvp.mock.calls[0][0].body.checkboxes).toEqual([
			{ id: 'rules', accepted: true },
			{ id: 'photos', accepted: false }
		]);
	});

	it.each(['no', 'maybe'])('hides and omits the boxes for "%s"', async (answer) => {
		renderDialog();
		await fireEvent.click(document.getElementById(`rsvp-${answer}`) as HTMLElement);
		expect(screen.queryByRole('checkbox')).toBeNull();
		await fill();
		await submit();

		await waitFor(() => expect(rsvp).toHaveBeenCalledOnce());
		expect(rsvp.mock.calls[0][0].body).not.toHaveProperty('checkboxes');
	});

	it('has no boxes and no key by default', async () => {
		renderDialog({ checkboxes: undefined });
		expect(screen.queryByRole('checkbox')).toBeNull();
		await fill();
		await submit();

		await waitFor(() => expect(rsvp).toHaveBeenCalledOnce());
		expect(rsvp.mock.calls[0][0].body).not.toHaveProperty('checkboxes');
	});

	it('marks and focuses a missing required box without a request', async () => {
		renderDialog();
		await fill();
		await submit();

		await waitFor(() => expect(box(/house rules/)).toHaveFocus());
		expect(box(/house rules/)).toHaveAttribute('aria-invalid', 'true');
		expect(rsvp).not.toHaveBeenCalled();
	});

	it('starts unticked after a close and a new opening', async () => {
		const { rerender } = renderDialog();
		await tickBox(/photos/);
		await rerender({ open: false });
		await new Promise((resolve) => setTimeout(resolve, 30));
		document.body.style.pointerEvents = '';
		await rerender({ open: true });

		await waitFor(() => expect(box(/photos/)).not.toBeChecked());
	});

	// The text says "already exists": the text rules must not see it.
	it('marks on checkbox_required, keeps the data and ignores the text', async () => {
		rsvp.mockResolvedValue(
			refused('checkbox_required', ['rules'], 'An account with this email already exists.')
		);
		renderDialog();
		await fill();
		await tickBox(/house rules/);
		await submit();

		await waitFor(() => expect(box(/house rules/)).toHaveFocus());
		expect(box(/house rules/)).toHaveAttribute('aria-invalid', 'true');
		expect(screen.queryByText(/already exists/)).toBeNull();
		expect(screen.getByLabelText(/email address/i)).toHaveValue('guest@example.com');
		expect(getEvent).not.toHaveBeenCalled();
		expect(invalidateAll).toHaveBeenCalledOnce();
	});

	it('loads again and unticks all after checkbox_changed', async () => {
		rsvp.mockResolvedValueOnce(refused('checkbox_changed', ['rules']));
		getEvent.mockResolvedValue({ data: { checkboxes: [NEW_RULES, PHOTOS] } });
		const onCheckboxesReloaded = vi.fn();
		renderDialog({ onCheckboxesReloaded });
		await fill();
		await tickBox(/house rules/);
		await tickBox(/photos/);
		await submit();

		expect(await screen.findByText(/changed the checkboxes/)).toHaveAttribute('role', 'alert');
		expect(getEvent).toHaveBeenCalledWith({
			path: { event_id: 'event-1' },
			headers: { 'X-Event-Token': 'tok-1' }
		});
		expect(box(/new house rules/)).not.toBeChecked();
		expect(box(/photos/)).not.toBeChecked();
		expect(onCheckboxesReloaded).toHaveBeenCalledWith([NEW_RULES, PHOTOS]);
		expect(screen.getByLabelText(/first name/i)).toHaveValue('Guest');

		await tickBox(/new house rules/);
		await submit();
		await waitFor(() => expect(rsvp).toHaveBeenCalledTimes(2));
		expect(rsvp.mock.calls[1][0].body.checkboxes[0]).toEqual({ id: 'rules-2', accepted: true });
	});

	it('keeps ticks and never adds one for an unknown id', async () => {
		rsvp.mockResolvedValueOnce(refused('checkbox_required', ['rules-2']));
		getEvent.mockResolvedValue({ data: { checkboxes: [NEW_RULES, PHOTOS] } });
		renderDialog();
		await fill();
		await tickBox(/house rules/);
		await tickBox(/photos/);
		await submit();

		await waitFor(() => expect(box(/new house rules/)).toHaveFocus());
		expect(screen.getByText(/there are new checkboxes/i)).toBeInTheDocument();
		expect(box(/new house rules/)).not.toBeChecked();
		expect(box(/new house rules/)).toHaveAttribute('aria-invalid', 'true');
		expect(box(/photos/)).toBeChecked();
	});

	it('changes nothing when the reload fails', async () => {
		rsvp.mockResolvedValueOnce(refused('checkbox_changed', ['rules']));
		getEvent.mockRejectedValue(new Error('offline'));
		renderDialog();
		await fill();
		await tickBox(/house rules/);
		await submit();

		expect(await screen.findByText(/could not load the checkboxes/i)).toBeInTheDocument();
		expect(box(/house rules/)).toBeChecked();
	});

	it('shows the server text for checkbox_duplicate', async () => {
		rsvp.mockResolvedValueOnce(refused('checkbox_duplicate', ['rules'], 'Sent two times.'));
		renderDialog();
		await fill();
		await tickBox(/house rules/);
		await submit();

		expect(await screen.findByText('Sent two times.')).toBeInTheDocument();
	});
});
