<script lang="ts">
	import { untrack } from 'svelte';
	import * as m from '$lib/paraglide/messages.js';
	import { Hash } from '@lucide/svelte';
	import {
		organizationadminmembersAddTags,
		organizationadminmembersRemoveTags,
		tagListTags
	} from '$lib/api/generated/sdk.gen';
	import {
		cleanTagName,
		dedupeTags,
		diffTags,
		hasTag,
		keepStoredCasing,
		rebaseTags,
		tagKey
	} from '$lib/utils/tags';

	interface Props {
		slug: string;
		accessToken: string | null;
		initialTags: string[];
		/** The save function resolves to false when a tag change is not stored. */
		onRegisterSave?: (saveFn: () => Promise<boolean>) => void;
	}

	const { slug, accessToken, initialTags: initialTagsProp, onRegisterSave }: Props = $props();

	let tags = $state<string[]>([...initialTagsProp]);
	let savedTags = $state<string[]>([...initialTagsProp]);
	let tagInput = $state('');
	let tagSuggestions = $state<string[]>([]);
	let showTagSuggestions = $state(false);
	let isLoadingTagSuggestions = $state(false);
	let tagSearchTimeout: ReturnType<typeof setTimeout> | null = null;
	// Counts every search start and every search end. An answer is stale when it differs.
	let searchSeq = 0;

	// The organization that `tags` and `savedTags` belong to.
	let loadedSlug = untrack(() => slug);
	// The last save call. The next one starts after it.
	let lastSave: Promise<boolean> | null = null;

	// Sync when parent data changes. A reload keeps the unsaved edits; another
	// organization (the page reuses this component) starts from its own tags.
	$effect(() => {
		const nextSlug = slug;
		const next = [...initialTagsProp];
		untrack(() => {
			if (nextSlug === loadedSlug) {
				tags = rebaseTags(savedTags, tags, next);
			} else {
				loadedSlug = nextSlug;
				tags = next;
				clearTagInput();
			}
			savedTags = next;
		});
	});

	/**
	 * Fetch tag suggestions from API
	 */
	async function fetchTagSuggestions(search: string): Promise<void> {
		if (!search.trim()) {
			searchSeq++;
			isLoadingTagSuggestions = false;
			tagSuggestions = [];
			showTagSuggestions = false;
			return;
		}

		const seq = ++searchSeq;
		isLoadingTagSuggestions = true;

		try {
			const response = await tagListTags({
				query: { search: search.trim() }
			});

			// Drop the answer when a newer search started or the input changed meanwhile.
			if (seq !== searchSeq || search !== tagInput) return;

			if (response.data?.results) {
				tagSuggestions = response.data.results
					.map((tag) => tag.name)
					.filter((tagName) => !hasTag(tags, tagName));
				showTagSuggestions = tagSuggestions.length > 0;
			}
		} catch (error) {
			console.error('Failed to fetch tag suggestions:', error);
			if (seq !== searchSeq) return;
			tagSuggestions = [];
		} finally {
			if (seq === searchSeq) isLoadingTagSuggestions = false;
		}
	}

	/**
	 * Handle tag input changes (with debouncing)
	 */
	function handleTagInput(e: Event): void {
		const target = e.target as HTMLInputElement;
		const value = target.value;
		tagInput = value;

		if (tagSearchTimeout) {
			clearTimeout(tagSearchTimeout);
		}

		tagSearchTimeout = setTimeout(() => {
			fetchTagSuggestions(value);
		}, 300);
	}

	/**
	 * Add tag
	 */
	function addTag(tag?: string): void {
		const cleaned = cleanTagName(tag ?? tagInput);
		if (!cleaned) return;

		// A typed name that matches a suggestion uses the suggestion's casing.
		const key = tagKey(cleaned);
		const tagToAdd = tagSuggestions.find((s) => tagKey(s) === key) ?? cleaned;

		if (!hasTag(tags, tagToAdd)) {
			tags = [...tags, tagToAdd];
		}
		clearTagInput();
	}

	/**
	 * Empty the input and end any search: a late answer must not reopen the list.
	 */
	function clearTagInput(): void {
		if (tagSearchTimeout) {
			clearTimeout(tagSearchTimeout);
			tagSearchTimeout = null;
		}
		searchSeq++;
		isLoadingTagSuggestions = false;
		tagInput = '';
		tagSuggestions = [];
		showTagSuggestions = false;
	}

	/**
	 * Remove tag
	 */
	function removeTag(tag: string): void {
		tags = tags.filter((t) => t !== tag);
	}

	/**
	 * Save tag associations (add/remove tags).
	 * Called by the parent form on submission via registered callback.
	 * Calls run one after the other. Resolves to false when a change is not stored.
	 */
	function saveTagAssociations(): Promise<boolean> {
		const slugAtCall = loadedSlug;
		const { added, removed } = diffTags(savedTags, tags);
		const hadChanges = added.length + removed.length > 0;
		// A waiting call whose organization is gone cannot send its changes.
		const run = (): Promise<boolean> =>
			slugAtCall === loadedSlug ? sendTagChanges() : Promise.resolve(!hadChanges);
		lastSave = lastSave ? lastSave.then(run) : run();
		return lastSave;
	}

	/** Sends the changes that are unsaved now. Never rejects. */
	async function sendTagChanges(): Promise<boolean> {
		const target = loadedSlug;
		const { added, removed } = diffTags(savedTags, tags);

		if (added.length + removed.length > 0) {
			if (!accessToken) return false;
			const options = {
				path: { slug: target },
				headers: { Authorization: `Bearer ${accessToken}` }
			};

			try {
				if (added.length > 0) {
					const response = await organizationadminmembersAddTags({
						...options,
						body: { tags: added }
					});
					if (response.error) return false;
					if (target === loadedSlug) {
						applySaved(dedupeTags([...savedTags, ...added]), response.data);
					}
				}

				if (removed.length > 0) {
					const response = await organizationadminmembersRemoveTags({
						...options,
						body: { tags: removed }
					});
					if (response.error) return false;
					if (target === loadedSlug) {
						applySaved(
							savedTags.filter((tag) => !hasTag(removed, tag)),
							response.data
						);
					}
				}
			} catch (error) {
				console.error('Failed to save tags:', error);
				return false;
			}
		}

		// A case-only edit sent no request: show the casing the backend keeps.
		if (target === loadedSlug) tags = keepStoredCasing(tags, savedTags);
		return true;
	}

	/** Takes over `saved`; the list in the response gives only the stored casing. */
	function applySaved(saved: string[], response: { name: string }[] | undefined): void {
		const stored = response?.map((tag) => tag.name) ?? [];
		savedTags = keepStoredCasing(saved, stored);
		tags = keepStoredCasing(tags, stored);
	}

	// Register the save function with the parent
	$effect(() => {
		onRegisterSave?.(saveTagAssociations);
	});
</script>

<div class="space-y-2">
	<label for="tags-input" class="block text-sm font-medium">
		<span class="flex items-center gap-2">
			<Hash class="h-4 w-4" aria-hidden="true" />
			{m['orgTagManager.tagsLabel']()}
		</span>
	</label>
	<div class="flex gap-2">
		<div class="relative flex-1">
			<input
				id="tags-input"
				type="text"
				value={tagInput}
				oninput={handleTagInput}
				onkeydown={(e) => {
					if (e.key === 'Enter') {
						e.preventDefault();
						addTag();
					}
				}}
				onfocus={() => {
					if (tagInput.trim() && tagSuggestions.length > 0) {
						showTagSuggestions = true;
					}
				}}
				onblur={() => {
					setTimeout(() => {
						showTagSuggestions = false;
					}, 200);
				}}
				placeholder={m['orgTagManager.addTagsPlaceholder']()}
				class="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm transition-colors placeholder:text-muted-foreground focus:border-ring focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2"
				autocomplete="off"
			/>

			{#if showTagSuggestions && tagSuggestions.length > 0}
				<div
					class="absolute z-10 mt-1 max-h-60 w-full overflow-auto rounded-md border border-input bg-popover text-popover-foreground shadow-md"
				>
					{#each tagSuggestions as suggestion (suggestion)}
						<button
							type="button"
							onclick={() => addTag(suggestion)}
							class="flex w-full cursor-pointer items-center px-3 py-2 text-left text-sm transition-colors hover:bg-accent hover:text-accent-foreground"
						>
							<Hash class="mr-2 h-3 w-3" aria-hidden="true" />
							{suggestion}
						</button>
					{/each}
				</div>
			{/if}

			{#if isLoadingTagSuggestions}
				<div
					data-testid="tag-search-spinner"
					class="pointer-events-none absolute inset-y-0 right-0 flex items-center pr-3"
				>
					<svg
						class="h-4 w-4 animate-spin text-muted-foreground"
						xmlns="http://www.w3.org/2000/svg"
						fill="none"
						viewBox="0 0 24 24"
						aria-hidden="true"
					>
						<circle
							class="opacity-25"
							cx="12"
							cy="12"
							r="10"
							stroke="currentColor"
							stroke-width="4"
						/>
						<path
							class="opacity-75"
							fill="currentColor"
							d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
						/>
					</svg>
				</div>
			{/if}
		</div>
		<button
			type="button"
			onclick={() => addTag()}
			class="rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
		>
			{m['orgTagManager.add']()}
		</button>
	</div>
	{#if tags.length > 0}
		<div class="flex flex-wrap gap-2">
			{#each tags as tag (tag)}
				<span
					class="inline-flex max-w-full items-center gap-1 rounded-full bg-muted px-3 py-1 text-sm"
				>
					<span class="min-w-0 [overflow-wrap:anywhere]">{tag}</span>
					<button
						type="button"
						onclick={() => removeTag(tag)}
						class="ml-1 shrink-0 rounded-full p-0.5 transition-colors hover:bg-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
						aria-label={m['orgTagManager.removeTag']({ tag })}
					>
						<svg
							class="h-3 w-3"
							fill="none"
							stroke="currentColor"
							viewBox="0 0 24 24"
							aria-hidden="true"
						>
							<path
								stroke-linecap="round"
								stroke-linejoin="round"
								stroke-width="2"
								d="M6 18L18 6M6 6l12 12"
							/>
						</svg>
					</button>
				</span>
			{/each}
		</div>
	{/if}
</div>
