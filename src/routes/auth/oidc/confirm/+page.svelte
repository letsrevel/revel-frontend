<script lang="ts">
	import { onMount } from 'svelte';
	import { dev } from '$app/environment';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { authOidcConfirm, authOidcConfirmDescribe } from '$lib/api/client';
	import * as m from '$lib/paraglide/messages.js';
	import PageHeader from '$lib/components/common/PageHeader.svelte';
	import { Button } from '$lib/components/ui/button';
	import { isSafeHandoffUrl } from '$lib/utils/oidc-confirm';

	type Described = { tenantHost: string; organizationName: string; email: string };
	type Phase = 'loading' | 'ready' | 'confirming' | 'error';

	let phase = $state<Phase>('loading');
	let described = $state<Described | null>(null);

	// The pending token stays in this closure variable only: never in state, storage or the URL.
	let pendingToken: string | null = null;
	let submitted = false;

	function isDescription(value: unknown): value is {
		tenant_host: string;
		organization_name: string;
		email: string;
	} {
		if (typeof value !== 'object' || value === null) return false;
		const v = value as Record<string, unknown>;
		return (
			typeof v.tenant_host === 'string' &&
			v.tenant_host !== '' &&
			typeof v.organization_name === 'string' &&
			typeof v.email === 'string'
		);
	}

	onMount(() => {
		const token = new URLSearchParams(window.location.search).get('token');
		// Take the token out of the history entry. Raw history API on purpose: $app/navigation's
		// replaceState throws in DEV when called from onMount before the router is initialized.
		window.history.replaceState(window.history.state, '', resolve('/auth/oidc/confirm', {}));

		if (!token) {
			phase = 'error';
			return;
		}
		pendingToken = token;
		void describe(token);
	});

	async function describe(token: string): Promise<void> {
		try {
			const res = await authOidcConfirmDescribe({ body: { token } });
			if (res.error !== undefined || !isDescription(res.data)) {
				phase = 'error';
				return;
			}
			described = {
				tenantHost: res.data.tenant_host,
				organizationName: res.data.organization_name,
				email: res.data.email
			};
			phase = 'ready';
		} catch {
			phase = 'error';
		}
	}

	async function confirm(): Promise<void> {
		if (submitted || phase !== 'ready' || !pendingToken || !described) return;
		submitted = true;
		phase = 'confirming';
		const host = described.tenantHost;
		try {
			const res = await authOidcConfirm({ body: { token: pendingToken } });
			const redirectUrl = res.data?.redirect_url;
			if (
				res.error !== undefined ||
				typeof redirectUrl !== 'string' ||
				!isSafeHandoffUrl(redirectUrl, host, dev)
			) {
				pendingToken = null;
				phase = 'error';
				return;
			}
			pendingToken = null;
			// External navigation to the tenant domain.
			window.location.assign(redirectUrl);
		} catch {
			pendingToken = null;
			phase = 'error';
		}
	}

	function cancel(): void {
		pendingToken = null;
		void goto(resolve('/(public)/login', {}));
	}
</script>

<svelte:head>
	<title>{m['oidcConfirm.metaTitle']()}</title>
	<meta name="referrer" content="no-referrer" />
	<meta name="robots" content="noindex" />
</svelte:head>

<main id="main-content" class="container mx-auto max-w-md px-4 py-16">
	{#if phase === 'loading'}
		<p class="text-center text-muted-foreground" role="status">{m['oidcConfirm.loading']()}</p>
	{:else if phase === 'error'}
		<div role="alert" class="space-y-4">
			<PageHeader
				volume="celebration"
				kicker={m['oidcConfirm.kicker']()}
				title={m['oidcConfirm.errorTitle']()}
				subtitle={m['oidcConfirm.errorBody']()}
			/>
			<a
				href={resolve('/(public)/login', {})}
				class="inline-block text-primary underline-offset-4 hover:underline"
			>
				{m['oidcConfirm.errorLink']()}
			</a>
		</div>
	{:else if described}
		<div class="space-y-6">
			<PageHeader
				volume="celebration"
				kicker={m['oidcConfirm.kicker']()}
				title={m['oidcConfirm.title']()}
			/>

			<dl class="space-y-4 rounded-lg border bg-card p-4 text-card-foreground">
				<div>
					<dt class="text-sm font-medium text-muted-foreground">{m['oidcConfirm.hostLabel']()}</dt>
					<dd class="mt-1 break-all font-mono text-xl font-bold" data-testid="oidc-confirm-host">
						{described.tenantHost}
					</dd>
				</div>
				<div>
					<dt class="text-sm font-medium text-muted-foreground">
						{m['oidcConfirm.accountLabel']()}
					</dt>
					<dd class="mt-1 break-all font-medium">{described.email}</dd>
				</div>
				<div>
					<dt class="text-xs text-muted-foreground">{m['oidcConfirm.organizationLabel']()}</dt>
					<dd class="text-sm text-muted-foreground">{described.organizationName}</dd>
				</div>
			</dl>

			<p class="text-sm">{m['oidcConfirm.warning']()}</p>

			<div class="flex flex-col gap-3 sm:flex-row-reverse">
				<Button
					class="h-auto min-h-10 w-full whitespace-normal break-all sm:flex-1"
					disabled={phase === 'confirming'}
					aria-busy={phase === 'confirming'}
					onclick={confirm}
				>
					{phase === 'confirming'
						? m['oidcConfirm.confirming']()
						: m['oidcConfirm.confirmButton']({ host: described.tenantHost })}
				</Button>
				<Button
					variant="outline"
					class="w-full sm:flex-1"
					disabled={phase === 'confirming'}
					onclick={cancel}
				>
					{m['oidcConfirm.cancelButton']()}
				</Button>
			</div>
		</div>
	{/if}
</main>
