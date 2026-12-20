import { fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import { userEvent } from '@testing-library/user-event';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { QueryClient } from '@tanstack/svelte-query';
import QueryClientTestWrapper from '$lib/test-utils/QueryClientTestWrapper.svelte';
import * as m from '$lib/paraglide/messages.js';
import MembershipRequestsTab from './MembershipRequestsTab.svelte';
import type {
	MembershipTierSchema,
	OrganizationAdminDetailSchema,
	OrganizationMembershipRequestRetrieve
} from '$lib/api/generated/types.gen';

vi.mock('$lib/api/generated/sdk.gen', () => ({
	organizationadminmembershiprequestsListMembershipRequests: vi.fn(),
	organizationadminmembershiprequestsApproveMembershipRequest: vi.fn(),
	organizationadminmembershiprequestsRejectMembershipRequest: vi.fn(),
	organizationadminmemberregisterlinkingListMembershipRequestRegisterMatches: vi.fn()
}));
import {
	organizationadminmembershiprequestsListMembershipRequests,
	organizationadminmembershiprequestsApproveMembershipRequest,
	organizationadminmembershiprequestsRejectMembershipRequest,
	organizationadminmemberregisterlinkingListMembershipRequestRegisterMatches
} from '$lib/api/generated/sdk.gen';

vi.mock('$app/navigation', () => ({ invalidateAll: vi.fn(), goto: vi.fn() }));
import { invalidateAll } from '$app/navigation';

vi.mock('svelte-sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
import { toast } from 'svelte-sonner';

vi.mock('$lib/stores/auth.svelte', () => ({ authStore: { accessToken: 'test-token' } }));

const organization = { slug: 'test-org' } as unknown as OrganizationAdminDetailSchema;

const tiers = [
	{ id: 'tier-1', name: 'Gold', kind: 'standard' },
	{ id: 'tier-2', name: 'Silver', kind: 'standard' }
] as unknown as MembershipTierSchema[];

const pendingRequest = {
	id: 'req-1',
	status: 'pending',
	message: 'Please let me in',
	created_at: '2026-07-20T10:00:00Z',
	user: {
		id: 'user-1',
		email: 'applicant@example.com',
		first_name: 'Ada',
		last_name: 'Lovelace',
		preferred_name: null,
		pronouns: null,
		profile_picture_url: null,
		profile_picture_thumbnail_url: null,
		profile_picture_preview_url: null
	}
} as unknown as OrganizationMembershipRequestRetrieve;

/**
 * One page of the list endpoint. `count` is the *total* across pages, not the
 * length of `results` — a count above the page size is what makes the tab
 * render its pager, so the page-reset test can actually reach page 2.
 */
function listResponse(
	results: OrganizationMembershipRequestRetrieve[],
	{ count = results.length, next = null as string | null } = {}
) {
	return {
		data: { results, count, next, previous: null },
		error: undefined
	};
}

function renderTab(tierList: MembershipTierSchema[] = tiers, canManageSubscriptions = false) {
	const client = new QueryClient({
		defaultOptions: { queries: { retry: false }, mutations: { retry: false } }
	});
	render(QueryClientTestWrapper, {
		props: {
			client,
			component: MembershipRequestsTab,
			componentProps: { organization, tiers: tierList, canManageSubscriptions }
		}
	});
	// Handed back so cache-invalidation assertions can spy on the very client the
	// component under test is wired to.
	return { client };
}

// bits-ui pins pointer-events on <body> while a dialog is open; jsdom keeps
// <body> across tests, so reset it or a test that ends with a dialog open
// poisons every later click.
beforeEach(() => {
	document.body.style.pointerEvents = '';
});

/** Last `query` object handed to the list endpoint. */
function lastListQuery() {
	const calls = vi.mocked(organizationadminmembershiprequestsListMembershipRequests).mock.calls;
	const last = calls[calls.length - 1][0] as { query: { status?: string; page: number } };
	return last.query;
}

describe('MembershipRequestsTab filters', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		vi.mocked(organizationadminmembershiprequestsListMembershipRequests).mockResolvedValue(
			listResponse([pendingRequest]) as never
		);
	});

	it('explains which applications appear in the tab', async () => {
		renderTab();
		expect(
			await screen.findByText(/only applications that wait for your review/i)
		).toBeInTheDocument();
	});

	it('renders all six status filters', async () => {
		renderTab();
		await screen.findByRole('button', { name: /^pending/i });
		for (const name of [
			/^pending/i,
			/^approved/i,
			/^completed/i,
			/^rejected/i,
			/^cancelled/i,
			/^all/i
		]) {
			expect(screen.getByRole('button', { name })).toBeInTheDocument();
		}
	});

	it('exposes the active filter via aria-pressed, not colour alone', async () => {
		const user = userEvent.setup();
		renderTab();
		await screen.findByRole('button', { name: /^pending/i });

		expect(screen.getByRole('button', { name: /^pending/i })).toHaveAttribute(
			'aria-pressed',
			'true'
		);
		expect(screen.getByRole('button', { name: /^rejected/i })).toHaveAttribute(
			'aria-pressed',
			'false'
		);

		await user.click(screen.getByRole('button', { name: /^rejected/i }));

		await waitFor(() => {
			expect(screen.getByRole('button', { name: /^rejected/i })).toHaveAttribute(
				'aria-pressed',
				'true'
			);
		});
		expect(screen.getByRole('button', { name: /^pending/i })).toHaveAttribute(
			'aria-pressed',
			'false'
		);
	});

	it('refetches with status=completed when Completed is clicked', async () => {
		const user = userEvent.setup();
		renderTab();
		await screen.findByRole('button', { name: /^completed/i });

		await user.click(screen.getByRole('button', { name: /^completed/i }));

		await waitFor(() => {
			expect(lastListQuery().status).toBe('completed');
		});
	});

	it('resets to page 1 when a filter is clicked from a deeper page', async () => {
		const user = userEvent.setup();
		// A total above the page size (50) is what makes the pager render at all —
		// with a single-row count the tab never leaves page 1 and the reset this
		// test guards is unobservable.
		vi.mocked(organizationadminmembershiprequestsListMembershipRequests).mockResolvedValue(
			listResponse([pendingRequest], { count: 60, next: 'http://api/next' }) as never
		);
		renderTab();

		await user.click(await screen.findByRole('button', { name: /^next/i }));
		await waitFor(() => {
			expect(lastListQuery().page).toBe(2);
		});

		await user.click(screen.getByRole('button', { name: /^completed/i }));

		await waitFor(() => {
			expect(lastListQuery().status).toBe('completed');
		});
		expect(lastListQuery().page).toBe(1);
	});

	it('refetches with status=cancelled when Cancelled is clicked', async () => {
		const user = userEvent.setup();
		renderTab();
		await screen.findByRole('button', { name: /^cancelled/i });

		await user.click(screen.getByRole('button', { name: /^cancelled/i }));

		await waitFor(() => {
			expect(lastListQuery().status).toBe('cancelled');
		});
	});

	it('sends no status filter when All is clicked', async () => {
		const user = userEvent.setup();
		renderTab();
		await screen.findByRole('button', { name: /^all/i });

		await user.click(screen.getByRole('button', { name: /^all/i }));

		await waitFor(() => {
			expect(lastListQuery().status).toBeUndefined();
		});
	});
});

describe('MembershipRequestsTab load states', () => {
	beforeEach(() => {
		vi.clearAllMocks();
	});

	it('announces that the list is loading rather than spinning silently', async () => {
		// Held open so the component stays on the loading branch for the assertion.
		let release!: (value: unknown) => void;
		vi.mocked(organizationadminmembershiprequestsListMembershipRequests).mockReturnValue(
			new Promise((resolve) => {
				release = resolve;
			}) as never
		);

		renderTab();

		// A bare spinning glyph is invisible to a screen reader — the status role
		// plus its text is the entire announcement (WCAG 4.1.3).
		const status = await screen.findByRole('status');
		expect(status).toHaveTextContent(/loading/i);

		release(listResponse([pendingRequest]));
	});

	it('announces a failed list load', async () => {
		vi.mocked(organizationadminmembershiprequestsListMembershipRequests).mockResolvedValue({
			data: undefined,
			error: { detail: 'boom' }
		} as never);

		renderTab();

		// The error replaces the spinner after first paint, so it needs a live
		// region or it lands silently.
		const alert = await screen.findByRole('alert');
		expect(alert).toHaveTextContent(/failed to load membership requests|could not load/i);
	});
});

describe('MembershipRequestsTab approve errors', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		vi.mocked(organizationadminmembershiprequestsListMembershipRequests).mockResolvedValue(
			listResponse([pendingRequest]) as never
		);
	});

	it('surfaces the backend message in a toast when approve fails', async () => {
		const user = userEvent.setup();
		vi.mocked(organizationadminmembershiprequestsApproveMembershipRequest).mockResolvedValue({
			data: undefined,
			error: { message: 'Tier is archived.' }
		} as never);

		// Single tier → approve goes straight through without opening the modal.
		renderTab([tiers[0]]);

		const approve = await screen.findByRole('button', { name: /approve request from/i });
		await user.click(approve);

		await waitFor(() => {
			expect(toast.error).toHaveBeenCalledWith('Tier is archived.');
		});
	});

	it('falls back to localized copy when the approve error has no backend message', async () => {
		const user = userEvent.setup();
		vi.mocked(organizationadminmembershiprequestsApproveMembershipRequest).mockResolvedValue({
			data: undefined,
			error: {}
		} as never);

		renderTab([tiers[0]]);

		const approve = await screen.findByRole('button', { name: /approve request from/i });
		await user.click(approve);

		await waitFor(() => {
			expect(toast.error).toHaveBeenCalledWith('Could not approve the application.');
		});
	});
});

describe('MembershipRequestsTab reject errors', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		vi.mocked(organizationadminmembershiprequestsListMembershipRequests).mockResolvedValue(
			listResponse([pendingRequest]) as never
		);
	});

	it('surfaces the backend message in a toast when reject fails', async () => {
		const user = userEvent.setup();
		vi.mocked(organizationadminmembershiprequestsRejectMembershipRequest).mockResolvedValue({
			data: undefined,
			error: { message: 'Application already closed.' }
		} as never);

		renderTab();

		const reject = await screen.findByRole('button', { name: /reject request from/i });
		await user.click(reject);

		await waitFor(() => {
			expect(toast.error).toHaveBeenCalledWith('Application already closed.');
		});
	});

	it('falls back to localized copy when the reject error has no backend message', async () => {
		const user = userEvent.setup();
		vi.mocked(organizationadminmembershiprequestsRejectMembershipRequest).mockResolvedValue({
			data: undefined,
			error: {}
		} as never);

		renderTab();

		const reject = await screen.findByRole('button', { name: /reject request from/i });
		await user.click(reject);

		await waitFor(() => {
			expect(toast.error).toHaveBeenCalledWith('Could not reject the application.');
		});
	});
});

describe('MembershipRequestsTab force approve', () => {
	/** hey-api hands the raw fetch Response through as `response`. */
	function approveFailure(status: number, detail?: string, error?: Record<string, unknown>) {
		return {
			data: undefined,
			// A bare 400 here is the forceable refusal (subscription / paused); tests of
			// the other shapes pass `error` explicitly.
			error:
				error ??
				(detail
					? status === 400
						? { detail, code: 'subscription_active', forceable: true }
						: { detail }
					: {}),
			response: { status }
		} as never;
	}

	function approveCallBodies() {
		return vi
			.mocked(organizationadminmembershiprequestsApproveMembershipRequest)
			.mock.calls.map((call) => (call[0] as { body: Record<string, unknown> }).body);
	}

	beforeEach(() => {
		vi.clearAllMocks();
		vi.mocked(organizationadminmembershiprequestsListMembershipRequests).mockResolvedValue(
			listResponse([pendingRequest]) as never
		);
	});

	it('opens a confirm dialog instead of a toast when approve is refused with a 400', async () => {
		const user = userEvent.setup();
		vi.mocked(organizationadminmembershiprequestsApproveMembershipRequest).mockResolvedValue(
			approveFailure(400, 'Ada Lovelace holds an active subscription.')
		);

		// Single tier → approve goes straight through without the tier picker.
		renderTab([tiers[0]]);

		await user.click(await screen.findByRole('button', { name: /approve request from/i }));

		const dialog = await screen.findByRole('dialog');
		expect(dialog).toHaveTextContent('Ada Lovelace holds an active subscription.');
		// Cause-neutral: the consequence only, never a second guess at the reason —
		// the backend's own detail above it is the single source of the cause.
		expect(dialog).toHaveTextContent(/Approving anyway overrides the refusal above/i);
		expect(toast.error).not.toHaveBeenCalled();
	});

	it('shows localized copy and never offers force for a non-forceable coded refusal', async () => {
		const user = userEvent.setup();
		vi.mocked(organizationadminmembershiprequestsApproveMembershipRequest).mockResolvedValue(
			approveFailure(400, undefined, {
				detail: 'backend sentence that must not be shown',
				code: 'applicant_has_entry',
				forceable: false
			})
		);
		renderTab([tiers[0]]);

		await user.click(await screen.findByRole('button', { name: /approve request from/i }));

		await waitFor(() =>
			expect(toast.error).toHaveBeenCalledWith('This applicant already has an open register entry.')
		);
		expect(screen.queryByRole('dialog')).toBeNull();
		expect(approveCallBodies()).toHaveLength(1);
	});

	it('shows localized copy for applicant_already_member and never offers force', async () => {
		const user = userEvent.setup();
		vi.mocked(organizationadminmembershiprequestsApproveMembershipRequest).mockResolvedValue(
			approveFailure(400, undefined, {
				detail: 'backend sentence that must not be shown',
				code: 'applicant_already_member',
				forceable: false
			})
		);
		renderTab([tiers[0]]);

		await user.click(await screen.findByRole('button', { name: /approve request from/i }));

		await waitFor(() =>
			expect(toast.error).toHaveBeenCalledWith(
				'The applicant is already an active member, so this plan cannot be approved for them.'
			)
		);
		expect(screen.queryByRole('dialog')).toBeNull();
	});

	it('shows the detail and never offers force for an uncoded 400', async () => {
		const user = userEvent.setup();
		vi.mocked(organizationadminmembershiprequestsApproveMembershipRequest).mockResolvedValue(
			approveFailure(400, undefined, { detail: 'Only pending applications can be approved.' })
		);
		renderTab([tiers[0]]);

		await user.click(await screen.findByRole('button', { name: /approve request from/i }));

		await waitFor(() =>
			expect(toast.error).toHaveBeenCalledWith('Only pending applications can be approved.')
		);
		expect(screen.queryByRole('dialog')).toBeNull();
		expect(approveCallBodies()).toHaveLength(1);
	});

	it('describes the dialog with both the backend detail and the explainer', async () => {
		const user = userEvent.setup();
		vi.mocked(organizationadminmembershiprequestsApproveMembershipRequest).mockResolvedValue(
			approveFailure(400, 'Ada Lovelace holds an active subscription.')
		);

		renderTab([tiers[0]]);

		await user.click(await screen.findByRole('button', { name: /approve request from/i }));

		const dialog = await screen.findByRole('dialog');
		const describedBy = dialog.getAttribute('aria-describedby');
		expect(describedBy).toBeTruthy();
		const description = document.getElementById(describedBy as string);
		expect(description).toHaveTextContent('Ada Lovelace holds an active subscription.');
		expect(description).toHaveTextContent(/Approving anyway overrides the refusal above/i);
	});

	it('retries with force: true and closes the dialog on success', async () => {
		const user = userEvent.setup();
		vi.mocked(organizationadminmembershiprequestsApproveMembershipRequest)
			.mockResolvedValueOnce(approveFailure(400, 'Already subscribed.'))
			.mockResolvedValueOnce({ data: {}, error: undefined } as never);

		renderTab([tiers[0]]);

		await user.click(await screen.findByRole('button', { name: /approve request from/i }));
		await screen.findByRole('dialog');

		await user.click(screen.getByRole('button', { name: /^approve anyway$/i }));

		await waitFor(() => {
			expect(approveCallBodies()).toHaveLength(2);
		});
		// First attempt omits `force` entirely; the retry adds it without ever
		// nulling `tier_id`.
		expect(approveCallBodies()[0]).toEqual({ tier_id: 'tier-1' });
		expect(approveCallBodies()[1]).toEqual({ tier_id: 'tier-1', force: true });

		await waitFor(() => {
			expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
		});
		expect(toast.error).not.toHaveBeenCalled();
	});

	it('falls back to a toast and refetches the list when the forced retry is refused too', async () => {
		const user = userEvent.setup();
		vi.mocked(organizationadminmembershiprequestsApproveMembershipRequest)
			.mockResolvedValueOnce(approveFailure(400, 'Already subscribed.'))
			.mockResolvedValueOnce(approveFailure(400, 'Application is no longer pending.'));

		const { client } = renderTab([tiers[0]]);
		const invalidateSpy = vi.spyOn(client, 'invalidateQueries');

		await user.click(await screen.findByRole('button', { name: /approve request from/i }));
		await screen.findByRole('dialog');

		await user.click(screen.getByRole('button', { name: /^approve anyway$/i }));

		await waitFor(() => {
			expect(toast.error).toHaveBeenCalledWith('Application is no longer pending.');
		});
		// A refused *forced* retry proves the card is stale — without the refetch
		// the admin can loop approve → 400 → force → 400 forever.
		expect(invalidateSpy).toHaveBeenCalledWith({
			queryKey: ['organization', 'test-org', 'membership-requests']
		});
		await waitFor(() => {
			expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
		});
	});

	it('does not refetch the list when the first (unforced) attempt is refused', async () => {
		const user = userEvent.setup();
		vi.mocked(organizationadminmembershiprequestsApproveMembershipRequest).mockResolvedValue(
			approveFailure(400, 'Already subscribed.')
		);

		const { client } = renderTab([tiers[0]]);
		const invalidateSpy = vi.spyOn(client, 'invalidateQueries');

		await user.click(await screen.findByRole('button', { name: /approve request from/i }));
		await screen.findByRole('dialog');

		expect(invalidateSpy).not.toHaveBeenCalled();
	});

	it('closes the tier picker before opening the confirm, and replays the picked tier', async () => {
		const user = userEvent.setup();
		vi.mocked(organizationadminmembershiprequestsApproveMembershipRequest)
			.mockResolvedValueOnce(approveFailure(400, 'Already subscribed.'))
			.mockResolvedValueOnce({ data: {}, error: undefined } as never);

		// Two tiers + a tier-less application → approving goes through the picker.
		renderTab();

		await user.click(await screen.findByRole('button', { name: /approve request from/i }));
		await screen.findByRole('dialog');

		// The tier picker is a bits-ui Select, and jsdom fights it three ways.
		// Fire ArrowDown straight at the trigger: `user.keyboard` targets whatever
		// has focus, and the dialog's rAF focus-scope can steal it back after
		// mount; `user.click` is no good either, because the trigger's pointerdown
		// calls `hasPointerCapture`, which jsdom lacks. Then pick the option by
		// text rather than by role/name — jsdom never lays out, so floating-ui
		// leaves the popover `visibility: hidden`, which erases the options from
		// the accessibility tree that role queries read.
		const tierTrigger = screen.getByRole('combobox', { name: /membership tier/i });
		await fireEvent.keyDown(tierTrigger, { key: 'ArrowDown' });
		await user.click(await screen.findByText('Silver'));
		await user.click(screen.getByRole('button', { name: /^approve request$/i }));

		// `findByRole` throws on multiple matches, so this also asserts the picker
		// is gone: leaving both dialogs mounted would trap focus in the wrong one.
		const dialog = await screen.findByRole('dialog');
		await waitFor(() => {
			expect(dialog).toHaveTextContent('Already subscribed.');
		});
		expect(screen.getAllByRole('dialog')).toHaveLength(1);
		expect(screen.queryByRole('combobox', { name: /membership tier/i })).not.toBeInTheDocument();

		await user.click(screen.getByRole('button', { name: /^approve anyway$/i }));

		await waitFor(() => {
			expect(approveCallBodies()).toHaveLength(2);
		});
		// The retry replays the tier chosen in the picker, not a fresh resolution.
		expect(approveCallBodies()[0]).toEqual({ tier_id: 'tier-2' });
		expect(approveCallBodies()[1]).toEqual({ tier_id: 'tier-2', force: true });

		await waitFor(() => {
			expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
		});
	});

	it('omits tier_id on the forced retry when the application carries its own tier', async () => {
		const user = userEvent.setup();
		const tieredRequest = {
			...pendingRequest,
			tier: { id: 't1', name: 'Gold' }
		} as unknown as OrganizationMembershipRequestRetrieve;
		vi.mocked(organizationadminmembershiprequestsListMembershipRequests).mockResolvedValue(
			listResponse([tieredRequest]) as never
		);
		vi.mocked(organizationadminmembershiprequestsApproveMembershipRequest)
			.mockResolvedValueOnce(approveFailure(400, 'Already subscribed.'))
			.mockResolvedValueOnce({ data: {}, error: undefined } as never);

		renderTab();

		await user.click(await screen.findByRole('button', { name: /approve request from/i }));
		await screen.findByRole('dialog');

		await user.click(screen.getByRole('button', { name: /^approve anyway$/i }));

		await waitFor(() => {
			expect(approveCallBodies()).toHaveLength(2);
		});
		// `tier_id` stays omitted rather than being sent as null — the backend
		// resolves the application's own tier.
		expect(approveCallBodies()[1]).toEqual({ force: true });
	});

	it('keeps the toast path for non-400 approve failures', async () => {
		const user = userEvent.setup();
		vi.mocked(organizationadminmembershiprequestsApproveMembershipRequest).mockResolvedValue(
			approveFailure(500, 'Something exploded.')
		);

		renderTab([tiers[0]]);

		await user.click(await screen.findByRole('button', { name: /approve request from/i }));

		await waitFor(() => {
			expect(toast.error).toHaveBeenCalledWith('Something exploded.');
		});
		expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
	});
});

describe('MembershipRequestsTab approve tier resolution', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		vi.mocked(organizationadminmembershiprequestsApproveMembershipRequest).mockResolvedValue({
			data: {},
			error: undefined
		} as never);
	});

	it('approves directly with an empty body when the application carries a tier', async () => {
		const user = userEvent.setup();
		const tieredRequest = {
			...pendingRequest,
			tier: { id: 't1', name: 'Gold' }
		} as unknown as OrganizationMembershipRequestRetrieve;
		vi.mocked(organizationadminmembershiprequestsListMembershipRequests).mockResolvedValue(
			listResponse([tieredRequest]) as never
		);

		// Two tiers would normally force the picker open — the request's own tier wins.
		renderTab();

		const approve = await screen.findByRole('button', { name: /approve request from/i });
		await user.click(approve);

		await waitFor(() => {
			expect(organizationadminmembershiprequestsApproveMembershipRequest).toHaveBeenCalled();
		});
		const call = vi.mocked(organizationadminmembershiprequestsApproveMembershipRequest).mock
			.calls[0][0] as { body: Record<string, unknown> };
		expect(call.body).toEqual({});
		expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
	});

	it('opens the tier picker for a tier-less application when several tiers exist', async () => {
		const user = userEvent.setup();
		vi.mocked(organizationadminmembershiprequestsListMembershipRequests).mockResolvedValue(
			listResponse([pendingRequest]) as never
		);

		renderTab();

		const approve = await screen.findByRole('button', { name: /approve request from/i });
		await user.click(approve);

		await screen.findByRole('dialog');
		expect(organizationadminmembershiprequestsApproveMembershipRequest).not.toHaveBeenCalled();
	});
});

describe('MembershipRequestsTab plan-bearing approval', () => {
	const planRequest = (method: 'offline' | 'online') =>
		({
			...pendingRequest,
			tier: { id: 'tier-2', name: 'Silver' },
			plan: { id: 'p1', name: 'Yearly', payment_method: method }
		}) as unknown as OrganizationMembershipRequestRetrieve;

	beforeEach(() => {
		vi.clearAllMocks();
		vi.mocked(organizationadminmembershiprequestsApproveMembershipRequest).mockResolvedValue({
			data: {},
			error: undefined
		} as never);
	});

	it('opens the confirmation with the plan copy and a locked tier instead of approving at once', async () => {
		const user = userEvent.setup();
		vi.mocked(organizationadminmembershiprequestsListMembershipRequests).mockResolvedValue(
			listResponse([planRequest('offline')]) as never
		);
		renderTab();

		await user.click(await screen.findByRole('button', { name: /approve request from/i }));

		const dialog = await screen.findByRole('dialog');
		expect(dialog).toHaveTextContent(/awaiting payment/i);
		expect(organizationadminmembershiprequestsApproveMembershipRequest).not.toHaveBeenCalled();
		const tier = dialog.querySelector('#tier') as HTMLElement;
		expect(tier).toHaveAttribute('data-disabled');
		expect(tier).toHaveTextContent('Silver');
	});

	it('approves without a tier override and refreshes subscriptions and the dashboard', async () => {
		const user = userEvent.setup();
		vi.mocked(organizationadminmembershiprequestsListMembershipRequests).mockResolvedValue(
			listResponse([planRequest('online')]) as never
		);
		const { client } = renderTab();
		const spy = vi.spyOn(client, 'invalidateQueries');

		await user.click(await screen.findByRole('button', { name: /approve request from/i }));
		await screen.findByRole('dialog');
		await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: /approve/i }));

		await waitFor(() => {
			expect(organizationadminmembershiprequestsApproveMembershipRequest).toHaveBeenCalled();
		});
		const call = vi.mocked(organizationadminmembershiprequestsApproveMembershipRequest).mock
			.calls[0][0] as { body: Record<string, unknown> };
		expect(call.body).toEqual({});
		await waitFor(() => {
			expect(spy).toHaveBeenCalledWith({ queryKey: ['organization', 'test-org', 'subscriptions'] });
		});
		expect(vi.mocked(invalidateAll)).not.toHaveBeenCalled();
	});

	it('keeps the one-click approve for a tier-only application', async () => {
		const user = userEvent.setup();
		const tierOnly = {
			...pendingRequest,
			tier: { id: 'tier-1', name: 'Gold' }
		} as unknown as OrganizationMembershipRequestRetrieve;
		vi.mocked(organizationadminmembershiprequestsListMembershipRequests).mockResolvedValue(
			listResponse([tierOnly]) as never
		);
		renderTab();

		await user.click(await screen.findByRole('button', { name: /approve request from/i }));

		await waitFor(() => {
			expect(organizationadminmembershiprequestsApproveMembershipRequest).toHaveBeenCalled();
		});
		expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
	});
});

describe('MembershipRequestsTab approve and link', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		vi.mocked(organizationadminmembershiprequestsListMembershipRequests).mockResolvedValue(
			listResponse([pendingRequest]) as never
		);
		vi.mocked(
			organizationadminmemberregisterlinkingListMembershipRequestRegisterMatches
		).mockResolvedValue({
			data: [
				{
					record: {
						id: 'rec-9',
						full_name: 'Ada L.',
						email: 'ada@example.org',
						tier_name: 'Gold',
						valid_from: '2026-03-10T09:30:00Z'
					},
					reasons: ['email', 'claim']
				}
			],
			error: undefined
		} as never);
	});

	it('shows the hint with reason chips and sends link_record_id', async () => {
		const user = userEvent.setup();
		vi.mocked(organizationadminmembershiprequestsApproveMembershipRequest).mockResolvedValue({
			data: undefined,
			error: undefined
		} as never);
		renderTab([tiers[0]]);

		await user.click(await screen.findByRole('button', { name: /view request details from/i }));
		expect(await screen.findByText('This may be register entry Ada L.')).toBeTruthy();
		expect(screen.getByTestId('register-reason-email')).toBeTruthy();
		expect(screen.getByTestId('register-reason-claim')).toBeTruthy();

		await user.click(screen.getByTestId('approve-and-link'));
		await waitFor(() => {
			expect(organizationadminmembershiprequestsApproveMembershipRequest).toHaveBeenCalledWith(
				expect.objectContaining({
					path: { slug: 'test-org', request_id: 'req-1' },
					body: { tier_id: 'tier-1', link_record_id: 'rec-9' }
				})
			);
		});
	});

	it('shows the manage-subscriptions copy when a link approve is refused with a 403', async () => {
		const user = userEvent.setup();
		vi.mocked(organizationadminmembershiprequestsApproveMembershipRequest).mockResolvedValue({
			data: undefined,
			error: { detail: 'Forbidden.' },
			response: { status: 403 }
		} as never);
		renderTab([tiers[0]]);

		await user.click(await screen.findByRole('button', { name: /view request details from/i }));
		await user.click(await screen.findByTestId('approve-and-link'));

		expect(
			await screen.findByText(m['memberRegister.errorNeedsSubscriptionsPermission']())
		).toBeInTheDocument();
		expect(toast.error).not.toHaveBeenCalledWith('Forbidden.');
	});

	it('keeps the backend reason of a link approve 403 for a viewer with manage_subscriptions', async () => {
		const user = userEvent.setup();
		vi.mocked(organizationadminmembershiprequestsApproveMembershipRequest).mockResolvedValue({
			data: undefined,
			error: { detail: 'Forbidden.' },
			response: { status: 403 }
		} as never);
		renderTab([tiers[0]], true);

		await user.click(await screen.findByRole('button', { name: /view request details from/i }));
		await user.click(await screen.findByTestId('approve-and-link'));

		expect((await screen.findByTestId('approve-and-link-error')).textContent).toContain(
			'Forbidden.'
		);
		expect(screen.queryByText(m['memberRegister.errorNeedsSubscriptionsPermission']())).toBeNull();
	});

	it('keeps the backend detail for a plain approve refused with a 403', async () => {
		const user = userEvent.setup();
		vi.mocked(organizationadminmembershiprequestsApproveMembershipRequest).mockResolvedValue({
			data: undefined,
			error: { detail: 'Forbidden.' },
			response: { status: 403 }
		} as never);
		renderTab([tiers[0]]);

		await user.click(await screen.findByRole('button', { name: /approve request from/i }));
		await waitFor(() => {
			expect(toast.error).toHaveBeenCalledWith('Forbidden.');
		});
	});

	function approveCalls() {
		return vi
			.mocked(organizationadminmembershiprequestsApproveMembershipRequest)
			.mock.calls.map((call) => (call[0] as { body: Record<string, unknown> }).body);
	}

	function setMatchRecord(extra: Record<string, unknown>) {
		vi.mocked(
			organizationadminmemberregisterlinkingListMembershipRequestRegisterMatches
		).mockResolvedValue({
			data: [
				{
					record: {
						id: 'rec-9',
						full_name: 'Ada L.',
						email: 'ada@example.org',
						tier_name: 'Gold',
						valid_from: '2026-03-10T09:30:00Z',
						...extra
					},
					reasons: ['email']
				}
			],
			error: undefined
		} as never);
	}

	it('routes a plan-bearing application through the confirmation and keeps the link', async () => {
		const user = userEvent.setup();
		const planned = {
			...pendingRequest,
			tier: { id: 'tier-1', name: 'Gold' },
			plan: { id: 'p1', name: 'Yearly', payment_method: 'offline' }
		} as unknown as OrganizationMembershipRequestRetrieve;
		vi.mocked(organizationadminmembershiprequestsListMembershipRequests).mockResolvedValue(
			listResponse([planned]) as never
		);
		vi.mocked(organizationadminmembershiprequestsApproveMembershipRequest).mockResolvedValue({
			data: undefined,
			error: undefined
		} as never);
		renderTab([tiers[0]]);

		await user.click(await screen.findByRole('button', { name: /view request details from/i }));
		await screen.findByText('This may be register entry Ada L.');
		await user.click(screen.getByTestId('approve-and-link'));

		const dialog = await screen.findByRole('dialog', { name: /approve/i });
		expect(dialog).toHaveTextContent(/awaiting payment/i);
		expect(organizationadminmembershiprequestsApproveMembershipRequest).not.toHaveBeenCalled();

		await user.click(within(dialog).getByRole('button', { name: /^approve/i }));
		await waitFor(() => {
			expect(organizationadminmembershiprequestsApproveMembershipRequest).toHaveBeenCalledWith(
				expect.objectContaining({ body: expect.objectContaining({ link_record_id: 'rec-9' }) })
			);
		});
	});

	it('defaults the tier to the register entry tier when several tiers exist', async () => {
		const user = userEvent.setup();
		setMatchRecord({ tier_id: 'tier-2' });
		vi.mocked(organizationadminmembershiprequestsApproveMembershipRequest).mockResolvedValue({
			data: undefined,
			error: undefined
		} as never);
		renderTab();
		await user.click(await screen.findByRole('button', { name: /view request details from/i }));
		await user.click(await screen.findByTestId('approve-and-link'));
		await waitFor(() =>
			expect(approveCalls()).toEqual([{ tier_id: 'tier-2', link_record_id: 'rec-9' }])
		);
		// The dialog closes only after the approval resolved.
		await waitFor(() => expect(screen.queryByTestId('approve-and-link')).toBeNull());
	});

	it('opens the tier picker when the entry has no tier and several tiers exist', async () => {
		const user = userEvent.setup();
		setMatchRecord({ tier_id: null });
		vi.mocked(organizationadminmembershiprequestsApproveMembershipRequest).mockResolvedValue({
			data: undefined,
			error: undefined
		} as never);
		renderTab();
		await user.click(await screen.findByRole('button', { name: /view request details from/i }));
		await user.click(await screen.findByTestId('approve-and-link'));
		const tierTrigger = await screen.findByRole('combobox', { name: /membership tier/i });
		expect(approveCalls()).toEqual([]);
		await fireEvent.keyDown(tierTrigger, { key: 'ArrowDown' });
		await user.click(await screen.findByText('Silver'));
		await user.click(screen.getByRole('button', { name: /^approve request$/i }));
		await waitFor(() =>
			expect(approveCalls()).toEqual([{ tier_id: 'tier-2', link_record_id: 'rec-9' }])
		);
	});

	it('shows the no-tiers error inline when the org has no standard tier', async () => {
		const user = userEvent.setup();
		setMatchRecord({ tier_id: null });
		renderTab([]);
		await user.click(await screen.findByRole('button', { name: /view request details from/i }));
		await user.click(await screen.findByTestId('approve-and-link'));
		expect((await screen.findByTestId('approve-and-link-error')).textContent).toBeTruthy();
		expect(approveCalls()).toEqual([]);
	});

	it('shows a non-forceable refusal inline, keeps the dialog open and never offers force', async () => {
		const user = userEvent.setup();
		vi.mocked(organizationadminmembershiprequestsApproveMembershipRequest).mockResolvedValue({
			data: undefined,
			error: { detail: 'This user is banned from the organization.' },
			response: { status: 403 }
		} as never);
		// A viewer who holds manage_subscriptions: a 403 cannot be the permission
		// refusal, so the backend's own reason (here a ban) is shown.
		renderTab([tiers[0]], true);

		await user.click(await screen.findByRole('button', { name: /view request details from/i }));
		await user.click(await screen.findByTestId('approve-and-link'));
		const inline = await screen.findByTestId('approve-and-link-error');
		expect(inline.textContent).toContain('This user is banned from the organization.');
		expect(toast.error).not.toHaveBeenCalled();
		expect(screen.queryByText(/approve anyway/i)).toBeNull();
		// The dialog stays, and plain Approve is still there.
		expect(screen.getByTestId('approve-and-link')).toBeTruthy();
		expect(screen.getAllByRole('button', { name: /^approve/i }).length).toBeGreaterThan(0);
	});

	it('shows localized copy inline for a non-forceable coded link refusal', async () => {
		const user = userEvent.setup();
		vi.mocked(organizationadminmembershiprequestsApproveMembershipRequest).mockResolvedValue({
			data: undefined,
			error: { detail: 'raw backend text', code: 'link_future_dated', forceable: false },
			response: { status: 400 }
		} as never);
		renderTab([tiers[0]]);

		await user.click(await screen.findByRole('button', { name: /view request details from/i }));
		await user.click(await screen.findByTestId('approve-and-link'));
		const inline = await screen.findByTestId('approve-and-link-error');
		expect(inline.textContent).toContain('This register entry starts in the future');
		expect(screen.queryByText(/approve anyway/i)).toBeNull();
	});

	it('offers force on a 400 for the link path and re-sends it with link_record_id', async () => {
		const user = userEvent.setup();
		vi.mocked(organizationadminmembershiprequestsApproveMembershipRequest)
			.mockResolvedValueOnce({
				data: undefined,
				error: {
					detail: 'Ada Lovelace holds an active subscription.',
					code: 'subscription_active',
					forceable: true
				},
				response: { status: 400 }
			} as never)
			.mockResolvedValueOnce({ data: undefined, error: undefined } as never);
		renderTab([tiers[0]]);

		await user.click(await screen.findByRole('button', { name: /view request details from/i }));
		await user.click(await screen.findByTestId('approve-and-link'));
		await waitFor(() =>
			expect(screen.getByRole('dialog')).toHaveTextContent('holds an active subscription')
		);
		expect(toast.error).not.toHaveBeenCalled();
		await user.click(screen.getByRole('button', { name: /approve anyway/i }));
		await waitFor(() =>
			expect(approveCalls()[1]).toEqual({
				tier_id: 'tier-1',
				link_record_id: 'rec-9',
				force: true
			})
		);
	});

	it('renders no register hint and fetches no matches for a non-pending request', async () => {
		const user = userEvent.setup();
		vi.mocked(organizationadminmembershiprequestsListMembershipRequests).mockResolvedValue(
			listResponse([{ ...pendingRequest, status: 'completed' }]) as never
		);
		renderTab([tiers[0]]);
		await user.click(await screen.findByRole('button', { name: /view request details from/i }));
		await screen.findByRole('dialog');
		expect(screen.queryByTestId('approve-and-link')).toBeNull();
		expect(
			organizationadminmemberregisterlinkingListMembershipRequestRegisterMatches
		).not.toHaveBeenCalled();
	});

	it('plain approve stays unchanged (no link_record_id)', async () => {
		const user = userEvent.setup();
		vi.mocked(organizationadminmembershiprequestsApproveMembershipRequest).mockResolvedValue({
			data: undefined,
			error: undefined
		} as never);
		renderTab([tiers[0]]);
		await user.click(await screen.findByRole('button', { name: /approve request from/i }));
		await waitFor(() => {
			expect(organizationadminmembershiprequestsApproveMembershipRequest).toHaveBeenCalledWith(
				expect.objectContaining({ body: { tier_id: 'tier-1' } })
			);
		});
	});
});
