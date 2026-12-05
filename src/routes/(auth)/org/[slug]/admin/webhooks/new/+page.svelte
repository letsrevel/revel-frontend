<script lang="ts">
	import * as m from '$lib/paraglide/messages.js';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { createMutation, createQuery, useQueryClient } from '@tanstack/svelte-query';
	import { ArrowLeft, Loader2 } from '@lucide/svelte';
	import { toast } from 'svelte-sonner';
	import {
		organizationadminwebhooksCreateDestination,
		organizationadminwebhooksGetAttendeeNamesTerms,
		organizationadminwebhooksListEventTypes
	} from '$lib/api/generated/sdk.gen';
	import type { AttendeeNamesTermsSchema } from '$lib/api/generated/types.gen';
	import { authStore } from '$lib/stores/auth.svelte';
	import PageHeader from '$lib/components/common/PageHeader.svelte';
	import { Alert, AlertDescription } from '$lib/components/ui/alert';
	import { Button } from '$lib/components/ui/button';
	import DestinationForm from '$lib/components/org-admin/webhooks/DestinationForm.svelte';
	import { unwrapWebhookResult, webhooksQueryKey } from '$lib/components/org-admin/webhooks/api';
	import {
		buildCreatePayload,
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
	const accessToken = $derived(authStore.accessToken);
	const headers = $derived({ Authorization: `Bearer ${accessToken}` });
	const queryClient = useQueryClient();

	let errors = $state<MappedWebhookError | null>(null);

	const eventTypesQuery = createQuery(() => ({
		queryKey: [...webhooksQueryKey(slug), 'event-types'],
		queryFn: async (): Promise<string[]> =>
			unwrapWebhookResult(
				await organizationadminwebhooksListEventTypes({ path: { slug }, headers })
			),
		enabled: !!accessToken,
		retry: false
	}));
	const termsQuery = createQuery(() => ({
		queryKey: [...webhooksQueryKey(slug), 'attendee-names-terms'],
		queryFn: async (): Promise<AttendeeNamesTermsSchema> =>
			unwrapWebhookResult(
				await organizationadminwebhooksGetAttendeeNamesTerms({ path: { slug }, headers })
			),
		enabled: !!accessToken,
		retry: false
	}));

	const listHref = $derived(resolve('/(auth)/org/[slug]/admin/webhooks', { slug }));

	const createMutationState = createMutation(() => ({
		mutationFn: async (values: DestinationFormValues) =>
			unwrapWebhookResult(
				await organizationadminwebhooksCreateDestination({
					path: { slug },
					body: buildCreatePayload(values),
					headers
				})
			),
		onSuccess: async () => {
			errors = null;
			await queryClient.invalidateQueries({ queryKey: webhooksQueryKey(slug) });
			toast.success(m['orgAdminWebhooks.toast_created']());
			await goto(resolve('/(auth)/org/[slug]/admin/webhooks', { slug }));
		},
		onError: (error: unknown, values: DestinationFormValues) => {
			errors = mapWebhookError(error, { provider: values.provider });
		}
	}));

	const eventTypesFailed = $derived(eventTypesQuery.isError && !eventTypesQuery.isFetching);
</script>

<svelte:head>
	<title>{m['orgAdminWebhooks.new_page_title']({ organizationName: organization.name })}</title>
</svelte:head>

<div class="space-y-6">
	<Button variant="ghost" size="sm" href={listHref} class="-ml-3">
		<ArrowLeft aria-hidden="true" />
		{m['orgAdminWebhooks.back_to_list']()}
	</Button>
	<PageHeader
		volume="studio"
		kicker={organization.name}
		title={m['orgAdminWebhooks.new_title']()}
		subtitle={m['orgAdminWebhooks.new_subtitle']()}
	/>

	{#if eventTypesQuery.isLoading || termsQuery.isLoading}
		<div class="flex items-center justify-center py-12" role="status">
			<Loader2 class="h-8 w-8 animate-spin text-muted-foreground" aria-hidden="true" />
			<span class="sr-only">{m['orgAdminWebhooks.loading']()}</span>
		</div>
	{:else if eventTypesFailed}
		<Alert variant="destructive" data-testid="webhooks-load-error">
			<AlertDescription>
				{m['orgAdminWebhooks.load_failed']()}
				<Button variant="link" class="h-auto p-0" onclick={() => eventTypesQuery.refetch()}>
					{m['orgAdminWebhooks.retry']()}
				</Button>
			</AlertDescription>
		</Alert>
	{:else}
		<DestinationForm
			mode="create"
			eventTypes={eventTypesQuery.data ?? []}
			terms={termsQuery.data ?? null}
			submitting={createMutationState.isPending}
			{errors}
			cancelHref={listHref}
			onSubmit={(values) => createMutationState.mutate(values)}
		/>
	{/if}
</div>
