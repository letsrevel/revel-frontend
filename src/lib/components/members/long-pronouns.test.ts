/**
 * Pronouns can have 100 characters, also without a space: the text has to wrap,
 * so it does not push the count, the badges or the actions out of view. jsdom has
 * no layout, so these tests hold the classes that make the wrap. `break-words` is
 * not enough: it does not lower the minimum width, so the text widens a dialog,
 * which is a grid.
 */
import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi } from 'vitest';
import type {
	MemberVerificationSchema,
	OrganizationMembershipRequestAdminSchema,
	OrganizationStaffSchema
} from '$lib/api/generated/types.gen';
import PronounDistributionChart from '$lib/components/common/PronounDistributionChart.svelte';
import MembershipRequestCard from './MembershipRequestCard.svelte';
import MemberVerificationCard from './MemberVerificationCard.svelte';
import StaffCard from './StaffCard.svelte';

const pronouns = 'x'.repeat(100);
const user = {
	id: 'u1',
	email: 'ada@example.com',
	first_name: 'Ada',
	last_name: 'Lovelace',
	display_name: 'Ada Lovelace',
	pronouns
};

/** `min-w-0` is needed only on a flex item: a block does not grow with its text. */
function expectWraps(text: HTMLElement, { flexItem }: { flexItem: boolean }): void {
	expect(text).toHaveClass('[overflow-wrap:anywhere]');
	if (flexItem) expect(text).toHaveClass('min-w-0');
	expect(text).not.toHaveClass('truncate');
	expect(text).not.toHaveClass('whitespace-nowrap');
}

describe('long pronouns', () => {
	it('wrap in the staff card', () => {
		render(StaffCard, {
			props: {
				staff: {
					id: 's1',
					staff_since: '2024-01-01T00:00:00Z',
					user,
					permissions: { default: {} }
				} as unknown as OrganizationStaffSchema,
				canRemove: true,
				canEditPermissions: true,
				onRemove: vi.fn(),
				onEditPermissions: vi.fn()
			}
		});
		expectWraps(screen.getByText(`(${pronouns})`), { flexItem: true });
	});

	it('wrap in the membership request card and in its details', async () => {
		render(MembershipRequestCard, {
			props: {
				request: {
					id: 'r1',
					status: 'pending',
					message: 'Please let me in',
					similar_blacklist_entries: [],
					created_at: '2026-07-20T10:00:00Z',
					user
				} as unknown as OrganizationMembershipRequestAdminSchema,
				orgSlug: 'test-org',
				showActions: true
			}
		});
		expectWraps(screen.getByText(`(${pronouns})`), { flexItem: false });

		await userEvent.click(screen.getByRole('button', { name: /details/i }));
		expectWraps(await screen.findByText(pronouns), { flexItem: true });
	});

	it('wrap in the member verification card', () => {
		render(MemberVerificationCard, {
			props: {
				member: {
					member_id: 'm1',
					status: 'active',
					member_since: '2025-03-14T10:00:00Z',
					tier: null,
					user
				} as unknown as MemberVerificationSchema
			}
		});
		expectWraps(screen.getByText(pronouns), { flexItem: false });
	});

	it('wrap in the distribution chart and leave room for the count', () => {
		render(PronounDistributionChart, {
			props: {
				distribution: [{ pronouns, count: 3 }],
				totalAttendees: 4,
				totalWithPronouns: 3,
				totalWithoutPronouns: 1
			}
		});
		expectWraps(screen.getByText(pronouns), { flexItem: true });
		expect(screen.getByText('3 (75%)')).toHaveClass('shrink-0');
	});
});
