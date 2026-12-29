/**
 * Cart purchase orchestration for the event page (#853 Task 5): owns the
 * authed + guest checkout controllers, the guest buyer identity, the
 * checkout sheet's open/error state, and the confirm-time submit handlers.
 * Extracted from `+page.svelte` to keep it under the file-length budget
 * (plan ruling 10) — the page still constructs and owns `cart`/
 * `seatHoldRegistry` themselves (handleSelectTier and the seat picker need
 * direct access to them for reasons outside checkout), so this factory takes
 * them as deps rather than constructing them.
 */
import { tick } from 'svelte';
import type { QueryClient } from '@tanstack/svelte-query';
import { toast } from 'svelte-sonner';
import { invalidateAll } from '$app/navigation';
import * as m from '$lib/paraglide/messages.js';
import type { EventDetailSchema, BuyerBillingInfoSchema } from '$lib/api/generated/types.gen';
import { authStore } from '$lib/stores/auth.svelte';
import { clearAnonymousHoldRecord, releaseAnonymousHolds } from '$lib/utils/seat-holds';
import type { EventCart } from '../tickets/cart.svelte';
import type { CartSeatHoldRegistry } from '../tickets/cart-seat-registry.svelte';
import { GuestIdentity } from '../tickets/guest-identity.svelte';
import {
	buildCartItems,
	buildCartCheckoutParams,
	buildGuestCartCheckoutParams
} from '../tickets/cart-payload';
import { defaultGuestName } from '../tickets/purchase-items';
import * as cartBaHolds from '../tickets/cart-ba-holds';
import { createCartCheckoutController } from './cart-checkout-controller.svelte';
import { createGuestCartCheckoutController } from './guest-cart-checkout-controller.svelte';
import { createLiveAuth } from './live-auth.svelte';
import { CheckoutRefusedError } from './checkout-error';
import {
	buildCheckboxAnswers,
	checkboxRefusalAction,
	CheckboxRefusedError
} from '$lib/utils/checkbox-answers';
import { loadEventCheckboxes, type EventCheckboxes } from '$lib/utils/load-checkboxes';
import type { SentAnswers } from '$lib/utils/checkout-session';
import { SheetCheckboxes } from '../tickets/sheet-checkboxes.svelte';
import { lockFor } from '../tickets/purchase-key';
import { SheetPersons } from '../tickets/sheet-persons.svelte';
import { lockPersons, needsSheetForPersons } from '../tickets/cart-persons';
import { DayMemberRefusedError, needsTierReload } from './day-member-refusal';

export interface CartPurchaseFlowDeps {
	event: EventDetailSchema;
	eventId: string;
	/** Invitation-link token id (`eventTokenDetails.id`) when the page was
	 * loaded with `?et=` — forwarded to the guest checkout controller as
	 * `X-Event-Token` (backend #923). */
	eventToken?: string | null;
	queryClient: QueryClient;
	/** Live Turnstile site key (null = page rendered without one). */
	getTurnstileSiteKey?: () => string | null;
	/** The trustworthy per-request SSR truth (`data.isAuthenticated`) — static
	 * for the page's lifetime, used only to SEED the flow's live auth state;
	 * see the login-mid-cart effect below for why the live `authStore` is
	 * read separately rather than used here. */
	isAuthenticated: boolean;
	cart: EventCart;
	registry: CartSeatHoldRegistry;
	getInitialDiscountCode: () => string;
	getTicketHolderDefaultName: () => string;
	refreshUserStatus: () => Promise<void>;
	setShowMyTicketModal: (open: boolean) => void;
	/** The boxes were loaded again: update the page's copies of the event and tiers. */
	onCheckboxesReloaded: (loaded: EventCheckboxes) => void;
}

export function createCartPurchaseFlow(deps: CartPurchaseFlowDeps) {
	const { event, eventId, queryClient, isAuthenticated, cart, registry } = deps;

	// Guest buyer identity for the cart checkout sheet — lives for the flow's
	// (i.e. the page's) lifetime. NOT cleared after a successful guest
	// purchase (deliberate: lets a guest buy again without retyping their
	// details) — only on login mid-cart, where the identity belongs to an
	// anonymous session that no longer applies.
	const guestIdentity = new GuestIdentity();

	// The guest checkout controller's `message` branch (non-online tiers): the
	// backend emailed a confirm link instead of returning a ticket. Rendered by
	// `CartEmailConfirmation` once set.
	let guestEmailConfirmation = $state<{ email: string; message: string } | null>(null);

	// Checkout sheet (#853 PR 2): multi-tier carts and any require_ticket_names
	// event route here for names/PWYC/discount/billing; single-tier carts on a
	// no-names event skip it entirely (direct checkout below).
	let showCheckoutSheet = $state(false);
	let cartPurchaseError = $state<unknown>(null);
	// Guards the BA-hold round-trip: neither controller's isPending covers it.
	let holdingSeats = $state(false);
	// Loading the checkboxes again after a refusal; blocks a second confirm.
	let reloading = $state(false);

	// Shared "purchase handed off" routine: flags the seat-hold registry BEFORE
	// clearing the cart so `CartSeatGroupHolds`' destroy handler (fired by the
	// groups disappearing below) skips its release-on-unmount — the tickets (or,
	// for a guest's `message` branch, the still-pending reservation behind the
	// emailed confirmation link) now own the held seats, not an abandoned cart.
	// Reset once the resulting unmounts have settled. Shared by both the authed
	// AND guest controllers' `onPurchaseComplete`: the guest `message` branch
	// calls `onEmailConfirmationPending` FIRST (closing the sheet, arming
	// `guestEmailConfirmation`) and only then this — so the holds this must keep
	// alive for the email-confirm step are already flagged safe by the time the
	// cart empties.
	function handlePurchaseComplete() {
		registry.handedOffToCheckout = true;
		cart.clear();
		// The anon-hold record (if any) now names holds owned by the reservation
		// or confirmation this purchase handed off to — not an abandoned cart —
		// so a later sign-in's hasAnonymousHolds()/releaseAnonymousHolds() in
		// +layout.svelte must not touch them. Clear the record rather than
		// leave it for that cleanup to release out from under a pending
		// email-confirmation or in-flight Stripe redirect.
		clearAnonymousHoldRecord(eventId);
		void tick().then(() => {
			registry.handedOffToCheckout = false;
		});
	}

	/** A held reservation is gone: untick its boxes, keep its people typed. */
	function releaseSent(answers: SentAnswers): void {
		cart.untickCheckboxes(answers);
		cart.restorePersons(answers.persons);
	}

	function sentPersons() {
		return lockPersons(persons.groupsOf(cart));
	}

	const cartController = createCartCheckoutController({
		eventId,
		queryClient,
		refreshUserStatus: deps.refreshUserStatus,
		setShowMyTicketModal: deps.setShowMyTicketModal,
		onPurchaseComplete: handlePurchaseComplete,
		onAnswersReleased: releaseSent,
		getSentPersons: sentPersons
	});

	const guestCartController = createGuestCartCheckoutController({
		eventId,
		eventToken: deps.eventToken,
		queryClient,
		onPurchaseComplete: handlePurchaseComplete,
		onAnswersReleased: releaseSent,
		getSentPersons: sentPersons,
		// Site key unreadable at load time but the backend enforces: re-run load so
		// the retry gets the widget (mirrors /register).
		onBadRequest: () => {
			if (!deps.getTurnstileSiteKey?.()) void invalidateAll();
		},
		onEmailConfirmationPending: (message, email) => {
			guestEmailConfirmation = { email, message };
			showCheckoutSheet = false;
		}
	});

	// Stranded-cart guard: a cart that empties out from under an open sheet
	// (e.g. the last held seat expiring) must close it rather than show an
	// empty checkout form.
	$effect(() => {
		if (!cart.isEmpty) return;
		showCheckoutSheet = false;
		checkboxes.forgetInputs();
	});

	// Marks, notice and locked answers of the checkboxes in the sheet.
	const checkboxes: SheetCheckboxes = new SheetCheckboxes(() =>
		lockFor(
			liveAuth.isAuthenticated ? cartController.lockedAnswers : guestCartController.lockedAnswers,
			screenParams
		)
	);

	/** What "Pay" would send now with the held persons: the lock compares it. */
	function screenParams(held: SentAnswers) {
		const { discountCode, billingInfo } = checkboxes.inputs;
		const items = buildCartCheckoutItems(held);
		const answers = eventAnswers(held);
		return liveAuth.isAuthenticated
			? buildCartCheckoutParams(items, discountCode, billingInfo, answers)
			: buildGuestCartCheckoutParams(
					items,
					guestIdentity,
					discountCode,
					billingInfo,
					undefined,
					answers
				);
	}

	// Errors and locked values of the other people (#1611).
	const persons = new SheetPersons(
		() => checkboxes.locked?.persons,
		() => (liveAuth.isAuthenticated ? (authStore.user?.email ?? null) : guestIdentity.email)
	);

	// Closing the sheet (confirm, cancel, or the stranded-cart guard above)
	// discards any inline purchase error — the next open starts clean.
	$effect(() => {
		if (!showCheckoutSheet) {
			cartPurchaseError = null;
			checkboxes.reset();
			persons.reset();
		}
	});

	// Login mid-cart: a guest can sign in without a full page reload (e.g.
	// `/login` in another tab, or client-side navigation back to this page)
	// while cart items and a guest identity are still in memory — those were
	// priced/held under the anonymous identity and must not silently carry
	// over to the new authenticated one. `createLiveAuth` (unit tested) wraps
	// `createSignInDetector`, which is seeded from `isAuthenticated` (the
	// trustworthy per-request SSR truth) and reports a genuine false→true
	// transition on the LIVE `authStore` exactly once — critically, it does
	// NOT fire on the client auth store's bootstrap-gate catch-up
	// (auth.svelte.ts), which can observe `authStore.isAuthenticated ===
	// false` on this effect's first several runs even for an
	// already-authenticated visitor. An earlier version of this guard wrote
	// `wasAuthenticated = nowAuthenticated` unconditionally, which let that
	// stale bootstrap `false` clobber the `true` SSR seed — the eventual
	// bootstrap resolution then looked exactly like a guest signing in and
	// wiped a real authenticated buyer's cart. See `sign-in-detector.ts` for
	// the fixed state machine and its tests.
	//
	// Beyond clearing the anonymous cart, the same one-shot transition raises
	// `liveAuth.isAuthenticated` (SSR `true`, OR a sign-in was observed —
	// lowered again only by a real in-place logout after the live store
	// confirmed a session; see live-auth.svelte.ts) — the checkout branching
	// below (`handleCartBuy`'s
	// `needsSheet`, `handleSheetConfirm`'s authed-vs-guest controller pick)
	// and the page's CheckoutSheet props read THAT, never the captured SSR
	// value, so a re-built cart after a mid-page sign-in checks out
	// authenticated instead of as a stale guest (#863 review). `observe` is
	// called exactly once per effect run — the detector's result must never
	// be consumed twice — and the flip happens regardless of cart emptiness,
	// while the cart-clearing branch keeps its non-empty condition.
	const liveAuth = createLiveAuth(isAuthenticated);
	$effect(() => {
		const justSignedIn = liveAuth.observe(authStore.isAuthenticated);
		if (justSignedIn && !cart.isEmpty) {
			// Bare-client release FIRST: the anonymous-cookie identity, not the
			// new Bearer token, owns these holds (see seat-holds.ts's module
			// doc) — releasing after `cart.clear()` would let the per-group
			// unmount's authenticated release race it with the wrong identity.
			void releaseAnonymousHolds();
			cart.clear();
			guestIdentity.clear();
			toast.info(m['cart.signedInCartCleared']());
		}
	});

	function buildCartCheckoutItems(locked = checkboxes.locked) {
		return buildCartItems(cart.groups, {
			requireTicketNames: event.require_ticket_names,
			defaultName: defaultGuestName(deps.getTicketHolderDefaultName()),
			locked
		});
	}

	function eventAnswers(locked = checkboxes.locked) {
		return buildCheckboxAnswers(cart.eventCheckboxes, { ...cart.eventTicks, ...locked?.event });
	}

	/** Loads the boxes and tiers again. An emptied cart takes nothing from a late answer. */
	async function reloadTiers(): Promise<EventCheckboxes | 'stale' | 'failed'> {
		const epoch = cart.epoch;
		// A sign-in empties the cart too.
		const stale = () => cart.epoch !== epoch || cart.isEmpty;
		reloading = true;
		try {
			const loaded = await loadEventCheckboxes({
				eventId,
				eventToken: deps.eventToken,
				withTiers: true
			});
			return stale() ? 'stale' : loaded;
		} catch {
			return stale() ? 'stale' : 'failed';
		} finally {
			reloading = false;
		}
	}

	/** A sale refused because of a person: show it at the fields (#1611). */
	async function handlePersonRefusal({ refusal, message }: DayMemberRefusedError): Promise<void> {
		showCheckoutSheet = true;
		const found = persons.refuse(cart, refusal);
		// What belongs to no field is said above the buttons.
		const general = !found || !!found.general;
		cartPurchaseError = general ? new Error(message) : null;
		if (!needsTierReload(refusal, general)) return;
		const loaded = await reloadTiers();
		if (loaded === 'stale' || loaded === 'failed') return;
		deps.onCheckboxesReloaded(loaded);
		cart.applyCheckboxes(loaded, { untick: false });
		// The fields can be gone now: the sheet still says why.
		cartPurchaseError = new Error(message);
	}

	/** Refusals that the sheet shows itself. `null` for any other error. */
	function handleRefusal(error: unknown): Promise<void> | null {
		if (error instanceof CheckboxRefusedError) return handleCheckboxRefusal(error);
		if (error instanceof DayMemberRefusedError) return handlePersonRefusal(error);
		return null;
	}

	/** A sale refused because of the checkbox answers: act on its `code`. */
	async function handleCheckboxRefusal(error: CheckboxRefusedError): Promise<void> {
		cartPurchaseError = null;
		const shown = [
			...cart.eventCheckboxes,
			...cart.groups.flatMap((group) => group.tier.checkboxes ?? [])
		];
		const action = checkboxRefusalAction(error, shown);
		if (action === 'mark' || action === 'show') {
			showCheckoutSheet = true;
			// Nothing to mark would leave the buyer without a word: show the server text.
			if (action === 'show' || !checkboxes.markMissing(cart, error.checkboxIds)) {
				cartPurchaseError = error;
			}
			return;
		}

		const loaded = await reloadTiers();
		if (loaded === 'stale') return;
		if (loaded === 'failed') {
			showCheckoutSheet = true;
			checkboxes.notice = m['checkboxes.reloadFailed']();
			return;
		}
		const untick = action === 'reload-untick';
		deps.onCheckboxesReloaded(loaded);
		cart.applyCheckboxes(loaded, { untick });
		showCheckoutSheet = true;
		checkboxes.notice = untick ? m['checkboxes.changed']() : m['checkboxes.updated']();
		if (!untick) checkboxes.markMissing(cart, error.checkboxIds);
	}

	// Deps for `submitCart` (cart-ba-holds.ts) — `cart`/`holdingSeats` are live,
	// so both dep objects are built once. `submitCart` is generic over the
	// controller's params type, so the guest variant threads
	// `GuestCartCheckoutParams` through automatically.
	const cartSubmitDeps = {
		cart,
		registry,
		controller: cartController,
		isHolding: () => holdingSeats,
		setHolding: (value: boolean) => (holdingSeats = value)
	};
	const guestCartSubmitDeps = {
		cart,
		registry,
		controller: guestCartController,
		isHolding: () => holdingSeats,
		setHolding: (value: boolean) => (holdingSeats = value)
	};

	async function handleCartBuy() {
		// A URL-seeded discount code needs the sheet too, even on a direct
		// single-tier "Buy" — skipping straight to checkout would drop it.
		// `needsSheet` is unconditionally true for a guest (identity has nowhere
		// else to go), so this only ever short-circuits to checkout for an
		// authenticated buyer. Live truth, not the captured SSR value: a buyer
		// who signed in mid-page must not be forced through the guest sheet.
		if (
			cart.needsSheet(event.require_ticket_names, !liveAuth.isAuthenticated) ||
			needsSheetForPersons(persons.groupsOf(cart)) ||
			deps.getInitialDiscountCode()
		) {
			showCheckoutSheet = true;
			return;
		}
		// '' / null keep the fingerprint byte-identical to PR 1's `{ items }`.
		const params = buildCartCheckoutParams(buildCartCheckoutItems(), '', null, eventAnswers());
		// Other failures: the controller's own toast surfaces them. A sale the
		// country rules refuse (422, #1001) is shown like a sheet submission: the
		// sheet opens with the backend's reason as its inline role="alert".
		let refusal: Promise<void> | undefined;
		await cartBaHolds.submitCart(params, cartSubmitDeps, {
			onHoldFailure: (message) => toast.error(message),
			onError: (e) => {
				refusal = handleRefusal(e) ?? undefined;
				if (!(e instanceof CheckoutRefusedError)) return;
				showCheckoutSheet = true;
				cartPurchaseError = e;
			}
		});
		await refusal;
	}

	function guestParams(
		items: ReturnType<typeof buildCartCheckoutItems>,
		discountCode: string,
		billingInfo: BuyerBillingInfoSchema | null,
		turnstileToken?: string
	) {
		return buildGuestCartCheckoutParams(
			items,
			{
				email: guestIdentity.email,
				firstName: guestIdentity.firstName,
				lastName: guestIdentity.lastName
			},
			discountCode,
			billingInfo,
			turnstileToken,
			eventAnswers()
		);
	}

	/** Would a guest confirm with these sheet inputs resume a held reservation
	 * (a path that never hits the token-protected endpoint)? */
	function wouldResumeGuestCheckout(opts: {
		discountCode: string;
		billingInfo: BuyerBillingInfoSchema | null;
	}): boolean {
		return guestCartController.wouldResume(
			guestParams(buildCartCheckoutItems(), opts.discountCode, opts.billingInfo)
		);
	}

	async function handleSheetConfirm({
		discountCode,
		billingInfo,
		turnstileToken
	}: {
		discountCode: string;
		billingInfo: BuyerBillingInfoSchema | null;
		turnstileToken?: string;
	}) {
		checkboxes.notice = null;
		checkboxes.inputs = { discountCode, billingInfo };
		const items = buildCartCheckoutItems();
		let refusal: Promise<void> | undefined;
		const handlers = {
			onHoldFailure: (message: string) => (cartPurchaseError = new Error(message)),
			onError: (e: unknown) => {
				const handled = handleRefusal(e);
				if (handled) refusal = handled;
				else cartPurchaseError = e;
			}
		};
		// Sheet stays open with the inline error either way; the relevant
		// controller's own toast fires too — except the guest controller's
		// CTA-flavored errors (GuestAccountRequiredError /
		// GuestCartTooLargeError, issue #912), whose inline alert in the sheet
		// is the only feedback. The guest branch's `message`
		// response closes the sheet itself (`onEmailConfirmationPending`) before
		// `submitCart` resolves, so the `ok`-guarded close below is a no-op then.
		// Live truth: after a mid-page sign-in a re-built cart must check out
		// via the authed controller, never `/checkout/public` with the cleared
		// guest identity.
		const ok = liveAuth.isAuthenticated
			? await cartBaHolds.submitCart(
					buildCartCheckoutParams(items, discountCode, billingInfo, eventAnswers()),
					cartSubmitDeps,
					handlers
				)
			: await cartBaHolds.submitCart(
					{
						...guestParams(items, discountCode, billingInfo, turnstileToken),
						// Site key configured but no token: the sheet only allows that when it
						// expects a held reservation to resume, so never fall through to a
						// fresh (token-protected) reserve.
						...(deps.getTurnstileSiteKey?.() && !turnstileToken ? { resumeOnly: true } : {})
					},
					guestCartSubmitDeps,
					handlers
				);
		await refusal;
		if (ok) showCheckoutSheet = false;
	}

	return {
		guestIdentity,
		get guestEmailConfirmation() {
			return guestEmailConfirmation;
		},
		set guestEmailConfirmation(value: { email: string; message: string } | null) {
			guestEmailConfirmation = value;
		},
		get showCheckoutSheet() {
			return showCheckoutSheet;
		},
		set showCheckoutSheet(value: boolean) {
			showCheckoutSheet = value;
		},
		get cartPurchaseError() {
			return cartPurchaseError;
		},
		get isProcessing() {
			return cartController.isPending || guestCartController.isPending || holdingSeats || reloading;
		},
		/** Live truth (SSR seed OR observed sign-in, lowered by an in-place
		 * logout after session confirmation — see live-auth.svelte.ts) — what
		 * the CheckoutSheet props and all checkout branching must read, never
		 * the static `data.isAuthenticated`. */
		get isAuthenticated() {
			return liveAuth.isAuthenticated;
		},
		checkboxes,
		persons,
		/** A pending reservation is cancelled (authenticated only). */
		captureRelease: () => cartController.captureRelease(),
		handleCartBuy,
		handleSheetConfirm,
		wouldResumeGuestCheckout
	};
}

export type CartPurchaseFlow = ReturnType<typeof createCartPurchaseFlow>;
