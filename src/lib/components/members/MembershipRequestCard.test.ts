import { render, screen, within } from '@testing-library/svelte';
import { userEvent } from '@testing-library/user-event';
import { describe, it, expect, vi } from 'vitest';
import MembershipRequestCard from './MembershipRequestCard.svelte';
import type {
	MembershipRequestStatus,
	OrganizationMembershipRequestAdminSchema
} from '$lib/api/generated/types.gen';

const baseRequest = {
	id: 'req-1',
	status: 'pending',
	message: 'Please let me in',
	similar_blacklist_entries: [],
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
} as unknown as OrganizationMembershipRequestAdminSchema;

function makeRequest(
	overrides: Partial<OrganizationMembershipRequestAdminSchema>
): OrganizationMembershipRequestAdminSchema {
	return { ...baseRequest, ...overrides } as OrganizationMembershipRequestAdminSchema;
}

function renderCard(
	request: OrganizationMembershipRequestAdminSchema,
	props: { showActions?: boolean } = {}
) {
	return render(MembershipRequestCard, {
		props: { request, orgSlug: 'test-org', showActions: true, ...props }
	});
}

describe('MembershipRequestCard card semantics', () => {
	// Contract relied on by the E2E helpers: role `article`, accessible name =
	// the requester's display name. Without it a page-global helper can only work
	// while exactly one card is on screen.
	it('exposes the card as an article named after the requester', () => {
		renderCard(makeRequest({}));
		expect(screen.getByRole('article', { name: 'Ada Lovelace' })).toBeInTheDocument();
	});

	it('prefers the preferred name for the accessible name', () => {
		renderCard(
			makeRequest({
				user: { ...baseRequest.user, preferred_name: 'Ada' }
			} as Partial<OrganizationMembershipRequestAdminSchema>)
		);
		expect(screen.getByRole('article', { name: 'Ada' })).toBeInTheDocument();
	});

	it('lets a query scope to one card while several are mounted', () => {
		renderCard(makeRequest({}));
		renderCard(
			makeRequest({
				id: 'req-2',
				user: { ...baseRequest.user, id: 'user-2', first_name: 'Grace', last_name: 'Hopper' }
			} as Partial<OrganizationMembershipRequestAdminSchema>)
		);

		const grace = screen.getByRole('article', { name: 'Grace Hopper' });
		expect(
			within(grace).getByRole('button', { name: 'Approve request from Grace Hopper' })
		).toBeInTheDocument();
		expect(within(grace).queryByText('Ada Lovelace')).not.toBeInTheDocument();
	});
});

describe('MembershipRequestCard tier chip', () => {
	it('renders the tier name when the application carries a tier', () => {
		renderCard(makeRequest({ tier: { id: 't1', name: 'Gold' } as never }));
		expect(screen.getByText('Gold')).toBeInTheDocument();
	});

	it('names the chip for a screen reader instead of reading a bare word', () => {
		renderCard(makeRequest({ tier: { id: 't1', name: 'Gold' } as never }));
		expect(screen.getByText('Gold').parentElement).toHaveTextContent('Tier: Gold');
	});

	it('renders no tier chip when the application has no tier', () => {
		renderCard(makeRequest({ tier: null }));
		expect(screen.queryByText('Gold')).not.toBeInTheDocument();
	});
});

describe('MembershipRequestCard questionnaire submission', () => {
	it('links to the submission and flags a pending review', () => {
		renderCard(
			makeRequest({
				questionnaire_submission: {
					id: 'sub-1',
					org_questionnaire_id: 'oq-1',
					evaluation_status: 'pending review'
				}
			})
		);

		const links = screen.getAllByRole('link', {
			name: 'View questionnaire submission (review pending)'
		});
		expect(links.length).toBeGreaterThan(0);
		expect(links[0]).toHaveAttribute(
			'href',
			'/org/test-org/admin/questionnaires/oq-1/submissions/sub-1'
		);
		expect(screen.getAllByText('Review pending').length).toBeGreaterThan(0);
	});

	it('carries the review-pending state in the link’s accessible name', () => {
		renderCard(
			makeRequest({
				questionnaire_submission: {
					id: 'sub-1',
					org_questionnaire_id: 'oq-1',
					evaluation_status: 'pending review'
				}
			})
		);

		// The state has to be in the NAME, not in an `aria-describedby` hint: the
		// rotor / Elements-List link pickers a blind admin uses to jump straight to
		// a link expose the accessible name and nothing else, so a described-by
		// hint drops the caveat exactly where it is needed most.
		const links = screen.getAllByRole('link', {
			name: 'View questionnaire submission (review pending)'
		});
		expect(links.length).toBeGreaterThan(0);

		// The visible label survives inside the accessible name — WCAG 2.5.3 Label
		// in Name, so "click View questionnaire submission" still works by voice.
		for (const link of links) {
			expect(link.getAttribute('aria-label')).toContain(link.textContent?.trim());
			// No described-by on top of the name, or the same three words get
			// announced twice over (name, then description).
			expect(link).not.toHaveAttribute('aria-describedby');
		}

		// …and for the same reason the visible hint beside the link is hidden from
		// AT: it is now pure decoration, and browse mode would otherwise read the
		// link's name and then the span — the caveat twice in one line. This is
		// only safe while the name carries the state, which the assertion above
		// pins, so the two must never drift apart.
		for (const hint of screen.getAllByText('Review pending')) {
			expect(hint).toHaveAttribute('aria-hidden', 'true');
		}
	});

	it('omits the review-pending hint once the submission is approved', () => {
		renderCard(
			makeRequest({
				questionnaire_submission: {
					id: 'sub-1',
					org_questionnaire_id: 'oq-1',
					evaluation_status: 'approved'
				}
			})
		);

		const links = screen.getAllByRole('link', { name: 'View questionnaire submission' });
		expect(links.length).toBeGreaterThan(0);
		expect(screen.queryByText('Review pending')).not.toBeInTheDocument();
		// A settled submission carries no caveat: the name is the plain visible
		// label, with no override and no dangling description.
		expect(links[0]).not.toHaveAttribute('aria-describedby');
		expect(links[0]).not.toHaveAttribute('aria-label');
	});

	it('renders no submission link when the application has none', () => {
		renderCard(makeRequest({ questionnaire_submission: null }));
		expect(
			screen.queryByRole('link', { name: 'View questionnaire submission' })
		).not.toBeInTheDocument();
	});
});

describe('MembershipRequestCard status badge', () => {
	const cases: [MembershipRequestStatus, string][] = [
		['approved', 'Approved'],
		['rejected', 'Rejected'],
		['cancelled', 'Cancelled'],
		['completed', 'Completed'],
		['pending', 'Pending']
	];

	for (const [status, label] of cases) {
		it(`shows the localized "${label}" badge for status ${status}`, () => {
			renderCard(makeRequest({ status }), { showActions: false });
			expect(screen.getByText(label)).toBeInTheDocument();
		});
	}

	it('falls back to the neutral badge for a status this build does not know', () => {
		// BE-ahead version skew: an unguarded map lookup here would TypeError and
		// take down every card in the tab, not just this one row.
		const unknownStatus = 'weird' as unknown as MembershipRequestStatus;
		renderCard(makeRequest({ status: unknownStatus }), { showActions: false });
		expect(screen.getByText('Pending')).toBeInTheDocument();
	});
});

describe('MembershipRequestCard relative date', () => {
	it('renders the request date as a locale-aware relative phrase', () => {
		const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000).toISOString();
		renderCard(makeRequest({ created_at: oneHourAgo }));
		expect(screen.getAllByText(/Requested 1 hour ago/).length).toBeGreaterThan(0);
	});
});

describe('MembershipRequestCard plan context', () => {
	const plan = (payment_method: 'offline' | 'online') => ({
		id: 'plan-1',
		name: 'Gold',
		price: '10.00',
		currency: 'EUR',
		period_unit: 'month',
		period_count: 1,
		payment_method
	});

	it('shows the plan name, price and an offline badge', () => {
		renderCard(
			makeRequest({ plan: plan('offline') } as Partial<OrganizationMembershipRequestAdminSchema>)
		);
		const card = screen.getByRole('article', { name: 'Ada Lovelace' });
		expect(within(card).getByText('Gold')).toBeInTheDocument();
		expect(within(card).getByText(/10\.00/)).toBeInTheDocument();
		expect(within(card).getByText('Offline · manual')).toBeInTheDocument();
	});

	it('shows the online badge for online plans', () => {
		renderCard(
			makeRequest({ plan: plan('online') } as Partial<OrganizationMembershipRequestAdminSchema>)
		);
		expect(screen.getByText('Online · Stripe')).toBeInTheDocument();
	});

	it('renders no plan block when the application has no plan', () => {
		renderCard(makeRequest({ plan: null }));
		expect(screen.queryByText('Offline · manual')).not.toBeInTheDocument();
		expect(screen.queryByText('Online · Stripe')).not.toBeInTheDocument();
	});
});

describe('MembershipRequestCard calendar plan', () => {
	it('shows the requested plan alignment label', () => {
		renderCard(
			makeRequest({
				plan: {
					id: 'plan-1',
					name: 'Yearly',
					price: '40.00',
					currency: 'EUR',
					period_unit: 'year',
					period_count: 1,
					payment_method: 'online',
					period_alignment: 'calendar',
					calendar_start_month: 1
				}
			} as Partial<OrganizationMembershipRequestAdminSchema>)
		);
		expect(screen.getByTestId('plan-alignment')).toHaveTextContent('Calendar year from January');
	});
});

const similar = [
	{ id: 'b1', name: 'Ada Lovelace' },
	{ id: 'b2', name: 'Ada Lovelase' }
];
const similarText = 'Similar names on the blacklist: Ada Lovelace, Ada Lovelase';
const similarHint = 'You can still approve this request.';

describe('MembershipRequestCard similar blacklist names', () => {
	it('shows the names and the hint on the card, not as an alert', () => {
		renderCard(makeRequest({ similar_blacklist_entries: similar }));
		const card = screen.getByRole('article', { name: 'Ada Lovelace' });
		expect(within(card).getByText(similarText)).toBeInTheDocument();
		expect(within(card).getByText(similarHint)).toBeInTheDocument();
		expect(screen.queryByRole('alert')).not.toBeInTheDocument();
	});

	it('keeps Approve on the card enabled and working', async () => {
		const onApprove = vi.fn();
		const request = makeRequest({ similar_blacklist_entries: similar });
		render(MembershipRequestCard, { props: { request, orgSlug: 'test-org', onApprove } });
		expect(screen.getByText(similarText)).toBeInTheDocument();
		const approve = screen.getByRole('button', { name: 'Approve request from Ada Lovelace' });
		expect(approve).toBeEnabled();
		await userEvent.click(approve);
		expect(onApprove).toHaveBeenCalledWith(request);
	});

	it('shows the names in the details dialog, where Approve still works', async () => {
		const user = userEvent.setup();
		const onApprove = vi.fn();
		const request = makeRequest({ similar_blacklist_entries: similar });
		render(MembershipRequestCard, { props: { request, orgSlug: 'test-org', onApprove } });
		await user.click(
			screen.getByRole('button', { name: 'View request details from Ada Lovelace' })
		);

		const dialog = await screen.findByRole('dialog');
		expect(within(dialog).getByText(similarText)).toBeInTheDocument();
		expect(within(dialog).getByText(similarHint)).toBeInTheDocument();
		expect(within(dialog).queryByRole('alert')).not.toBeInTheDocument();
		const approve = within(dialog).getByRole('button', { name: 'Approve' });
		expect(approve).toBeEnabled();
		await user.click(approve);
		expect(onApprove).toHaveBeenCalledWith(request);
	});

	it('leaves the hint out when the request cannot be approved', () => {
		renderCard(makeRequest({ similar_blacklist_entries: similar }), { showActions: false });
		expect(screen.getByText(similarText)).toBeInTheDocument();
		expect(screen.queryByText(similarHint)).not.toBeInTheDocument();
	});

	it.each([[[]], [undefined]])('renders nothing for %j', (entries) => {
		renderCard(makeRequest({ similar_blacklist_entries: entries }));
		expect(screen.queryByTestId('similar-blacklist-names')).not.toBeInTheDocument();
		expect(screen.queryByText(/Similar names on the blacklist/)).not.toBeInTheDocument();
	});
});

describe('MembershipRequestCard details dialog actions (#1598)', () => {
	async function openDetails(showActions: boolean) {
		const user = userEvent.setup();
		renderCard(makeRequest({ status: showActions ? 'pending' : 'approved' }), { showActions });
		await user.click(
			screen.getByRole('button', { name: 'View request details from Ada Lovelace' })
		);
		return within(await screen.findByRole('dialog'));
	}

	it('offers only Close for a decided request', async () => {
		const dialog = await openDetails(false);
		expect(dialog.getAllByRole('button', { name: 'Close' }).length).toBeGreaterThan(0);
		expect(dialog.queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument();
		expect(dialog.queryByRole('button', { name: 'Reject' })).not.toBeInTheDocument();
	});

	it('offers Close, Reject and Approve for a pending request', async () => {
		const dialog = await openDetails(true);
		expect(dialog.getAllByRole('button', { name: 'Close' }).length).toBeGreaterThan(0);
		expect(dialog.getByRole('button', { name: 'Approve' })).toBeInTheDocument();
		expect(dialog.getByRole('button', { name: 'Reject' })).toBeInTheDocument();
	});
});
