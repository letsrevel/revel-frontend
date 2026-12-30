import { render, screen, waitFor } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi, beforeEach } from 'vitest';

const addTags = vi.hoisted(() => vi.fn());
const removeTags = vi.hoisted(() => vi.fn());
const listTags = vi.hoisted(() => vi.fn());
vi.mock('$lib/api/client', () => ({ client: {} }));
vi.mock('$lib/api/generated/sdk.gen', () => ({
	organizationadminmembersAddTags: addTags,
	organizationadminmembersRemoveTags: removeTags,
	tagListTags: listTags
}));

import OrgTagManager from './OrgTagManager.svelte';

function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void } {
	let resolve!: (value: T) => void;
	const promise = new Promise<T>((r) => (resolve = r));
	return { promise, resolve };
}

function answer(names: string[]): { data: { results: { name: string }[] } } {
	return { data: { results: names.map((name) => ({ name })) } };
}

function renderIt(
	initialTags: string[] = [],
	accessToken: string | null = 'tok'
): {
	save: () => Promise<boolean>;
	load: (tags: string[], slug?: string) => Promise<void>;
} {
	let save: (() => Promise<boolean>) | undefined;
	const onRegisterSave = (fn: () => Promise<boolean>): void => {
		save = fn;
	};
	const { rerender } = render(OrgTagManager, {
		props: { slug: 'org', accessToken, initialTags, onRegisterSave }
	});
	return {
		save: () => {
			if (!save) throw new Error('save callback was not registered');
			return save();
		},
		load: (tags, slug = 'org') => rerender({ slug, accessToken, initialTags: tags, onRegisterSave })
	};
}

const chips = (): string[] =>
	screen
		.queryAllByRole('button', { name: /^Remove .* tag$/ })
		.map((button) => (button.getAttribute('aria-label') ?? '').replace(/^Remove (.*) tag$/, '$1'));

const input = (): HTMLInputElement => screen.getByRole('textbox') as HTMLInputElement;

describe('OrgTagManager', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		addTags.mockResolvedValue({});
		removeTags.mockResolvedValue({});
		listTags.mockResolvedValue(answer([]));
	});

	it('does not add a tag twice when only the letter case differs', async () => {
		const user = userEvent.setup();
		renderIt();
		await user.type(input(), 'Fun{Enter}');
		await user.type(input(), 'fun{Enter}');
		expect(screen.getAllByRole('button', { name: /^Remove .* tag$/ })).toHaveLength(1);
		expect(screen.getByRole('button', { name: 'Remove Fun tag' })).toBeInTheDocument();
		expect(input().value).toBe('');
	});

	it('adds nothing and keeps the input for a name that cleans to empty', async () => {
		const user = userEvent.setup();
		renderIt();
		await user.type(input(), '#{Enter}');
		expect(screen.queryAllByRole('button', { name: /^Remove .* tag$/ })).toHaveLength(0);
		expect(input().value).toBe('#');
	});

	it('uses the casing of a matching suggestion for typed text', async () => {
		const user = userEvent.setup();
		listTags.mockResolvedValue(answer(['Fun']));
		renderIt();
		await user.type(input(), 'fun');
		await screen.findByRole('button', { name: 'Fun' });
		await user.keyboard('{Enter}');
		expect(screen.getByRole('button', { name: 'Remove Fun tag' })).toBeInTheDocument();
	});

	it('sends no request when a save only changes the letter case of a tag', async () => {
		const user = userEvent.setup();
		const { save } = renderIt(['Fun']);
		await user.click(screen.getByRole('button', { name: 'Remove Fun tag' }));
		await user.type(input(), 'fun{Enter}');
		await save();
		expect(removeTags).not.toHaveBeenCalled();
		expect(addTags).not.toHaveBeenCalled();
	});

	it('shows the stored casing after a save that only changes the letter case', async () => {
		const user = userEvent.setup();
		const { save } = renderIt(['Fun']);
		await user.click(screen.getByRole('button', { name: 'Remove Fun tag' }));
		await user.type(input(), 'fun{Enter}');
		expect(screen.getByRole('button', { name: 'Remove fun tag' })).toBeInTheDocument();
		await save();
		expect(await screen.findByRole('button', { name: 'Remove Fun tag' })).toBeInTheDocument();
		expect(screen.queryByRole('button', { name: 'Remove fun tag' })).not.toBeInTheDocument();
	});

	it('sends the real adds and removes on save', async () => {
		const user = userEvent.setup();
		const { save } = renderIt(['old']);
		await user.click(screen.getByRole('button', { name: 'Remove old tag' }));
		await user.type(input(), 'new{Enter}');
		await save();
		expect(addTags).toHaveBeenCalledWith(expect.objectContaining({ body: { tags: ['new'] } }));
		expect(removeTags).toHaveBeenCalledWith(expect.objectContaining({ body: { tags: ['old'] } }));
	});

	it('keeps a tag that is added while a save runs unsaved, so the next save sends it', async () => {
		const user = userEvent.setup();
		const pendingAdd = deferred<Record<string, never>>();
		addTags.mockReturnValueOnce(pendingAdd.promise);
		const { save } = renderIt([]);
		await user.type(input(), 'first{Enter}');
		const saving = save();
		await user.type(input(), 'second{Enter}');
		pendingAdd.resolve({});
		await saving;
		expect(screen.getByRole('button', { name: 'Remove second tag' })).toBeInTheDocument();

		await save();
		expect(addTags).toHaveBeenCalledTimes(2);
		expect(addTags).toHaveBeenLastCalledWith(
			expect.objectContaining({ body: { tags: ['second'] } })
		);
	});

	describe('reload', () => {
		it('keeps a tag typed while the save runs, and after it', async () => {
			const user = userEvent.setup();
			const pendingAdd = deferred<Record<string, never>>();
			addTags.mockReturnValueOnce(pendingAdd.promise);
			const { save, load } = renderIt([]);
			await user.type(input(), 'first{Enter}');
			const saving = save();
			await user.type(input(), 'second{Enter}');
			await load(['first']);
			expect(chips()).toEqual(['first', 'second']);
			pendingAdd.resolve({});
			await saving;
			await load(['first']);
			expect(chips()).toEqual(['first', 'second']);

			await save();
			expect(addTags).toHaveBeenLastCalledWith(
				expect.objectContaining({ body: { tags: ['second'] } })
			);
		});

		it('keeps an unsaved removal', async () => {
			const user = userEvent.setup();
			const { save, load } = renderIt(['a', 'b']);
			await user.click(screen.getByRole('button', { name: 'Remove a tag' }));
			await load(['a', 'b']);
			expect(chips()).toEqual(['b']);
			await save();
			expect(removeTags).toHaveBeenCalledWith(expect.objectContaining({ body: { tags: ['a'] } }));
		});
	});

	describe('organization change', () => {
		it('drops the unsaved tags and input of the old organization', async () => {
			const user = userEvent.setup();
			const { save, load } = renderIt(['a']);
			await user.type(input(), 'mine{Enter}');
			await user.click(screen.getByRole('button', { name: 'Remove a tag' }));
			await user.type(input(), 'half');
			await load(['b'], 'other');
			expect(chips()).toEqual(['b']);
			expect(input().value).toBe('');
			await save();
			expect(addTags).not.toHaveBeenCalled();
			expect(removeTags).not.toHaveBeenCalled();
		});

		it('finishes a running save for the old slug without writing into the new one', async () => {
			const user = userEvent.setup();
			const pendingAdd = deferred<{ data: { name: string }[] }>();
			addTags.mockReturnValueOnce(pendingAdd.promise);
			const { save, load } = renderIt(['a']);
			await user.click(screen.getByRole('button', { name: 'Remove a tag' }));
			await user.type(input(), 'mine{Enter}');
			const saving = save();
			await load(['b'], 'other');
			pendingAdd.resolve({ data: [{ name: 'mine' }] });
			await expect(saving).resolves.toBe(true);
			expect(removeTags).toHaveBeenCalledWith(
				expect.objectContaining({ path: { slug: 'org' }, body: { tags: ['a'] } })
			);
			expect(chips()).toEqual(['b']);

			// Nothing from the old organization is unsaved in the new one.
			await save();
			expect(addTags).toHaveBeenCalledTimes(1);
			expect(removeTags).toHaveBeenCalledTimes(1);
		});

		it('reports a waiting save as not stored and sends nothing for it', async () => {
			const user = userEvent.setup();
			const pendingAdd = deferred<Record<string, never>>();
			addTags.mockReturnValueOnce(pendingAdd.promise);
			const { save, load } = renderIt([]);
			await user.type(input(), 'first{Enter}');
			const first = save();
			await user.type(input(), 'second{Enter}');
			const waiting = save();
			await load([], 'other');
			await user.type(input(), 'theirs{Enter}');
			pendingAdd.resolve({});
			await expect(first).resolves.toBe(true);
			await expect(waiting).resolves.toBe(false);
			expect(addTags).toHaveBeenCalledTimes(1);
		});
	});

	describe('save results', () => {
		it('sends an add once when two saves overlap', async () => {
			const user = userEvent.setup();
			const pendingAdd = deferred<Record<string, never>>();
			addTags.mockReturnValueOnce(pendingAdd.promise);
			const { save } = renderIt([]);
			await user.type(input(), 'first{Enter}');
			const first = save();
			const second = save();
			pendingAdd.resolve({});
			await expect(Promise.all([first, second])).resolves.toEqual([true, true]);
			expect(addTags).toHaveBeenCalledTimes(1);
		});

		it('runs a waiting save after the earlier one failed', async () => {
			const user = userEvent.setup();
			vi.spyOn(console, 'error').mockImplementation(() => undefined);
			addTags.mockRejectedValueOnce(new Error('offline'));
			const { save } = renderIt([]);
			await user.type(input(), 'first{Enter}');
			const first = save();
			const second = save();
			await expect(Promise.all([first, second])).resolves.toEqual([false, true]);
			expect(addTags).toHaveBeenCalledTimes(2);
		});

		it('sends only the remove again when the add succeeded and the remove was refused', async () => {
			const user = userEvent.setup();
			removeTags.mockResolvedValueOnce({ error: { detail: 'no' } });
			const { save } = renderIt(['old']);
			await user.click(screen.getByRole('button', { name: 'Remove old tag' }));
			await user.type(input(), 'new{Enter}');
			await expect(save()).resolves.toBe(false);
			await expect(save()).resolves.toBe(true);
			expect(addTags).toHaveBeenCalledTimes(1);
			expect(removeTags).toHaveBeenCalledTimes(2);
		});

		it('keeps a refused add unsaved and does not send the remove', async () => {
			const user = userEvent.setup();
			addTags.mockResolvedValueOnce({ error: { detail: 'no' } });
			const { save } = renderIt(['old']);
			await user.click(screen.getByRole('button', { name: 'Remove old tag' }));
			await user.type(input(), 'new{Enter}');
			await expect(save()).resolves.toBe(false);
			expect(removeTags).not.toHaveBeenCalled();
			await expect(save()).resolves.toBe(true);
			expect(addTags).toHaveBeenCalledTimes(2);
		});

		it('resolves to false when a request throws', async () => {
			const user = userEvent.setup();
			vi.spyOn(console, 'error').mockImplementation(() => undefined);
			addTags.mockRejectedValueOnce(new Error('offline'));
			const { save } = renderIt([]);
			await user.type(input(), 'new{Enter}');
			await expect(save()).resolves.toBe(false);
		});

		it('resolves to false without a token only when there are changes', async () => {
			const user = userEvent.setup();
			const { save } = renderIt([], null);
			await expect(save()).resolves.toBe(true);
			await user.type(input(), 'new{Enter}');
			await expect(save()).resolves.toBe(false);
			expect(addTags).not.toHaveBeenCalled();
		});

		it('shows the stored casing from the response, without adopting other tags', async () => {
			const user = userEvent.setup();
			addTags.mockResolvedValueOnce({ data: [{ name: 'Fun' }, { name: 'unknown' }] });
			const { save } = renderIt([]);
			await user.type(input(), 'fun{Enter}');
			await save();
			await waitFor(() => expect(chips()).toEqual(['Fun']));
		});
	});

	describe('search answers', () => {
		it('drops an older answer that arrives after a newer one, and keeps the spinner for the newer search', async () => {
			const user = userEvent.setup();
			const first = deferred<ReturnType<typeof answer>>();
			const second = deferred<ReturnType<typeof answer>>();
			listTags.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
			renderIt();

			await user.type(input(), 'a');
			await waitFor(() => expect(listTags).toHaveBeenCalledTimes(1));
			await user.type(input(), 'b');
			await waitFor(() => expect(listTags).toHaveBeenCalledTimes(2));
			expect(screen.getByTestId('tag-search-spinner')).toBeInTheDocument();

			// The older search ends first: its answer is stale and the spinner stays.
			first.resolve(answer(['stale-tag']));
			await Promise.resolve();
			await Promise.resolve();
			expect(screen.queryByRole('button', { name: 'stale-tag' })).not.toBeInTheDocument();
			expect(screen.getByTestId('tag-search-spinner')).toBeInTheDocument();

			second.resolve(answer(['ab-tag']));
			await screen.findByRole('button', { name: 'ab-tag' });
			expect(screen.queryByRole('button', { name: 'stale-tag' })).not.toBeInTheDocument();
			expect(screen.queryByTestId('tag-search-spinner')).not.toBeInTheDocument();
		});

		it('does not reopen the list when an answer arrives after the tag was added', async () => {
			const user = userEvent.setup();
			const pending = deferred<ReturnType<typeof answer>>();
			listTags.mockReturnValueOnce(pending.promise);
			renderIt();

			await user.type(input(), 'x');
			await waitFor(() => expect(listTags).toHaveBeenCalledTimes(1));
			await user.keyboard('{Enter}');
			expect(screen.queryByTestId('tag-search-spinner')).not.toBeInTheDocument();

			pending.resolve(answer(['xylophone']));
			await Promise.resolve();
			await Promise.resolve();
			expect(screen.queryByRole('button', { name: 'xylophone' })).not.toBeInTheDocument();
		});
	});
});
