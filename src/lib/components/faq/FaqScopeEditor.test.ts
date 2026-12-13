import { render, screen, waitFor } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { toast } from 'svelte-sonner';
import FaqScopeEditor from './FaqScopeEditor.svelte';
import type { ScopeSaveResult } from './faq-scope-save';

vi.mock('svelte-sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const a = [{ question: 'Where?', answer: 'Here' }];
const stale: ScopeSaveResult = { entries: null, etag: null, status: 412 };

function mount(save: ReturnType<typeof vi.fn>, reload: ReturnType<typeof vi.fn>) {
	return render(FaqScopeEditor, {
		props: { initialEntries: a, initialEtag: '"v1"', save, reload, idPrefix: 'org-faq' }
	});
}

async function renameQuestion(user: ReturnType<typeof userEvent.setup>, text: string) {
	const input = screen.getByLabelText(/^Question 1/);
	await user.clear(input);
	await user.type(input, text);
}

describe('FaqScopeEditor', () => {
	beforeEach(() => vi.clearAllMocks());

	it('keeps Save disabled until something changes', async () => {
		const user = userEvent.setup();
		mount(vi.fn(), vi.fn());
		const save = screen.getByRole('button', { name: 'Save FAQ' });
		expect(save).toBeDisabled();
		await renameQuestion(user, 'When?');
		expect(save).toBeEnabled();
	});

	it('sends the entries with the held ETag and takes the new one', async () => {
		const user = userEvent.setup();
		const save = vi
			.fn()
			.mockResolvedValueOnce({ entries: null, etag: '"v2"', status: 200 })
			.mockResolvedValueOnce({ entries: null, etag: '"v3"', status: 200 });
		mount(save, vi.fn());
		await renameQuestion(user, 'When?');
		await user.click(screen.getByRole('button', { name: 'Save FAQ' }));

		await waitFor(() => expect(toast.success).toHaveBeenCalledWith('FAQ saved.'));
		expect(save).toHaveBeenCalledWith([{ question: 'When?', answer: 'Here' }], '"v1"');
		expect(screen.getByRole('button', { name: 'Save FAQ' })).toBeDisabled();

		await renameQuestion(user, 'Why?');
		await user.click(screen.getByRole('button', { name: 'Save FAQ' }));
		await waitFor(() => expect(save).toHaveBeenCalledTimes(2));
		expect(save.mock.calls[1][1]).toBe('"v2"');
	});

	it('retries once with the fresh ETag when the server FAQ is unchanged', async () => {
		const user = userEvent.setup();
		const save = vi
			.fn()
			.mockResolvedValueOnce(stale)
			.mockResolvedValueOnce({ entries: null, etag: '"v3"', status: 200 });
		const reload = vi.fn().mockResolvedValue({ entries: a, etag: '"v2"' });
		mount(save, reload);
		await renameQuestion(user, 'When?');
		await user.click(screen.getByRole('button', { name: 'Save FAQ' }));

		await waitFor(() => expect(toast.success).toHaveBeenCalled());
		expect(save).toHaveBeenCalledTimes(2);
		expect(save.mock.calls[1][1]).toBe('"v2"');
		expect(screen.queryByRole('alert')).toBeNull();
	});

	it('shows the conflict and keeps the rows when the server FAQ changed; Reload resets them', async () => {
		const user = userEvent.setup();
		const save = vi.fn().mockResolvedValue(stale);
		const server = [{ question: 'Elsewhere?', answer: 'Yes' }];
		const reload = vi
			.fn()
			.mockResolvedValueOnce({ entries: a, etag: '"v1"' }) // the refresh at mount
			.mockResolvedValue({ entries: server, etag: '"v9"' });
		mount(save, reload);
		await renameQuestion(user, 'When?');
		await user.click(screen.getByRole('button', { name: 'Save FAQ' }));

		const alert = await screen.findByRole('alert');
		expect(alert).toHaveTextContent('This page changed somewhere else');
		expect(save).toHaveBeenCalledTimes(1);
		expect(screen.getByLabelText(/^Question 1/)).toHaveValue('When?');
		expect(toast.success).not.toHaveBeenCalled();

		await user.click(screen.getByRole('button', { name: 'Reload' }));
		await waitFor(() => expect(screen.getByLabelText(/^Question 1/)).toHaveValue('Elsewhere?'));
		expect(screen.queryByRole('alert')).toBeNull();
		expect(screen.getByRole('button', { name: 'Save FAQ' })).toBeDisabled();
	});

	it('blocks an invalid row without a request', async () => {
		const user = userEvent.setup();
		const save = vi.fn();
		mount(save, vi.fn());
		await user.clear(screen.getByLabelText(/^Question 1/));
		await user.click(screen.getByRole('button', { name: 'Save FAQ' }));

		expect(save).not.toHaveBeenCalled();
		expect(
			screen.getByText('Complete or remove the unfinished FAQ entries, then save again.')
		).toBeInTheDocument();
	});

	it('shows the reason of a refused save', async () => {
		const user = userEvent.setup();
		const save = vi.fn().mockResolvedValue({
			entries: null,
			etag: null,
			status: 400,
			error: { errors: { entries: ['Too many entries.'] } }
		});
		mount(save, vi.fn());
		await renameQuestion(user, 'When?');
		await user.click(screen.getByRole('button', { name: 'Save FAQ' }));
		expect(await screen.findByText('Too many entries.')).toBeInTheDocument();
		expect(toast.error).toHaveBeenCalledWith('Too many entries.');
	});

	it('resets to the server FAQ on mount when the props are stale and nothing was edited', async () => {
		const fresh = [{ question: 'Saved earlier?', answer: 'Yes' }];
		const reload = vi.fn().mockResolvedValue({ entries: fresh, etag: '"v7"' });
		mount(vi.fn(), reload);
		await waitFor(() => expect(screen.getByLabelText(/^Question 1/)).toHaveValue('Saved earlier?'));
		expect(screen.getByRole('button', { name: 'Save FAQ' })).toBeDisabled();
	});

	it('adopts the server ETag on mount when the FAQ is unchanged, so the next save uses it', async () => {
		const user = userEvent.setup();
		const save = vi.fn().mockResolvedValue({ entries: null, etag: '"v8"', status: 200 });
		const reload = vi.fn().mockResolvedValue({ entries: a, etag: '"v7"' });
		mount(save, reload);
		await waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
		await renameQuestion(user, 'When?');
		await user.click(screen.getByRole('button', { name: 'Save FAQ' }));
		await waitFor(() => expect(save).toHaveBeenCalled());
		expect(save.mock.calls[0][1]).toBe('"v7"');
	});

	it('does not replace rows the organizer already edited when the refresh arrives late', async () => {
		const user = userEvent.setup();
		let resolveReload: (v: unknown) => void = () => undefined;
		const reload = vi.fn().mockReturnValue(new Promise((r) => (resolveReload = r)));
		mount(vi.fn(), reload);
		await renameQuestion(user, 'Typing?');
		resolveReload({ entries: [{ question: 'Other', answer: 'x' }], etag: '"v9"' });
		await new Promise((r) => setTimeout(r, 0));
		expect(screen.getByLabelText(/^Question 1/)).toHaveValue('Typing?');
	});

	it('ignores a failed refresh on mount silently', async () => {
		const reload = vi.fn().mockRejectedValue(new Error('offline'));
		mount(vi.fn(), reload);
		await waitFor(() => expect(reload).toHaveBeenCalled());
		expect(screen.queryByRole('alert')).toBeNull();
		expect(screen.getByLabelText(/^Question 1/)).toHaveValue('Where?');
	});

	it('shows the stored text after a save and turns Save off', async () => {
		const user = userEvent.setup();
		const stored = [{ question: 'When?', answer: 'Cleaned answer' }];
		const save = vi.fn().mockResolvedValue({ entries: stored, etag: '"v2"', status: 200 });
		mount(save, vi.fn());
		await renameQuestion(user, 'When?');
		await user.click(screen.getByRole('button', { name: 'Save FAQ' }));
		await waitFor(() => expect(toast.success).toHaveBeenCalled());
		expect(screen.getByRole('button', { name: 'Save FAQ' })).toBeDisabled();
		await waitFor(() =>
			expect(screen.getByLabelText(/^Answer 1/)).toHaveTextContent('Cleaned answer')
		);
	});

	describe('when the initial load failed', () => {
		const server = [{ question: 'Stored?', answer: 'Yes' }];
		function mountFailed(reload: ReturnType<typeof vi.fn>, save = vi.fn()) {
			return render(FaqScopeEditor, {
				props: {
					initialEntries: [],
					initialEtag: null,
					loadFailed: true,
					save,
					reload,
					idPrefix: 'org-faq'
				}
			});
		}

		it('blocks editing and saving, and shows an alert, while the mount reload fails', async () => {
			const reload = vi.fn().mockRejectedValue(new Error('down'));
			const save = vi.fn();
			mountFailed(reload, save);
			await waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
			const alert = screen.getByRole('alert');
			expect(alert).toHaveTextContent('The FAQ could not be loaded.');
			expect(screen.getByRole('button', { name: 'Save FAQ' })).toBeDisabled();
			expect(screen.getByRole('button', { name: 'Add question' })).toBeDisabled();
		});

		it('Retry loads the stored FAQ and enables editing', async () => {
			const user = userEvent.setup();
			const reload = vi
				.fn()
				.mockRejectedValueOnce(new Error('down'))
				.mockResolvedValue({ entries: server, etag: '"v4"' });
			mountFailed(reload);
			await waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
			await user.click(screen.getByRole('button', { name: 'Reload' }));
			await waitFor(() => expect(screen.getByLabelText(/^Question 1/)).toHaveValue('Stored?'));
			expect(screen.queryByRole('alert')).toBeNull();
			expect(screen.getByLabelText(/^Question 1/)).toBeEnabled();
		});

		it('tells the user when a Retry fails again', async () => {
			const user = userEvent.setup();
			const reload = vi.fn().mockRejectedValue(new Error('down'));
			mountFailed(reload);
			await waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
			await user.click(screen.getByRole('button', { name: 'Reload' }));
			await waitFor(() =>
				expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('could not be loaded'))
			);
			expect(screen.getByRole('button', { name: 'Save FAQ' })).toBeDisabled();
		});

		it('ignores a mount reload that resolves after a newer Reload', async () => {
			const user = userEvent.setup();
			let resolveMount: ((v: { entries: typeof server; etag: string }) => void) | undefined;
			const reload = vi
				.fn()
				.mockImplementationOnce(() => new Promise((r) => (resolveMount = r)))
				.mockResolvedValue({ entries: [{ question: 'Newer?', answer: 'Yes' }], etag: '"v5"' });
			mountFailed(reload);
			await user.click(screen.getByRole('button', { name: 'Reload' }));
			await waitFor(() => expect(screen.getByLabelText(/^Question 1/)).toHaveValue('Newer?'));
			resolveMount?.({ entries: [{ question: 'Older?', answer: 'Yes' }], etag: '"v4"' });
			await new Promise((r) => setTimeout(r, 0));
			expect(screen.getByLabelText(/^Question 1/)).toHaveValue('Newer?');
		});

		it('clears the failed state when the mount reload succeeds', async () => {
			const reload = vi.fn().mockResolvedValue({ entries: server, etag: '"v4"' });
			mountFailed(reload);
			await waitFor(() => expect(screen.getByLabelText(/^Question 1/)).toHaveValue('Stored?'));
			expect(screen.queryByRole('alert')).toBeNull();
			expect(screen.getByLabelText(/^Question 1/)).toBeEnabled();
		});
	});
});
