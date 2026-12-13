import { describe, it, expect, vi, beforeEach } from 'vitest';
import { invalidate } from '$app/navigation';
import { render, screen, waitFor } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import OrgVisibilityFocusHarness from './OrgVisibilityFocusHarness.test.svelte';
import OrgVisibilityPromptHarness from './OrgVisibilityPromptHarness.test.svelte';
import {
	OrgVisibilityCancelled,
	OrgVisibilityNotPermittedError,
	OrgVisibilityRequiredError,
	throwIfOrgVisibilityRequired,
	withOrgVisibility,
	type OrgVisibilityPrompt
} from './org-visibility-prompt.svelte';

function mount(): OrgVisibilityPrompt {
	return mountWithUnmount().prompt;
}

function mountWithUnmount(): { prompt: OrgVisibilityPrompt; unmount: () => void } {
	let prompt: OrgVisibilityPrompt | undefined;
	const { unmount } = render(OrgVisibilityPromptHarness, {
		props: {
			onReady: (p: OrgVisibilityPrompt) => {
				prompt = p;
			}
		}
	});
	if (!prompt) throw new Error('prompt not created');
	return { prompt, unmount };
}

vi.mock('$app/navigation', () => ({ invalidate: vi.fn() }));

const TOO_LOW = { code: 'org_visibility_too_low', required_min: 'unlisted' };

describe('createOrgVisibilityPrompt', () => {
	it('resolves with the chosen value and closes', async () => {
		const prompt = mount();
		const answer = prompt.ask({ requiredMin: 'unlisted' });
		await waitFor(() => expect(prompt.open).toBe(true));
		expect(prompt.choices).toEqual(['unlisted', 'public']);
		expect(prompt.requiredMin).toBe('unlisted');
		prompt.choose('public');
		await expect(answer).resolves.toBe('public');
		expect(prompt.open).toBe(false);
	});

	it('resolves null on cancel', async () => {
		const prompt = mount();
		const answer = prompt.ask({ requiredMin: 'members-only' });
		prompt.cancel();
		await expect(answer).resolves.toBeNull();
	});

	it('settles the first ask as null when a second one supersedes it', async () => {
		const prompt = mount();
		const first = prompt.ask({ requiredMin: 'unlisted' });
		const second = prompt.ask({ requiredMin: 'members-only', allowed: ['public'] });
		await expect(first).resolves.toBeNull();
		expect(prompt.open).toBe(true);
		expect(prompt.choices).toEqual(['public']);
		prompt.choose('public');
		await expect(second).resolves.toBe('public');
	});
});

describe('createOrgVisibilityPrompt after destroy', () => {
	it('resolves ask with null and inform at once, so withOrgVisibility ends as cancelled', async () => {
		const { prompt, unmount } = mountWithUnmount();
		unmount();
		await expect(prompt.ask({ requiredMin: 'unlisted' })).resolves.toBeNull();
		await expect(prompt.inform({ requiredMin: 'unlisted' })).resolves.toBeUndefined();
		expect(prompt.open).toBe(false);
		const send = vi
			.fn()
			.mockRejectedValue(
				new OrgVisibilityRequiredError({ requiredMin: 'unlisted', canChangeOrg: true })
			);
		await expect(withOrgVisibility(send, prompt)).rejects.toBeInstanceOf(OrgVisibilityCancelled);
	});
});

describe('withOrgVisibility', () => {
	beforeEach(() => vi.mocked(invalidate).mockClear());

	const required = () =>
		new OrgVisibilityRequiredError({ requiredMin: 'unlisted', canChangeOrg: true });
	const inform = vi.fn().mockResolvedValue(undefined);

	it('calls send once when nothing fails', async () => {
		const send = vi.fn().mockResolvedValue('ok');
		const ask = vi.fn();
		await expect(withOrgVisibility(send, { ask, inform })).resolves.toBe('ok');
		expect(send).toHaveBeenCalledOnce();
		expect(send).toHaveBeenCalledWith(undefined);
		expect(ask).not.toHaveBeenCalled();
	});

	it('asks, then retries with the choice', async () => {
		const send = vi.fn().mockRejectedValueOnce(required()).mockResolvedValueOnce('done');
		const ask = vi.fn().mockResolvedValue('public');
		await expect(withOrgVisibility(send, { ask, inform })).resolves.toBe('done');
		expect(ask).toHaveBeenCalledWith({ requiredMin: 'unlisted', allowed: undefined });
		expect(send).toHaveBeenCalledTimes(2);
		expect(send).toHaveBeenLastCalledWith('public');
	});

	it('never invalidates by itself, even after a retry with a choice succeeded', async () => {
		const send = vi.fn().mockRejectedValueOnce(required()).mockResolvedValueOnce('done');
		await withOrgVisibility(send, { ask: vi.fn().mockResolvedValue('public'), inform });
		expect(invalidate).not.toHaveBeenCalled();
	});

	it('calls onOrgChanged exactly once after a retry with a choice succeeded', async () => {
		const send = vi.fn().mockRejectedValueOnce(required()).mockResolvedValueOnce('done');
		const onOrgChanged = vi.fn();
		await withOrgVisibility(
			send,
			{ ask: vi.fn().mockResolvedValue('public'), inform },
			{ onOrgChanged }
		);
		expect(onOrgChanged).toHaveBeenCalledOnce();
		expect(invalidate).not.toHaveBeenCalled();
	});

	it('does not call onOrgChanged on first-attempt success, cancel, or error', async () => {
		const onOrgChanged = vi.fn();
		await withOrgVisibility(
			vi.fn().mockResolvedValue('ok'),
			{ ask: vi.fn(), inform },
			{ onOrgChanged }
		);
		await expect(
			withOrgVisibility(
				vi.fn().mockRejectedValue(required()),
				{ ask: vi.fn().mockResolvedValue(null), inform },
				{ onOrgChanged }
			)
		).rejects.toBeInstanceOf(OrgVisibilityCancelled);
		await expect(
			withOrgVisibility(
				vi.fn().mockRejectedValueOnce(required()).mockRejectedValueOnce(new Error('boom')),
				{ ask: vi.fn().mockResolvedValue('public'), inform },
				{ onOrgChanged }
			)
		).rejects.toThrow('boom');
		await expect(
			withOrgVisibility(
				vi.fn().mockRejectedValue(new Error('boom')),
				{ ask: vi.fn(), inform },
				{ onOrgChanged }
			)
		).rejects.toThrow('boom');
		expect(onOrgChanged).not.toHaveBeenCalled();
		expect(invalidate).not.toHaveBeenCalled();
	});

	it('throws OrgVisibilityCancelled after one send when cancelled', async () => {
		const send = vi.fn().mockRejectedValue(required());
		const ask = vi.fn().mockResolvedValue(null);
		await expect(withOrgVisibility(send, { ask, inform })).rejects.toBeInstanceOf(
			OrgVisibilityCancelled
		);
		expect(send).toHaveBeenCalledOnce();
	});

	it('rethrows unrelated errors without asking', async () => {
		const boom = new Error('boom');
		const ask = vi.fn();
		await expect(withOrgVisibility(() => Promise.reject(boom), { ask, inform })).rejects.toBe(boom);
		expect(ask).not.toHaveBeenCalled();
	});

	it('shows the information dialog, not the choices, when the user cannot change the org', async () => {
		const send = vi
			.fn()
			.mockRejectedValue(
				new OrgVisibilityRequiredError({ requiredMin: 'members-only', canChangeOrg: false })
			);
		const ask = vi.fn();
		await expect(withOrgVisibility(send, { ask, inform })).rejects.toBeInstanceOf(
			OrgVisibilityCancelled
		);
		expect(ask).not.toHaveBeenCalled();
		expect(inform).toHaveBeenCalledWith({ requiredMin: 'members-only' });
		expect(send).toHaveBeenCalledOnce();
	});

	it('informs with the original minimum when the retry is refused with the 403', async () => {
		const send = vi
			.fn()
			.mockRejectedValueOnce(required())
			.mockRejectedValueOnce(new OrgVisibilityNotPermittedError());
		const ask = vi.fn().mockResolvedValue('public');
		await expect(withOrgVisibility(send, { ask, inform })).rejects.toBeInstanceOf(
			OrgVisibilityCancelled
		);
		expect(send).toHaveBeenCalledTimes(2);
		expect(ask).toHaveBeenCalledOnce();
		expect(inform).toHaveBeenCalledWith({ requiredMin: 'unlisted' });
	});

	it('does not ask twice when the retry fails again', async () => {
		const again = required();
		const send = vi.fn().mockRejectedValueOnce(required()).mockRejectedValueOnce(again);
		const ask = vi.fn().mockResolvedValue('public');
		await expect(withOrgVisibility(send, { ask, inform })).rejects.toBe(again);
		expect(ask).toHaveBeenCalledOnce();
		expect(send).toHaveBeenCalledTimes(2);
	});
});

describe('throwIfOrgVisibilityRequired', () => {
	it('throws for the too-low body, carrying it', () => {
		try {
			throwIfOrgVisibilityRequired(TOO_LOW);
			expect.unreachable();
		} catch (err) {
			expect(err).toBeInstanceOf(OrgVisibilityRequiredError);
			expect(err instanceof OrgVisibilityRequiredError && err.body.requiredMin).toBe('unlisted');
		}
	});

	it('throws the not-permitted error for the 403 code', () => {
		expect(() =>
			throwIfOrgVisibilityRequired({ code: 'org_visibility_change_not_permitted' })
		).toThrow(OrgVisibilityNotPermittedError);
	});

	it('returns for any other error', () => {
		expect(() => throwIfOrgVisibilityRequired({ detail: 'nope' })).not.toThrow();
		expect(() => throwIfOrgVisibilityRequired(undefined)).not.toThrow();
	});
});

describe('OrgVisibilityPublishDialog information mode', () => {
	it('shows the message and one focused Close button, no radios', async () => {
		const user = userEvent.setup();
		const prompt = mount();
		const done = prompt.inform({ requiredMin: 'members-only' });
		const dialog = await screen.findByRole('dialog', {
			name: 'Your organization is not visible enough'
		});
		expect(dialog).toHaveTextContent(
			"Only an organization admin can change the organization's visibility. Ask an admin to make it at least Members only, then try again."
		);
		expect(screen.queryAllByRole('radio')).toHaveLength(0);
		expect(screen.queryByRole('button', { name: 'Continue' })).toBeNull();
		const close = screen.getByTestId('org-visibility-close');
		await waitFor(() => expect(close).toHaveFocus());
		await user.click(close);
		await expect(done).resolves.toBeUndefined();
		expect(prompt.open).toBe(false);
	});

	it('resolves on Escape', async () => {
		const user = userEvent.setup();
		const prompt = mount();
		const done = prompt.inform({ requiredMin: 'unlisted' });
		await screen.findByRole('dialog');
		await user.keyboard('{Escape}');
		await expect(done).resolves.toBeUndefined();
	});
});

describe('OrgVisibilityPublishDialog', () => {
	it('renders one radio per choice, first preselected, and confirms the picked one', async () => {
		const user = userEvent.setup();
		const prompt = mount();
		const answer = prompt.ask({ requiredMin: 'members-only' });

		const dialog = await screen.findByRole('dialog', { name: 'Make your organization visible' });
		expect(dialog).toBeInTheDocument();
		const radios = screen.getAllByRole('radio');
		expect(radios).toHaveLength(2);
		expect(screen.getByRole('radio', { name: /Members only/ })).toBeChecked();
		expect(screen.getByRole('group', { name: 'Organization visibility' })).toBeInTheDocument();

		await user.click(screen.getByRole('radio', { name: /Public/ }));
		await user.click(screen.getByRole('button', { name: 'Continue' }));
		await expect(answer).resolves.toBe('public');
	});

	it('supports keyboard selection with the arrow keys', async () => {
		const user = userEvent.setup();
		const prompt = mount();
		const answer = prompt.ask({ requiredMin: 'unlisted' });
		const first = await screen.findByRole('radio', { name: /Unlisted/ });
		first.focus();
		await user.keyboard('{ArrowDown}');
		expect(screen.getByRole('radio', { name: /Public/ })).toBeChecked();
		await user.click(screen.getByRole('button', { name: 'Continue' }));
		await expect(answer).resolves.toBe('public');
	});

	it('offers only public when public is the minimum', async () => {
		const prompt = mount();
		void prompt.ask({ requiredMin: 'public' });
		await screen.findByRole('dialog');
		expect(screen.getAllByRole('radio')).toHaveLength(1);
	});

	it('returns null on Cancel and on Escape', async () => {
		const user = userEvent.setup();
		const prompt = mount();
		const first = prompt.ask({ requiredMin: 'unlisted' });
		await user.click(await screen.findByRole('button', { name: 'Cancel' }));
		await expect(first).resolves.toBeNull();

		await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
		const second = prompt.ask({ requiredMin: 'unlisted' });
		await screen.findByRole('dialog');
		await user.keyboard('{Escape}');
		await expect(second).resolves.toBeNull();
	});
});

function mountFocusHarness(): OrgVisibilityPrompt {
	let prompt: OrgVisibilityPrompt | undefined;
	render(OrgVisibilityFocusHarness, {
		props: {
			onReady: (p: OrgVisibilityPrompt) => {
				prompt = p;
			}
		}
	});
	if (!prompt) throw new Error('prompt not created');
	return prompt;
}

describe('OrgVisibilityPublishDialog focus restore', () => {
	it('returns focus to the element that had it when the prompt opened', async () => {
		const user = userEvent.setup();
		const prompt = mountFocusHarness();
		const host = screen.getByTestId('host-button');
		host.focus();
		const answer = prompt.ask({ requiredMin: 'unlisted' });
		await user.click(await screen.findByRole('button', { name: 'Cancel' }));
		await expect(answer).resolves.toBeNull();
		await waitFor(() => expect(host).toHaveFocus());
	});

	it('waits while the opener is disabled, then focuses it', async () => {
		const user = userEvent.setup();
		const prompt = mountFocusHarness();
		const host = screen.getByTestId('host-button') as HTMLButtonElement;
		host.focus();
		const answer = prompt.ask({ requiredMin: 'unlisted' });
		const cancel = await screen.findByRole('button', { name: 'Cancel' });
		// The host button is disabled while its mutation settles.
		host.disabled = true;
		await user.click(cancel);
		await answer;
		await new Promise((r) => setTimeout(r, 100));
		expect(host).not.toHaveFocus();
		host.disabled = false;
		await waitFor(() => expect(host).toHaveFocus());
	});
});
