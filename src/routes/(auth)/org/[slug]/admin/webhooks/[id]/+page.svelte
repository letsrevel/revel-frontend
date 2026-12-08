<script lang="ts">
	import * as m from '$lib/paraglide/messages.js';
	import { resolve } from '$app/paths';
	import { createMutation, createQuery, useQueryClient } from '@tanstack/svelte-query';
	import { ArrowLeft, Loader2, WebhookOff } from '@lucide/svelte';
	import { toast } from 'svelte-sonner';
	import {
		organizationadminwebhooksGetDestinationDetail,
		organizationadminwebhooksUpdateDestination
	} from '$lib/api/generated/sdk.gen';
	import type { DestinationSchema } from '$lib/api/generated/types.gen';
	import { authStore } from '$lib/stores/auth.svelte';
	import PageHeader from '$lib/components/common/PageHeader.svelte';
	import EmptyState from '$lib/components/common/EmptyState.svelte';
	import { Alert, AlertDescription } from '$lib/components/ui/alert';
	import { Button } from '$lib/components/ui/button';
	import DestinationForm from '$lib/components/org-admin/webhooks/DestinationForm.svelte';
	import {
		attendeeNamesTermsQueryOptions,
		eventTypesQueryOptions,
		unwrapWebhookResult,
		webhooksQueryKey
	} from '$lib/components/org-admin/webhooks/api';
	import {
		WebhookApiError,
		buildUpdatePayload,
		isBlockedForStaff,
		isLockedByRevel,
		isSupportedProvider,
		mapWebhookError,
		type DestinationFormValues,
		type MappedWebhookError
	} from '$lib/utils/webhooks';
	import type { PageData } from './$types';

	interface Props {
		data: PageData;
	}
	const { data }: Props = $props();

	const organization = $derived(data.organization);
	const slug = $derived(organization.slug);
	const destinationId = $derived(data.destinationId);
	const accessToken = $derived(authStore.accessToken);
	const headers = $derived({ Authorization: `Bearer ${accessToken}` });
	const queryClient = useQueryClient();

	let errors = $state<MappedWebhookError | null>(null);
	let form = $state<ReturnType<typeof DestinationForm> | null>(null);

	const detailQuery = createQuery(() => ({
		queryKey: [...webhooksQueryKey(slug), destinationId],
		queryFn: async (): Promise<DestinationSchema> =>
			unwrapWebhookResult(
				await organizationadminwebhooksGetDestinationDetail({
					path: { slug, destination_id: destinationId },
					headers
				})
			),
		enabled: !!accessToken,
		retry: false
	}));
	const eventTypesQuery = createQuery(() => eventTypesQueryOptions(slug, accessToken));
	const termsQuery = createQuery(() => attendeeNamesTermsQueryOptions(slug, accessToken));

	const listHref = $derived(resolve('/(auth)/org/[slug]/admin/webhooks', { slug }));
	const destination = $derived(detailQuery.data);
	// A 404, or a 422 for an id that is not a UUID, both mean "no such destination".
	const notFound = $derived(
		detailQuery.error instanceof WebhookApiError &&
			(detailQuery.error.status === 404 || detailQuery.error.status === 422)
	);
	// Cached data wins over a failed background refetch: keep showing the form.
	const loadFailed = $derived(
		(detailQuery.isError && !detailQuery.data && !notFound) ||
			(eventTypesQuery.isError && !eventTypesQuery.data && !eventTypesQuery.isFetching)
	);
	const loading = $derived(
		!accessToken || detailQuery.isLoading || eventTypesQuery.isLoading || termsQuery.isLoading
	);

	const showDestination = $derived(!loading && !notFound && !loadFailed && !!destination);

	const updateMutation = createMutation(() => ({
		mutationFn: async (values: DestinationFormValues) => {
			if (!destination) throw new WebhookApiError(undefined, null);
			return unwrapWebhookResult(
				await organizationadminwebhooksUpdateDestination({
					path: { slug, destination_id: destinationId },
					body: buildUpdatePayload(values, destination),
					headers
				})
			);
		},
		onSuccess: async () => {
			errors = null;
			// The secrets were sent; empty the inputs so they do not linger in the DOM.
			form?.clearSecrets();
			await queryClient.invalidateQueries({ queryKey: webhooksQueryKey(slug) });
			toast.success(m['orgAdminWebhooks.toast_saved']());
		},
		onError: (error: unknown, values: DestinationFormValues) => {
			errors = mapWebhookError(error, {
				provider: isSupportedProvider(values.provider) ? values.provider : undefined
			});
		}
	}));
</script>

<svelte:head>
	<title>{m['orgAdminWebhooks.edit_page_title']({ organizationName: organization.name })}</title>
</svelte:head>

<div class="space-y-6">
	<Button variant="ghost" size="sm" href={listHref} class="-ml-3">
		<ArrowLeft aria-hidden="true" />
		{m['orgAdminWebhooks.back_to_list']()}
	</Button>

	{#if showDestination && destination}
		<PageHeader
			volume="studio"
			kicker={organization.name}
			title={destination.name}
			subtitle={m['orgAdminWebhooks.edit_subtitle']()}
		/>
	{:else}
		<PageHeader volume="studio" kicker={organization.name} title={m['orgAdminWebhooks.title']()} />
	{/if}

	{#if loading}
		<div class="flex items-center justify-center py-12" role="status">
			<Loader2 class="h-8 w-8 animate-spin text-muted-foreground" aria-hidden="true" />
			<span class="sr-only">{m['orgAdminWebhooks.loading']()}</span>
		</div>
	{:else if notFound}
		<EmptyState
			icon={WebhookOff}
			title={m['orgAdminWebhooks.not_found_title']()}
			body={m['orgAdminWebhooks.not_found_body']()}
		>
			{#snippet action()}
				<Button href={listHref}>{m['orgAdminWebhooks.back_to_list']()}</Button>
			{/snippet}
		</EmptyState>
	{:else if loadFailed || !destination}
		<Alert variant="destructive" data-testid="webhooks-load-error">
			<AlertDescription>
				{m['orgAdminWebhooks.load_failed']()}
				<Button
					variant="link"
					class="h-auto p-0"
					onclick={() => {
						void detailQuery.refetch();
						void eventTypesQuery.refetch();
					}}
				>
					{m['orgAdminWebhooks.retry']()}
				</Button>
			</AlertDescription>
		</Alert>
	{:else if !isSupportedProvider(destination.provider)}
		<div
			class="relative w-full rounded-lg border bg-background p-4 text-sm text-foreground"
			data-testid="unsupported-provider"
		>
			{m['orgAdminWebhooks.unsupported_provider']()}
		</div>
	{:else}
		{#if isLockedByRevel(destination)}
			<div
				class="relative w-full rounded-lg border bg-background p-4 text-sm text-foreground"
				data-testid="locked-by-revel"
			>
				{m['orgAdminWebhooks.card_locked_by_revel']()}
			</div>
		{:else if isBlockedForStaff(destination, data.isOwner)}
			<div
				class="relative w-full rounded-lg border border-highlight bg-background p-4 text-sm text-foreground"
				data-testid="owner-review"
			>
				<span class="font-medium">{m['orgAdminWebhooks.card_owner_review']()}</span>
				{m['orgAdminWebhooks.card_owner_review_staff']()}
			</div>
		{:else}
			{#key destination.id}
				<DestinationForm
					bind:this={form}
					mode="edit"
					initial={destination}
					eventTypes={eventTypesQuery.data ?? []}
					terms={termsQuery.data ?? null}
					submitting={updateMutation.isPending}
					{errors}
					cancelHref={listHref}
					onSubmit={(values) => updateMutation.mutate(values)}
				/>
			{/key}
		{/if}
	{/if}
</div>
