import { render, screen } from '@testing-library/svelte';
import { userEvent } from '@testing-library/user-event';
import {
	eventpublicdiscoveryClaimInvitation,
	eventpublicguestGuestRsvp
} from '$lib/api/generated/sdk.gen';
import * as m from '$lib/paraglide/messages.js';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { QueryClient } from '@tanstack/svelte-query';
import JoinEventPage from './+page.svelte';
import QueryClientTestWrapper from '$lib/test-utils/QueryClientTestWrapper.svelte';
import type { EventTokenSchema } from '$lib/api/generated/types.gen';

vi.mock('$lib/api/generated/sdk.gen', () => ({
	eventpublicdiscoveryClaimInvitation: vi.fn(),
	eventpublicguestGuestRsvp: vi.fn()
}));

const gotoMock = vi.hoisted(() => vi.fn());
const navListeners = vi.hoisted(() => [] as Array<() => void>);
vi.mock('$app/navigation', () => ({
	goto: gotoMock,
	afterNavigate: (fn: () => void) => navListeners.push(fn)
}));

const pageState = vi.hoisted(() => ({ pathname: '/join/event/token-1', search: '' }));
vi.mock('$app/state', () => ({
	page: {
		data: {},
		get url() {
			return new URL(`http://localhost${pageState.pathname}${pageState.search}`);
		}
	}
}));

const forgetMock = vi.hoisted(() => vi.fn());
vi.mock('$lib/utils/pending-event-token', () => ({ forgetPendingEventToken: forgetMock }));
const toastSuccess = vi.hoisted(() => vi.fn());
const toastError = vi.hoisted(() => vi.fn());
vi.mock('svelte-sonner', () => ({ toast: { success: toastSuccess, error: toastError } }));

const authState = vi.hoisted(() => ({
	isAuthenticated: false,
	accessToken: null as string | null
}));
vi.mock('$lib/stores/auth.svelte', () => ({
	authStore: authState
}));

function makeToken(overrides: Partial<EventTokenSchema> = {}): EventTokenSchema {
	return {
		id: 'token-1',
		event_name: 'Test Event',
		event_slug: 'test-event',
		organization_slug: 'test-org',
		event_start: '2026-10-01T18:00:00Z',
		issuer: 'user-1',
		event: 'event-1',
		created_at: '2026-09-01T00:00:00Z',
		grants_invitation: true,
		...overrides
	};
}

function renderPage(data: Record<string, unknown>): void {
	render(QueryClientTestWrapper, {
		props: {
			client: new QueryClient({
				defaultOptions: { queries: { retry: false }, mutations: { retry: false } }
			}),
			component: JoinEventPage,
			componentProps: {
				data: {
					token: makeToken(),
					rejection: null,
					tokenId: 'token-1',
					canAttendWithoutLogin: false,
					...data
				}
			}
		}
	});
}

// Backend #923: guests can claim invitation links — the event's guest checkout
// and RSVP endpoints accept the token via X-Event-Token / ?et=. The join page
// must offer anonymous visitors a guest path alongside sign-in whenever the
// token's event allows attending without a login.
describe('join event page — continue as guest', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		authState.isAuthenticated = false;
		authState.accessToken = null;
	});

	it('offers "Continue as guest" alongside sign-in when the event allows guests', () => {
		renderPage({ canAttendWithoutLogin: true });

		const guestLink = screen.getByRole('link', { name: /continue as guest/i });
		expect(guestLink.getAttribute('href')).toContain('/events/test-org/test-event');
		expect(guestLink.getAttribute('href')).toContain('et=token-1');
		// Sign-in stays available — guest is an alternative, not a replacement.
		expect(screen.getByRole('button', { name: /sign in to claim/i })).toBeInTheDocument();
	});

	it('offers no guest path when the event requires a login', () => {
		renderPage({ canAttendWithoutLogin: false });
		expect(screen.queryByRole('link', { name: /continue as guest/i })).not.toBeInTheDocument();
		expect(screen.getByRole('button', { name: /sign in to claim/i })).toBeInTheDocument();
	});

	it('offers no guest path to authenticated users', () => {
		authState.isAuthenticated = true;
		authState.accessToken = 'jwt';
		renderPage({ canAttendWithoutLogin: true });
		expect(screen.queryByRole('link', { name: /continue as guest/i })).not.toBeInTheDocument();
	});
});

// #1274: a successful claim forgets the pending token, then opens the event,
// but never pulls back a user who moved on while the request ran.
describe('join event page — claim', () => {
	beforeEach(() => {
		authState.isAuthenticated = true;
		authState.accessToken = 'tok';
		pageState.pathname = '/join/event/token-1';
		navListeners.length = 0;
		toastSuccess.mockReset();
		gotoMock.mockReset();
		forgetMock.mockReset();
		vi.mocked(eventpublicdiscoveryClaimInvitation).mockResolvedValue({
			data: { name: 'Test Event', slug: 'test-event' },
			error: undefined
		} as never);
	});

	async function claim(): Promise<void> {
		const user = userEvent.setup();
		await user.click(screen.getByRole('button', { name: m['joinEventPage.claimButton']() }));
	}

	it('forgets the claimed token, then opens the event', async () => {
		forgetMock.mockResolvedValue(undefined);
		renderPage({});

		await claim();

		await vi.waitFor(() => expect(gotoMock).toHaveBeenCalled());
		expect(forgetMock).toHaveBeenCalledWith('token-1');
		expect(gotoMock.mock.calls[0][0]).toContain('/events/test-org/test-event');
	});

	it('does not open the event when the user navigated during the cleanup, even back to the same page', async () => {
		let release: () => void = () => undefined;
		forgetMock.mockImplementation(
			() =>
				new Promise<void>((resolve) => {
					release = resolve;
				})
		);
		renderPage({});

		await claim();
		await vi.waitFor(() => expect(forgetMock).toHaveBeenCalledWith('token-1'));
		// The success path ran up to the cleanup (positive control).
		expect(toastSuccess).toHaveBeenCalled();
		// The user leaves and comes back with Back: same path, but two navigations.
		navListeners.forEach((fn) => fn());
		navListeners.forEach((fn) => fn());
		release();
		await new Promise((r) => setTimeout(r, 0));

		expect(gotoMock).not.toHaveBeenCalled();
	});
});

// #1276: a link that no longer works still names its event. A person who
// already holds an invitation reaches it from there.
describe('join event page — link no longer works', () => {
	const rejection = {
		message: 'gone',
		reason: 'used_up',
		event_name: 'Test Event',
		event_slug: 'test-event',
		organization_slug: 'test-org',
		event_id: 'event-1'
	};
	const changeAnswer = () => screen.queryByRole('button', { name: m['errorPage.changeAnswer']() });

	it('lets a guest change an earlier answer for the event of the link (#1597)', async () => {
		vi.mocked(eventpublicguestGuestRsvp).mockResolvedValue({ data: { message: 'ok' } } as never);
		authState.isAuthenticated = false;
		renderPage({ token: null, rejection, answerEventId: 'event-1', turnstileSiteKey: null });

		const user = userEvent.setup();
		await user.click(changeAnswer() as HTMLElement);
		await user.type(screen.getByLabelText(m['guest_attendance.email_label']()), 'a@example.com');
		await user.type(screen.getByLabelText(m['guest_attendance.first_name_label']()), 'Alex');
		await user.type(screen.getByLabelText(m['guest_attendance.last_name_label']()), 'Doe');
		await user.keyboard('{Enter}');

		await vi.waitFor(() => expect(eventpublicguestGuestRsvp).toHaveBeenCalled());
		expect(vi.mocked(eventpublicguestGuestRsvp).mock.calls[0][0].path).toEqual({
			event_id: 'event-1',
			answer: 'no'
		});
	});

	it('does not offer it to a signed-in person', () => {
		authState.isAuthenticated = true;
		renderPage({ token: null, rejection, answerEventId: 'event-1', turnstileSiteKey: null });
		expect(changeAnswer()).toBeNull();
	});

	it('does not offer it when the event takes no guest answers', () => {
		authState.isAuthenticated = false;
		renderPage({ token: null, rejection, answerEventId: null, turnstileSiteKey: null });
		expect(changeAnswer()).toBeNull();
	});

	it('offers the event and the event list to a signed-in person', () => {
		authState.isAuthenticated = true;
		renderPage({ token: null, rejection });

		const toEvent = screen.getByRole('link', { name: m['joinEventPage.rejectedGoToEvent']() });
		expect(toEvent.getAttribute('href')).toBe('/events/test-org/test-event');
		expect(screen.getByText(m['joinEventPage.rejectedInvitedHint']())).toBeInTheDocument();
		expect(
			screen.queryByRole('link', { name: m['joinEventPage.rejectedSignIn']() })
		).not.toBeInTheDocument();
		expect(
			screen.getByRole('link', { name: m['joinEventPage.rejectedCta']() }).getAttribute('href')
		).toBe('/events');
	});

	it('links a signed-out visitor straight to the event, and offers sign-in for a private event', () => {
		authState.isAuthenticated = false;
		renderPage({ token: null, rejection });

		// A guest without an account can still open a public event directly.
		expect(
			screen
				.getByRole('link', { name: m['joinEventPage.rejectedGoToEvent']() })
				.getAttribute('href')
		).toBe('/events/test-org/test-event');
		expect(
			screen.getByRole('link', { name: m['joinEventPage.rejectedSignIn']() }).getAttribute('href')
		).toBe(`/login?returnUrl=${encodeURIComponent('/events/test-org/test-event')}`);
	});

	it('offers only the event list when the event is not named', () => {
		renderPage({ token: null, rejection: { ...rejection, event_slug: '', organization_slug: '' } });

		expect(
			screen.queryByRole('link', { name: m['joinEventPage.rejectedGoToEvent']() })
		).not.toBeInTheDocument();
		expect(screen.queryByText(m['joinEventPage.rejectedInvitedHint']())).not.toBeInTheDocument();
		expect(
			screen.getByRole('link', { name: m['joinEventPage.rejectedCta']() })
		).toBeInTheDocument();
	});
});

// #1276: the component is reused across /join/event/<token> params; a claim
// still running for the previous token must not keep the new page busy.
describe('join event page — token change during a claim', () => {
	beforeEach(() => {
		authState.isAuthenticated = true;
		authState.accessToken = 'tok';
		navListeners.length = 0;
	});

	it('enables the claim button for the new token', async () => {
		let finishOld: () => void = () => undefined;
		vi.mocked(eventpublicdiscoveryClaimInvitation).mockImplementation(
			() =>
				new Promise((resolve) => {
					finishOld = () =>
						resolve({ data: { name: 'Test Event', slug: 'test-event' }, error: undefined });
				}) as never
		);
		forgetMock.mockReset();
		forgetMock.mockResolvedValue(undefined);
		gotoMock.mockReset();
		toastSuccess.mockReset();
		const client = new QueryClient({
			defaultOptions: { queries: { retry: false }, mutations: { retry: false } }
		});
		const props = (id: string) => ({
			client,
			component: JoinEventPage,
			componentProps: {
				data: {
					token: makeToken({ id }),
					rejection: null,
					tokenId: id,
					canAttendWithoutLogin: false
				}
			}
		});
		const { rerender } = render(QueryClientTestWrapper, { props: props('token-1') });
		const user = userEvent.setup();

		await user.click(screen.getByRole('button', { name: m['joinEventPage.claimButton']() }));
		await vi.waitFor(() =>
			expect(
				screen.getByRole('button', { name: m['joinEventPage.claimingButton']() })
			).toBeDisabled()
		);

		await rerender(props('token-2'));

		await vi.waitFor(() =>
			expect(screen.getByRole('button', { name: m['joinEventPage.claimButton']() })).toBeEnabled()
		);

		// The old claim still finishes its cleanup, but does not redirect the new page.
		navListeners.forEach((fn) => fn());
		finishOld();
		await vi.waitFor(() => expect(forgetMock).toHaveBeenCalledWith('token-1'));
		await new Promise((r) => setTimeout(r, 0));
		expect(gotoMock).not.toHaveBeenCalled();
		expect(toastSuccess).not.toHaveBeenCalled();
	});

	function pendingFailingClaim(): { started: () => boolean; fail: () => void } {
		let fail: (() => void) | null = null;
		vi.mocked(eventpublicdiscoveryClaimInvitation).mockClear();
		vi.mocked(eventpublicdiscoveryClaimInvitation).mockImplementation(
			() =>
				new Promise((resolve) => {
					fail = () => resolve({ data: undefined, error: { message: 'Already claimed' } });
				}) as never
		);
		return { started: () => fail !== null, fail: () => fail?.() };
	}

	it('shows the error of a failed claim while the user stays', async () => {
		const claimCall = pendingFailingClaim();
		toastError.mockReset();
		renderPage({});
		const user = userEvent.setup();

		await user.click(screen.getByRole('button', { name: m['joinEventPage.claimButton']() }));
		await vi.waitFor(() => expect(claimCall.started()).toBe(true));
		claimCall.fail();

		await vi.waitFor(() => expect(toastError).toHaveBeenCalledWith('Already claimed'));
	});

	it('does not show the error of a claim for a link the user left', async () => {
		const claimCall = pendingFailingClaim();
		toastError.mockReset();
		renderPage({});
		const user = userEvent.setup();

		await user.click(screen.getByRole('button', { name: m['joinEventPage.claimButton']() }));
		await vi.waitFor(() => expect(claimCall.started()).toBe(true));
		navListeners.forEach((fn) => fn());
		claimCall.fail();
		await new Promise((r) => setTimeout(r, 0));

		expect(toastError).not.toHaveBeenCalled();
	});

	it('neither redirects nor shows a toast after the user left the join page', async () => {
		let finish: (() => void) | null = null;
		vi.mocked(eventpublicdiscoveryClaimInvitation).mockClear();
		vi.mocked(eventpublicdiscoveryClaimInvitation).mockImplementation(
			() =>
				new Promise((resolve) => {
					finish = () =>
						resolve({ data: { name: 'Test Event', slug: 'test-event' }, error: undefined });
				}) as never
		);
		forgetMock.mockReset();
		forgetMock.mockResolvedValue(undefined);
		gotoMock.mockReset();
		toastSuccess.mockReset();
		const client = new QueryClient({
			defaultOptions: { queries: { retry: false }, mutations: { retry: false } }
		});
		const { unmount } = render(QueryClientTestWrapper, {
			props: {
				client,
				component: JoinEventPage,
				componentProps: {
					data: {
						token: makeToken(),
						rejection: null,
						tokenId: 'token-1',
						canAttendWithoutLogin: false
					}
				}
			}
		});
		const user = userEvent.setup();

		await user.click(screen.getByRole('button', { name: m['joinEventPage.claimButton']() }));
		await vi.waitFor(() => expect(finish).not.toBeNull());
		// Leaving for another route unmounts the page; afterNavigate no longer runs.
		unmount();
		finish?.();
		await vi.waitFor(() => expect(forgetMock).toHaveBeenCalledWith('token-1'));
		await new Promise((r) => setTimeout(r, 0));

		expect(gotoMock).not.toHaveBeenCalled();
		expect(toastSuccess).not.toHaveBeenCalled();
	});
});

describe('join event page, "Not now" link', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		authState.isAuthenticated = true;
		authState.accessToken = 'jwt';
		pageState.search = '';
	});

	it('links back to a safe returnUrl', () => {
		pageState.search = `?returnUrl=${encodeURIComponent('/org/acme')}`;
		renderPage({});
		expect(screen.getByRole('link', { name: 'Not now' })).toHaveAttribute('href', '/org/acme');
	});

	it.each(['//evil.example', 'https://evil.example'])('ignores hostile returnUrl %s', (raw) => {
		pageState.search = `?returnUrl=${encodeURIComponent(raw)}`;
		renderPage({});
		expect(screen.queryByRole('link', { name: 'Not now' })).not.toBeInTheDocument();
	});

	it.each([
		['/events/test-org/test-event', '/events/test-org/test-event?et=token-1'],
		['/events/test-org/test-event?x=1', '/events/test-org/test-event?x=1&et=token-1'],
		['/events/test-org/test-event?x=1#top', '/events/test-org/test-event?x=1&et=token-1#top'],
		['/events/test-org/test-event#top', '/events/test-org/test-event?et=token-1#top'],
		['/events/test-org/test-event?et=other', '/events/test-org/test-event?et=other'],
		['/events/test-org/test-event?a=1&et=', '/events/test-org/test-event?a=1&et=token-1'],
		['/events/test-org/test-event?et&a=1', '/events/test-org/test-event?a=1&et=token-1'],
		['/events/test-org/test-event?', '/events/test-org/test-event?et=token-1'],
		// Back to a questionnaire of this event, with its own way back.
		[
			'/events/test-org/test-event/questionnaire/q-1?returnUrl=%2Fpass',
			'/events/test-org/test-event/questionnaire/q-1?returnUrl=%2Fpass&et=token-1'
		],
		['/events/other-org/party/questionnaire/q-1', '/events/other-org/party/questionnaire/q-1'],
		// Dot segments could leave the event.
		...[
			'/events/test-org/test-event/questionnaire/../../../other-org/party',
			'/events/test-org/test-event/questionnaire/%2e%2e/%2e%2e/other',
			'/events/test-org/test-event/questionnaire/..',
			'/events/test-org/test-event/questionnaire/%2E%2E',
			'/events/test-org/test-event/questionnaire/q-1/more',
			'/events/test-org/test-event/questionnaire/'
		].map((path) => [path, path]),
		// Another event, a longer path or another org never receive the token.
		['/events/other-org/party', '/events/other-org/party'],
		['/events/test-org/other-event?x=1', '/events/test-org/other-event?x=1'],
		['/events/test-org/test-event/tickets', '/events/test-org/test-event/tickets'],
		['/events/test-org/test-event-2', '/events/test-org/test-event-2'],
		['/org/acme', '/org/acme'],
		['/eventsx/acme', '/eventsx/acme']
	])('carries the token to the event page: %s -> %s', (back, expected) => {
		pageState.search = `?returnUrl=${encodeURIComponent(back)}`;
		renderPage({});
		expect(screen.getByRole('link', { name: 'Not now' })).toHaveAttribute('href', expected);
	});

	it('is absent without a returnUrl', () => {
		renderPage({});
		expect(screen.queryByRole('link', { name: 'Not now' })).not.toBeInTheDocument();
	});

	it('does not add the token on the rejection state', () => {
		pageState.search = `?returnUrl=${encodeURIComponent('/events/test-org/test-event')}`;
		renderPage({
			token: null,
			rejection: {
				message: 'gone',
				reason: 'used_up',
				event_name: 'E',
				event_slug: 'test-event',
				organization_slug: 'test-org'
			}
		});
		expect(screen.getByRole('link', { name: 'Not now' })).toHaveAttribute(
			'href',
			'/events/test-org/test-event'
		);
	});
});

describe('join event page, "Not now" survives rejection and sign-in', () => {
	const back = '/org/acme';
	beforeEach(() => {
		vi.clearAllMocks();
		pageState.search = `?returnUrl=${encodeURIComponent(back)}`;
	});

	it('is offered on the rejection state', () => {
		authState.isAuthenticated = true;
		renderPage({
			token: null,
			rejection: {
				message: 'gone',
				reason: 'used_up',
				event_name: 'E',
				event_slug: '',
				organization_slug: ''
			}
		});
		expect(screen.getByRole('link', { name: 'Not now' })).toHaveAttribute('href', back);
	});

	it('carries returnUrl through sign-in', async () => {
		authState.isAuthenticated = false;
		renderPage({});
		await userEvent.click(screen.getByRole('button', { name: m['joinEventPage.signInButton']() }));
		const target = String(gotoMock.mock.calls[0]?.[0]);
		expect(target).toContain(
			encodeURIComponent(`/join/event/token-1?returnUrl=${encodeURIComponent(back)}`)
		);
	});
});
