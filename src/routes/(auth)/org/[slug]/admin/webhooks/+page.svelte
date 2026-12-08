<script lang="ts">
	import * as m from '$lib/paraglide/messages.js';
	import { resolve } from '$app/paths';
	import { tick } from 'svelte';
	import { SvelteSet } from 'svelte/reactivity';
	import { createMutation, createQuery, useQueryClient } from '@tanstack/svelte-query';
	import { Loader2, Plus, Webhook, WebhookOff } from '@lucide/svelte';
	import { toast } from 'svelte-sonner';
	import {
		organizationadminwebhooksDeleteDestination,
		organizationadminwebhooksDisableDestination,
		organizationadminwebhooksEnableDestination,
		organizationadminwebhooksListDestinations,
		organizationadminwebhooksTestDestination
	} from '$lib/api/generated/sdk.gen';
	import type { DestinationSchema, TestSendResultSchema } from '$lib/api/generated/types.gen';
	import { authStore } from '$lib/stores/auth.svelte';
	import PageHeader from '$lib/components/common/PageHeader.svelte';
	import EmptyState from '$lib/components/common/EmptyState.svelte';
	import { Alert, AlertDescription } from '$lib/components/ui/alert';
	import { Button } from '$lib/components/ui/button';
	import DestinationCard from '$lib/components/org-admin/webhooks/DestinationCard.svelte';
	import { unwrapWebhookResult, webhooksQueryKey } from '$lib/components/org-admin/webhooks/api';
	import { formErrorMessage } from '$lib/components/org-admin/webhooks/labels';
	import { MAX_DESTINATIONS, WebhookApiError, mapWebhookError } from '$lib/utils/webhooks';
	import type { PageData } from './$types';

	interface Props {
		data: PageData;
	}
	const { data }: Props = $props();

	const organization = $derived(data.organization);
	const slug = $derived(organization.slug);
	const accessToken = $derived(authStore.accessToken);
	const headers = $derived({ Authorization: `Bearer ${accessToken}` });
	const queryClient = useQueryClient();

	let testResults = $state<Record<string, TestSendResultSchema>>({});
	type PendingAction = 'test' | 'toggle' | 'delete';
	// One entry per in-flight action ("test:<id>"), so a second card's action never
	// clears the first card's guard.
	const pending = new SvelteSet<string>();
	const pendingKey = (action: PendingAction, id: string) => `${action}:${id}`;
	const isPending = (action: PendingAction, id: string) => pending.has(pendingKey(action, id));
	// Errors are kept per destination so one card's action never clears another's.
	let actionErrors = $state<Record<string, string>>({});

	function clearError(id: string): void {
		const { [id]: _removed, ...rest } = actionErrors;
		actionErrors = rest;
	}

	const listQuery = createQuery(() => ({
		queryKey: webhooksQueryKey(slug),
		queryFn: async (): Promise<DestinationSchema[]> =>
			unwrapWebhookResult(
				await organizationadminwebhooksListDestinations({ path: { slug }, headers })
			),
		enabled: !!accessToken,
		retry: false
	}));

	const destinations = $derived(listQuery.data ?? []);
	const atLimit = $derived(destinations.length >= MAX_DESTINATIONS);
	// A 404 on the list route means the platform flag is off (cached flag up to 5 min stale).
	const unavailable = $derived(
		listQuery.error instanceof WebhookApiError && listQuery.error.status === 404
	);
	// Cached data wins over a failed background refetch: keep showing the list.
	const loadFailed = $derived(listQuery.isError && !listQuery.data && !unavailable);

	function failure(id: string, error: unknown): void {
		const { formError } = mapWebhookError(error);
		actionErrors = {
			...actionErrors,
			[id]: formErrorMessage(formError?.kind ?? 'unknown')
		};
	}

	const invalidate = () => queryClient.invalidateQueries({ queryKey: webhooksQueryKey(slug) });

	const testMutation = createMutation(() => ({
		mutationFn: async (id: string) => {
			pending.add(pendingKey('test', id));
			clearError(id);
			const result = unwrapWebhookResult(
				await organizationadminwebhooksTestDestination({
					path: { slug, destination_id: id },
					headers
				})
			);
			return { id, result };
		},
		onSuccess: async ({ id, result }) => {
			testResults = { ...testResults, [id]: result };
			// A test can pause or fail the destination; refresh the badge. Awaited so the
			// pending flag (cleared in onSettled) outlives the refetch.
			await invalidate();
		},
		onError: (error, id) => failure(id, error),
		onSettled: (_data, _error, id) => void pending.delete(pendingKey('test', id))
	}));

	const toggleMutation = createMutation(() => ({
		mutationFn: async (d: DestinationSchema) => {
			pending.add(pendingKey('toggle', d.id as string));
			clearError(d.id as string);
			const call =
				d.enabled === false
					? organizationadminwebhooksEnableDestination
					: organizationadminwebhooksDisableDestination;
			return unwrapWebhookResult(
				await call({ path: { slug, destination_id: d.id as string }, headers })
			);
		},
		onSuccess: async (updated) => {
			toast.success(
				updated.enabled === false
					? m['orgAdminWebhooks.toast_disabled']()
					: m['orgAdminWebhooks.toast_enabled']()
			);
			// Awaited so the pending flag (cleared in onSettled) outlives the refetch.
			await invalidate();
		},
		onError: (error, d) => failure(d.id as string, error),
		onSettled: (_data, _error, d) => void pending.delete(pendingKey('toggle', d.id as string))
	}));

	const focusHeader = async () => {
		await tick();
		document.getElementById('webhooks-page-header')?.focus();
	};

	const deleteMutation = createMutation(() => ({
		mutationFn: async (id: string) => {
			pending.add(pendingKey('delete', id));
			clearError(id);
			const res = await organizationadminwebhooksDeleteDestination({
				path: { slug, destination_id: id },
				headers
			});
			if (res.error) throw new WebhookApiError(res.response?.status, res.error);
		},
		onSuccess: async (_data, id) => {
			// Drop the deleted card from the cache first: a failed refetch keeps cached data,
			// and the deleted destination must not stay on screen or count toward the limit.
			queryClient.setQueryData<DestinationSchema[]>(webhooksQueryKey(slug), (old) =>
				old?.filter((d) => d.id !== id)
			);
			await invalidate();
			toast.success(m['orgAdminWebhooks.toast_deleted']());
			// The deleted card is gone; keep focus on the page instead of <body>.
			await focusHeader();
		},
		// The error is shown inside the delete dialog (the card catches the rejection).
		// A local onError replaces the global "Action failed" toast.
		onError: () => undefined,
		onSettled: (_data, _error, id) => void pending.delete(pendingKey('delete', id))
	}));

	const editHref = (id: string | null | undefined) =>
		resolve('/(auth)/org/[slug]/admin/webhooks/[id]', { slug, id: id ?? '' });
	const newHref = $derived(resolve('/(auth)/org/[slug]/admin/webhooks/new', { slug }));
</script>

<svelte:head>
	<title>{m['orgAdminWebhooks.page_title']({ organizationName: organization.name })}</title>
</svelte:head>

<div class="space-y-6">
	{#snippet headerActions()}
		{#if !unavailable}
			{#if atLimit}
				<Button disabled class="w-full sm:w-auto">
					<Plus class="mr-2 h-4 w-4" aria-hidden="true" />
					{m['orgAdminWebhooks.add_button']()}
				</Button>
			{:else}
				<Button href={newHref} class="w-full sm:w-auto">
					<Plus class="mr-2 h-4 w-4" aria-hidden="true" />
					{m['orgAdminWebhooks.add_button']()}
				</Button>
			{/if}
		{/if}
	{/snippet}
	<PageHeader
		id="webhooks-page-header"
		tabindex={-1}
		volume="studio"
		kicker={organization.name}
		title={m['orgAdminWebhooks.title']()}
		subtitle={m['orgAdminWebhooks.subtitle']()}
		actions={headerActions}
	/>

	{#if atLimit && !unavailable}
		<p id="webhooks-limit-note" class="text-sm text-muted-foreground">
			{m['orgAdminWebhooks.limit_note']({ max: MAX_DESTINATIONS })}
		</p>
	{/if}

	{#if !accessToken || listQuery.isLoading}
		<div class="flex items-center justify-center py-12" role="status">
			<Loader2 class="h-8 w-8 animate-spin text-muted-foreground" aria-hidden="true" />
			<span class="sr-only">{m['orgAdminWebhooks.loading']()}</span>
		</div>
	{:else if unavailable}
		<EmptyState
			icon={WebhookOff}
			title={m['orgAdminWebhooks.unavailable_title']()}
			body={m['orgAdminWebhooks.unavailable_body']()}
		/>
	{:else if loadFailed}
		<Alert variant="destructive" data-testid="webhooks-load-error">
			<AlertDescription>
				{m['orgAdminWebhooks.load_failed']()}
				<Button variant="link" class="h-auto p-0" onclick={() => listQuery.refetch()}>
					{m['orgAdminWebhooks.retry']()}
				</Button>
			</AlertDescription>
		</Alert>
	{:else if destinations.length === 0}
		<EmptyState
			icon={Webhook}
			title={m['orgAdminWebhooks.empty_title']()}
			body={m['orgAdminWebhooks.empty_body']()}
		>
			{#snippet action()}
				<Button href={newHref}>{m['orgAdminWebhooks.add_button']()}</Button>
			{/snippet}
		</EmptyState>
	{:else}
		<ul class="space-y-4" aria-label={m['orgAdminWebhooks.list_label']()}>
			{#each destinations as destination (destination.id)}
				{@const id = destination.id as string}
				<li>
					<DestinationCard
						{destination}
						isOwner={data.isOwner}
						editHref={editHref(destination.id)}
						testResult={testResults[id] ?? null}
						testing={isPending('test', id)}
						toggling={isPending('toggle', id)}
						deleting={isPending('delete', id)}
						actionError={actionErrors[id] ?? null}
						onTest={() => testMutation.mutate(id)}
						onToggle={() => toggleMutation.mutate(destination)}
						onDelete={() => deleteMutation.mutateAsync(id)}
					/>
				</li>
			{/each}
		</ul>
	{/if}
</div>
