<script lang="ts">
	import { tick, untrack } from 'svelte';
	import { enhance } from '$app/forms';
	import type { SubmitFunction } from '@sveltejs/kit';
	import { Loader2 } from '@lucide/svelte';
	import { Button } from '$lib/components/ui/button';
	import PersonFields from './PersonFields.svelte';
	import {
		checkPerson,
		hasPersonErrors,
		isSamePerson,
		normalizePerson,
		personErrorText,
		type Person,
		type PersonErrors
	} from '$lib/day-member/person';
	import * as m from '$lib/paraglide/messages.js';

	/**
	 * The form posts to a form action (`action`, works without JavaScript), or
	 * hands the person to `onSave` for a client request. Exactly one of the two.
	 */
	type Target =
		| { action: string; hidden?: Record<string, string>; onSave?: never }
		| { onSave: (person: Person) => void | Promise<void>; action?: never; hidden?: never };

	type Props = Target & {
		idPrefix: string;
		/** Read once: remount the form to reset it. */
		initial: Person;
		/** The stored person: saving it again changes nothing, so nothing is sent. */
		current?: { fullName: string | null; email: string | null };
		changesLeft: number;
		/** Refusals of the server for these values. */
		serverErrors?: PersonErrors;
		/** No "Cancel" without it: a ticket with no person keeps the form open. */
		onCancel?: () => void;
	};
	const {
		idPrefix,
		initial,
		current,
		changesLeft,
		serverErrors,
		onCancel,
		action,
		hidden,
		onSave
	}: Props = $props();

	let person = $state(untrack(() => ({ ...initial })));
	let errors = $derived<PersonErrors>(serverErrors ?? {});
	let pending = $state(false);
	let unchanged = $state(false);
	let formElement = $state<HTMLFormElement | null>(null);

	async function focusFirstError(): Promise<void> {
		await tick();
		formElement?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
	}

	// Waits for `pending`: a disabled field cannot take the focus.
	$effect(() => {
		if (!pending && serverErrors && hasPersonErrors(serverErrors)) void focusFirstError();
	});

	/** Whether to send. The check runs on submit only, never while the user types. */
	function check(): boolean {
		errors = checkPerson(person);
		if (hasPersonErrors(errors)) {
			void focusFirstError();
			return false;
		}
		unchanged = !!current && isSamePerson(person, current);
		return !unchanged;
	}

	function fail(): void {
		errors = { form: 'save_failed' };
	}

	const submitAction: SubmitFunction = ({ cancel }) => {
		if (pending || !check()) return cancel();
		pending = true;
		return async ({ result, update }) => {
			try {
				// An unexpected error must not replace the page and lose the typed values.
				if (result.type === 'error') return fail();
				// The caller applies the result: a reload here could be throttled.
				await update({ reset: false, invalidateAll: false });
			} finally {
				pending = false;
			}
		};
	};

	async function submitCallback(event: SubmitEvent): Promise<void> {
		event.preventDefault();
		if (pending || !onSave || !check()) return;
		pending = true;
		try {
			await onSave(normalizePerson(person));
		} catch {
			fail();
		} finally {
			pending = false;
		}
	}

	function submitBehaviour(node: HTMLFormElement): () => void {
		if (action !== undefined) {
			const enhanced = enhance(node, submitAction);
			return () => enhanced.destroy();
		}
		node.addEventListener('submit', submitCallback);
		return () => node.removeEventListener('submit', submitCallback);
	}
</script>

<!-- novalidate: our own check gives the messages in the UI language. -->
<form
	bind:this={formElement}
	method="POST"
	{action}
	novalidate
	class="space-y-4"
	{@attach submitBehaviour}
>
	{#each Object.entries(hidden ?? {}) as [name, value] (name)}
		<input type="hidden" {name} {value} />
	{/each}

	<p class="text-sm text-muted-foreground">{m['dayMember.personDataHint']()}</p>

	<PersonFields
		{idPrefix}
		{person}
		{errors}
		disabled={pending}
		onChange={(next) => {
			person = next;
			unchanged = false;
		}}
	/>

	{#if errors.form}
		<p role="alert" class="text-sm text-destructive">{personErrorText(errors.form)}</p>
	{/if}

	<!-- Always in the DOM, so that a screen reader announces the new text. -->
	<p role="status" class="text-sm font-medium empty:sr-only">
		{unchanged ? m['dayMember.unchangedPerson']() : ''}
	</p>

	<div class="space-y-1 text-sm text-muted-foreground">
		{#if current?.email}
			<p>{m['dayMember.changeHint']()}</p>
		{/if}
		<p>{m['dayMember.changesLeft']({ count: changesLeft })}</p>
	</div>

	<div class="flex flex-col gap-2 sm:flex-row">
		<Button type="submit" disabled={pending} class="min-h-11 gap-2">
			{#if pending}
				<Loader2 class="h-4 w-4 animate-spin" aria-hidden="true" />
			{/if}
			{m['dayMember.savePerson']()}
		</Button>
		{#if onCancel}
			<Button
				type="button"
				variant="outline"
				class="min-h-11"
				disabled={pending}
				onclick={onCancel}
			>
				{m['dayMember.cancelChange']()}
			</Button>
		{/if}
	</div>
</form>
