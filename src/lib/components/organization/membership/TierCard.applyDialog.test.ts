import { render, screen, waitFor } from '@testing-library/svelte';
import { userEvent } from '@testing-library/user-event';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { QueryClient } from '@tanstack/svelte-query';
import TierCard from './TierCard.svelte';
import QueryClientTestWrapper from '$lib/test-utils/QueryClientTestWrapper.svelte';
import {
	memembershipapplicationsApply,
	memembershipapplicationsGetJoinEligibility
} from '$lib/api/generated/sdk.gen';
import type { ApplyResponseSchema, PublicMembershipTierSchema } from '$lib/api/generated/types.gen';
import * as m from '$lib/paraglide/messages.js';
import { NO_PLAN_VIEWER, type PlanViewer } from '$lib/utils/plan-cta-state';

vi.mock('$lib/stores/auth.svelte', () => ({
	authStore: { accessToken: 'test-token' }
}));

vi.mock('$app/navigation', () => ({
	invalidateAll: vi.fn()
}));

vi.mock('$lib/api/generated/sdk.gen', async (importOriginal) => ({
	...(await importOriginal<typeof import('$lib/api/generated/sdk.gen')>()),
	memembershipapplicationsGetJoinEligibility: vi.fn(),
	memembershipapplicationsApply: vi.fn()
}));

const tier: PublicMembershipTierSchema = {
	id: 't-free',
	name: 'Friends',
	description: null,
	display_order: 0,
	requires_approval: false,
	questionnaire_id: null,
	plans: [],
	is_free: true
};

const completed = {
	application: {
		organization_id: 'org-1',
		tier_id: 't-free',
		plan_id: null,
		subscription_id: null,
		questionnaire_submission_id: null,
		status: 'completed',
		id: 'app-1',
		message: null,
		created_at: '2026-08-01T00:00:00Z',
		updated_at: '2026-08-01T00:00:00Z'
	},
	eligibility: { allowed: true, organization_id: 'org-1' }
} as unknown as ApplyResponseSchema;

const nowOwnTier: PlanViewer = {
	isMember: true,
	membershipStatus: 'active',
	membershipTierId: 't-free',
	isOwner: false
};

describe('TierCard join dialog on a plan-less tier', () => {
	let queryClient: QueryClient;

	beforeEach(() => {
		queryClient = new QueryClient({
			defaultOptions: { queries: { retry: false }, mutations: { retry: false } }
		});
		vi.clearAllMocks();
		vi.mocked(memembershipapplicationsGetJoinEligibility).mockResolvedValue({
			data: { allowed: true, organization_id: 'org-1' },
			error: undefined,
			response: { ok: true } as unknown as Response
		} as unknown as Awaited<ReturnType<typeof memembershipapplicationsGetJoinEligibility>>);
		vi.mocked(memembershipapplicationsApply).mockResolvedValue({
			data: completed,
			error: undefined,
			response: { ok: true } as unknown as Response
		} as unknown as Awaited<ReturnType<typeof memembershipapplicationsApply>>);
	});

	const props = (viewer: PlanViewer) => ({
		client: queryClient,
		component: TierCard,
		componentProps: {
			tier,
			organizationSlug: 'acme',
			organizationName: 'Acme',
			isAuthenticated: true,
			onSubscribe: vi.fn(),
			viewer
		}
	});

	// The instant join reloads the page data, which hands the tier an own-tier
	// verdict. The note must wait until the open dialog is closed (WCAG 3.2).
	it('keeps the "You\'re in!" dialog open when the verdict flips to own tier', async () => {
		const user = userEvent.setup();
		const { rerender } = render(QueryClientTestWrapper, { props: props(NO_PLAN_VIEWER) });

		await user.click(await screen.findByRole('button', { name: /^join /i }));
		await user.click(await screen.findByRole('button', { name: /send application/i }));
		expect(await screen.findByText(m['membershipApply.completedTitle']())).toBeInTheDocument();

		await rerender(props(nowOwnTier));

		expect(screen.getByRole('dialog')).toHaveTextContent(m['membershipApply.completedTitle']());
		expect(screen.queryByText(m['membershipPlanCta.ownTierHelper']())).toBeNull();

		await user.keyboard('{Escape}');

		await waitFor(() => {
			expect(screen.queryByRole('dialog')).toBeNull();
		});
		expect(await screen.findByText(m['membershipPlanCta.ownTierHelper']())).toBeInTheDocument();
	});
});
