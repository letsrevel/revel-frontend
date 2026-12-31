<script lang="ts">
	import { onDestroy, untrack } from 'svelte';
	import { page as appPage } from '$app/state';
	import { withSiteName } from '$lib/seo/tenant';
	import * as m from '$lib/paraglide/messages.js';
	import type { PageData } from './$types';
	import { afterNavigate, goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { loginHref, safeReturnUrl } from '$lib/utils/safe-redirect';
	import { Button } from '$lib/components/ui/button';
	import { Card, CardContent } from '$lib/components/ui/card';
	import { Calendar, CheckCircle, Loader2, Ticket } from '@lucide/svelte';
	import { createMutation } from '@tanstack/svelte-query';
	import { eventpublicdiscoveryClaimInvitation } from '$lib/api/generated/sdk.gen';
	import { authStore } from '$lib/stores/auth.svelte';
	import { toast } from 'svelte-sonner';
	import { getExpirationDisplay, formatTokenUsage } from '$lib/utils/tokens';
	import { formatEventDate } from '$lib/utils/date';
	import { backendMessage } from '$lib/utils/api-error-detail';
	import { forgetPendingEventToken } from '$lib/utils/pending-event-token';
	import Sticker from '$lib/components/brand/Sticker.svelte';
	import EndedInvitationAnswer from '$lib/components/events/EndedInvitationAnswer.svelte';
	import PageHeader from '$lib/components/common/PageHeader.svelte';
	import { getImageUrl } from '$lib/utils/url';

	const { data }: { data: PageData } = $props();

	const token = $derived(data.token);
	const rejection = $derived(data.rejection);
	// The schema marks id as nullable, but the preview endpoint always returns
	// it; the URL param is the authoritative fallback.
	const tokenId = $derived(token?.id ?? data.tokenId);
	const isAuthenticated = $derived(authStore.isAuthenticated);
	const accessToken = $derived(authStore.accessToken);

	// Where "Not now" leads back to: the page the sign-in flow came from. Only a
	// same-origin path is honoured; anything else hides the link.
	const notNowHref = $derived(safeReturnUrl(appPage.url.searchParams.get('returnUrl'), '') || null);

	// On the live invitation, "Not now" keeps the token for the event page, so a
	// private event stays visible. Only for this invitation's own event page (exact
	// path) and its questionnaires: the token must never travel to another event (or to another
	// organization's host).
	// Edits the query string only: the path is never re-parsed (`/.//host`
	// would turn into `//host`).
	const notNowLink = $derived.by(() => {
		const back = notNowHref;
		if (!back || !token) return back;
		const ownEventPath = resolve('/(public)/events/[org_slug]/[event_slug]', {
			org_slug: token.organization_slug,
			event_slug: token.event_slug
		});
		const hashAt = back.indexOf('#');
		const beforeHash = hashAt === -1 ? back : back.slice(0, hashAt);
		const hash = hashAt === -1 ? '' : back.slice(hashAt);
		const queryAt = beforeHash.indexOf('?');
		const path = queryAt === -1 ? beforeHash : beforeHash.slice(0, queryAt);
		// One plain id: `..` or `%2e%2e` in a longer path could lead to another event.
		const questionnaires = `${ownEventPath}/questionnaire/`;
		const ownQuestionnaire =
			path.startsWith(questionnaires) && /^[\w-]+$/.test(path.slice(questionnaires.length));
		if (path !== ownEventPath && !ownQuestionnaire) return back;
		const query = queryAt === -1 ? '' : beforeHash.slice(queryAt + 1);
		const pairs = query.split('&').filter((pair) => pair !== '');
		if (pairs.some((pair) => pair.startsWith('et=') && pair.length > 3)) return back;
		// An empty `et` / `et=` is no token: replace it rather than add a second one.
		const kept = pairs.filter((pair) => pair !== 'et' && pair !== 'et=');
		kept.push(`et=${encodeURIComponent(tokenId)}`);
		return `${path}?${kept.join('&')}${hash}`;
	});

	/**
	 * What one claim acts on, captured when the user clicks. The page component
	 * is reused when the route param changes, so the callbacks must not read
	 * `tokenId` or `token` again after the request.
	 */
	interface ClaimTarget {
		id: string;
		orgSlug: string;
		eventSlug: string;
		/** The navigation count at click time; the redirect only runs while it is current. */
		navigation: number;
	}

	// Counts navigations, so "the user moved on" includes a change of link on
	// this page and leaving it. afterNavigate stops when the page unmounts, so
	// leaving for another route also counts here.
	let navigationCount = 0;
	afterNavigate(() => {
		navigationCount += 1;
	});
	onDestroy(() => {
		navigationCount += 1;
	});

	// Claim mutation
	const claimMutation = createMutation(() => ({
		mutationFn: async (target: ClaimTarget) => {
			const response = await eventpublicdiscoveryClaimInvitation({
				path: { token: target.id },
				headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : {}
			});

			if (response.error) {
				// 400 here is genuinely `ResponseMessage` ({message}) and 404 is
				// {detail} — one of only two endpoints where `.message` is real
				// (backend #824). Surface the backend's own sentence: "already
				// claimed" and "expired" need different remedies from the reader.
				throw new Error(backendMessage(response.error) ?? m['joinEventPage.error_claimFailed']());
			}

			return response.data;
		},
		onSuccess: async (evt, target) => {
			// The user may have moved on while the request ran: still forget the
			// claimed token, but do not show this claim's toast or pull them back.
			const stillHere = (): boolean => navigationCount === target.navigation;
			if (stillHere()) toast.success(m['joinEventPage.toast_invited']({ eventName: evt.name }));
			// The event page would otherwise read this token from the
			// pending_event_token cookie and offer the claim again (#1274).
			await forgetPendingEventToken(target.id);
			if (!stillHere()) return;
			// The claim response carries no organization — the token does.
			goto(
				resolve('/(public)/events/[org_slug]/[event_slug]', {
					org_slug: target.orgSlug,
					event_slug: evt.slug ?? target.eventSlug
				})
			);
		},
		onError: (error: Error, target) => {
			// A failed claim for a link the user already left must not alarm the new page.
			if (navigationCount !== target.navigation) return;
			toast.error(error.message || m['joinEventPage.toast_claimError']());
		}
	}));

	// The page component is reused when the route param changes. A claim still
	// running for the previous token must not keep this page's button busy.
	$effect(() => {
		void tokenId;
		untrack(() => claimMutation.reset());
	});

	// Carried through sign-in, so "Not now" survives it.
	const notNowQuery = $derived(notNowHref ? `?returnUrl=${encodeURIComponent(notNowHref)}` : '');

	function handleClaim() {
		if (!isAuthenticated) {
			const returnUrl = `/join/event/${tokenId}${notNowQuery}`;
			// eslint-disable-next-line svelte/no-navigation-without-resolve -- loginHref() wraps resolve(); it only appends the query
			goto(loginHref(returnUrl));
			return;
		}

		claimMutation.mutate({
			id: tokenId,
			orgSlug: token?.organization_slug ?? '',
			eventSlug: token?.event_slug ?? '',
			navigation: navigationCount
		});
	}

	// Guest shortcut (backend #923): when the token's event allows attending
	// without a login, an anonymous visitor can skip sign-in and take the token
	// straight to the event page — `?et=` is captured by hooks.server.ts and
	// claimed at guest checkout/RSVP time via X-Event-Token. Sign-in stays the
	// primary action; guest is an alternative, not a replacement.
	const guestEventHref = $derived.by(() => {
		if (isAuthenticated || !data.canAttendWithoutLogin || !token) return null;
		const eventPath = resolve('/(public)/events/[org_slug]/[event_slug]', {
			org_slug: token.organization_slug,
			event_slug: token.event_slug
		});
		return `${eventPath}?et=${encodeURIComponent(tokenId)}`;
	});

	const expirationDisplay = $derived(getExpirationDisplay(token?.expires_at));
	const usageDisplay = $derived(formatTokenUsage(token?.uses, token?.max_uses));
	const formattedDate = $derived(token?.event_start ? formatEventDate(token.event_start) : null);
	const pageTitle = $derived(
		rejection
			? m['joinEventPage.rejectedTitle']()
			: m['joinEventPage.pageTitle']({ eventName: token?.event_name ?? '' })
	);
	// The 410 preview still names the event, so a person who already holds an
	// invitation can reach it (#1276).
	// "Go to the event" links straight to the event: a guest without an account
	// can open a public event. A private event shows only after sign-in, so a
	// signed-out visitor also gets a sign-in link back to the event.
	const rejectionEventHref = $derived(
		rejection?.organization_slug && rejection.event_slug
			? resolve('/(public)/events/[org_slug]/[event_slug]', {
					org_slug: rejection.organization_slug,
					event_slug: rejection.event_slug
				})
			: null
	);

	const rejectionBody = $derived(
		rejection
			? rejection.reason === 'expired'
				? m['joinEventPage.rejectedExpired']({ eventName: rejection.event_name })
				: m['joinEventPage.rejectedUsedUp']({ eventName: rejection.event_name })
			: null
	);
</script>

<svelte:head>
	<title>{withSiteName(pageTitle, appPage.data.tenant, ' - ')}</title>
	{#if token}
		<meta
			name="description"
			content={m['joinEventPage.pageDescription']({ eventName: token.event_name })}
		/>
	{/if}
</svelte:head>

<!-- Poster ribbon + floating card (uplift, spec §9) — the org-token twin of
     this page carries the same treatment. A live invitation is an IMAGERY
     moment, so it opens on the solid Hearty Purple ribbon, mode-inert in both
     modes by the imagery rule. Hand-verified against the fixed poster values
     (both pairs are in scripts/audit-brand-themes.py's poster table):
       poster-white on poster-purple → 5.52:1 (title, kicker, subtitle)
       poster-white on poster-ink → 17.40:1 (the Sticker's own text — tint="ink")
     No sticker chip here, by the sticker-chip rule: an EVENT token preview
     carries the event's cover but no organization logo, and the Revel mark is
     never filler on someone else's invitation. The cover art becomes the
     ribbon's own image instead — the one identity mark this token can offer.

     The rejection state stays on the theme-aware `bg-secondary` band: a link
     that no longer works is not an invitation to celebrate. Copy and claim
     logic are untouched throughout. -->
<div class="min-h-[calc(100vh-4rem)] bg-background">
	{#if rejection}
		<section class="bg-secondary text-secondary-foreground">
			<div class="container mx-auto max-w-md px-4 pb-20 pt-10 text-center sm:pt-14">
				<PageHeader
					volume="poster"
					onBand
					title={m['joinEventPage.rejectedTitle']()}
					subtitle={rejectionBody ?? undefined}
					class="text-center sm:flex-col sm:items-center"
				/>
			</div>
		</section>

		<div class="container mx-auto -mt-12 max-w-md px-4 pb-16">
			<Card>
				<CardContent class="space-y-6 p-6 text-center sm:p-8">
					<p class="text-sm text-muted-foreground">{m['joinEventPage.rejectedHint']()}</p>
					{#if rejectionEventHref}
						<!-- A person who already holds an invitation finds it on the event page. -->
						<p class="text-sm text-muted-foreground">
							{m['joinEventPage.rejectedInvitedHint']()}
						</p>
						<div class="space-y-3">
							<Button size="lg" class="w-full" href={rejectionEventHref}>
								{m['joinEventPage.rejectedGoToEvent']()}
							</Button>
							{#if !isAuthenticated}
								<Button
									size="lg"
									variant="outline"
									class="w-full"
									href={loginHref(rejectionEventHref)}
								>
									{m['joinEventPage.rejectedSignIn']()}
								</Button>
							{/if}
							<Button
								size="lg"
								variant="outline"
								class="w-full"
								href={resolve('/(public)/events', {})}
							>
								{m['joinEventPage.rejectedCta']()}
							</Button>
						</div>
					{:else}
						<Button size="lg" class="w-full" href={resolve('/(public)/events', {})}>
							{m['joinEventPage.rejectedCta']()}
						</Button>
					{/if}
					{#if notNowHref}
						<!-- A plain same-origin path (safeReturnUrl), so it is not a resolve() route. -->
						<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -->
						<Button size="lg" variant="ghost" class="w-full" href={notNowHref}>
							{m['authLinks.notNow']()}
						</Button>
					{/if}
					{#if data.answerEventId && !isAuthenticated}
						<div class="border-t pt-6">
							<EndedInvitationAnswer
								eventId={data.answerEventId}
								turnstileSiteKey={data.turnstileSiteKey}
							/>
						</div>
					{/if}
				</CardContent>
			</Card>
		</div>
	{:else if token}
		<section class="bg-poster-purple text-poster-white">
			<div class="container mx-auto max-w-md px-4 pb-20 pt-10 text-center sm:pt-14">
				{#if token.event_cover_url}
					<!-- Decorative: the event's name is the h1's own subtitle right
					     below, so an alt would only repeat it. -->
					<img
						src={getImageUrl(token.event_cover_url)}
						alt=""
						class="mx-auto mb-6 h-32 w-full rounded-lg border-2 border-poster-white object-cover shadow-poster-lg"
					/>
				{/if}
				{#snippet celebrate()}
					<Sticker tint="ink" rotate={-3}>🎉</Sticker>
				{/snippet}
				<PageHeader
					volume="poster"
					onBand
					kicker={m['joinEventPage.kicker']()}
					title={m['joinEventPage.invitedTitle']()}
					decoration={celebrate}
					class="text-center sm:flex-col sm:items-center"
				/>
				<p class="mt-2 text-lg font-bold">{token.event_name}</p>
			</div>
		</section>

		<div class="container mx-auto -mt-12 max-w-md px-4 pb-16">
			<Card>
				<CardContent class="space-y-6 p-6 sm:p-8">
					<!-- Event Info (the token preview exposes name/start/cover only) -->
					<div class="space-y-3 rounded-lg border-2 border-border bg-muted p-4">
						{#if formattedDate}
							<div class="flex items-start gap-2 text-sm">
								<Calendar class="mt-0.5 h-4 w-4 flex-shrink-0" aria-hidden="true" />
								<div>
									<div class="font-bold">{m['joinEventPage.whenLabel']()}</div>
									<div class="text-muted-foreground">{formattedDate}</div>
								</div>
							</div>
						{/if}

						{#if token.ticket_tiers?.length}
							<div class="flex items-start gap-2 text-sm">
								<Ticket class="mt-0.5 h-4 w-4 flex-shrink-0" aria-hidden="true" />
								<div>
									<div class="font-bold">{m['joinEventPage.ticketTierLabel']()}</div>
									<div class="text-muted-foreground">
										{token.ticket_tiers.map((t) => t.name).join(', ')}
									</div>
								</div>
							</div>
						{/if}
					</div>

					<!-- Token Info -->
					<div class="space-y-2 rounded-lg border-2 p-3 text-sm">
						<div class="flex items-center justify-between">
							<span class="text-muted-foreground">{m['joinEventPage.expiresLabel']()}</span>
							<span class="font-bold">{expirationDisplay}</span>
						</div>
						<div class="flex items-center justify-between">
							<span class="text-muted-foreground">{m['joinEventPage.usedLabel']()}</span>
							<span class="font-bold">{usageDisplay}</span>
						</div>
					</div>

					<!-- Custom Message -->
					{#if token.invitation_payload?.custom_message}
						<div class="rounded-lg border-2 border-border bg-muted p-4 text-sm">
							<p class="italic">{token.invitation_payload.custom_message}</p>
						</div>
					{/if}

					<!-- What you'll get -->
					<div class="space-y-2">
						<h2 class="font-extrabold">{m['joinEventPage.benefitsTitle']()}</h2>
						<ul class="space-y-1 text-sm text-muted-foreground">
							<li class="flex items-center gap-2">
								<CheckCircle class="h-4 w-4 shrink-0 text-success" aria-hidden="true" />
								<span>{m['joinEventPage.benefit_invitation']()}</span>
							</li>
							{#if token.ticket_tiers?.length}
								<li class="flex items-center gap-2">
									<CheckCircle class="h-4 w-4 shrink-0 text-success" aria-hidden="true" />
									<span>{m['joinEventPage.benefit_autoTicket']()}</span>
								</li>
							{/if}
							<li class="flex items-center gap-2">
								<CheckCircle class="h-4 w-4 shrink-0 text-success" aria-hidden="true" />
								<span>{m['joinEventPage.benefit_rsvpConfirmation']()}</span>
							</li>
						</ul>
					</div>

					<!-- Action Button -->
					<Button size="lg" class="w-full" onclick={handleClaim} disabled={claimMutation.isPending}>
						{#if claimMutation.isPending}
							<Loader2 class="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
							{m['joinEventPage.claimingButton']()}
						{:else if !isAuthenticated}
							{m['joinEventPage.signInButton']()}
						{:else}
							{m['joinEventPage.claimButton']()}
						{/if}
					</Button>

					{#if notNowHref}
						<!-- A plain same-origin path (safeReturnUrl), so it is not a resolve() route. -->
						<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -->
						<Button size="lg" variant="ghost" class="w-full" href={notNowLink}>
							{m['authLinks.notNow']()}
						</Button>
					{/if}

					{#if guestEventHref}
						<!-- eslint-disable svelte/no-navigation-without-resolve -- resolve() builds the event path; the ?et= query cannot be expressed through resolve() -->
						<Button size="lg" variant="outline" class="w-full" href={guestEventHref}>
							{m['joinEventPage.continueAsGuestButton']()}
						</Button>
						<!-- eslint-enable svelte/no-navigation-without-resolve -->
					{/if}

					<p class="text-center text-xs text-muted-foreground">
						{m['joinEventPage.agreementText']()}
					</p>
				</CardContent>
			</Card>
		</div>
	{/if}
</div>
