import { render, screen, waitFor, within } from '@testing-library/svelte';
import { userEvent } from '@testing-library/user-event';
import { describe, it, expect, vi } from 'vitest';
import type { ComponentProps } from 'svelte';
import TierFormModal from './TierFormModal.svelte';
import * as m from '$lib/paraglide/messages.js';
import { DISMISSED_STORAGE_KEY } from '$lib/utils/admin-warnings/dismissed.svelte';
import { focusSettled } from '$lib/test-utils/focus';
import type {
	MembershipTierAdminSchema,
	OrganizationQuestionnaireInListSchema
} from '$lib/api/generated/types.gen';

const vibeCheck = {
	id: 'oq-1',
	questionnaire_type: 'membership',
	members_exempt: false,
	per_event: false,
	requires_evaluation: false,
	questionnaire: { id: 'q-1', name: 'Vibe check', status: 'published' }
} as unknown as OrganizationQuestionnaireInListSchema;

const goldTier: MembershipTierAdminSchema = {
	id: 't1',
	kind: 'standard',
	name: 'Gold',
	description: '',
	display_order: 0,
	membership_questionnaire_id: 'oq-1',
	requires_membership_approval: false
};

/** Render the modal and wait out bits-ui's mount-time focus steal (`focusSettled`). */
async function renderModal(props: Partial<ComponentProps<typeof TierFormModal>> = {}) {
	const result = render(TierFormModal, {
		props: {
			tier: null,
			open: true,
			onClose: vi.fn(),
			onSave: vi.fn(),
			membershipQuestionnaires: [],
			orgDefaultRequiresApproval: false,
			orgAcceptsRequests: true,
			orgDefaultQuestionnaireId: null,
			questionnairesHref: '/org/club/admin/questionnaires',
			...props
		}
	});
	await focusSettled();
	return result;
}

describe('TierFormModal eligibility overrides', () => {
	it('defaults both overrides to inherit when creating a tier', async () => {
		const user = userEvent.setup();
		const onSave = vi.fn();
		await renderModal({ onSave, membershipQuestionnaires: [vibeCheck] });

		await user.type(screen.getByLabelText(/tier name/i), 'Gold');
		await user.click(screen.getByRole('button', { name: /create tier/i }));

		expect(onSave).toHaveBeenCalledWith({
			kind: 'standard',
			name: 'Gold',
			description: '',
			membership_questionnaire_id: null,
			requires_membership_approval: null
		});
	});

	it('prefills the overrides when editing and round-trips them unchanged', async () => {
		const user = userEvent.setup();
		const onSave = vi.fn();
		await renderModal({ tier: goldTier, onSave, membershipQuestionnaires: [vibeCheck] });

		const questionnaire = screen.getByLabelText(/membership questionnaire/i);
		expect(questionnaire).toHaveValue('oq-1');
		expect(within(questionnaire).getByRole('option', { name: 'Vibe check' })).toBeInTheDocument();

		const approval = screen.getByLabelText(/manual approval/i);
		expect(approval).toHaveValue('norequire');
		expect(
			within(approval).getByRole('option', { name: /don't require approval/i })
		).toBeInTheDocument();

		await user.click(screen.getByRole('button', { name: /update tier/i }));

		expect(onSave).toHaveBeenCalledWith({
			name: 'Gold',
			description: '',
			membership_questionnaire_id: 'oq-1',
			requires_membership_approval: false
		});
	});

	it('round-trips the approval tri-state through require and back to inherit', async () => {
		const user = userEvent.setup();
		const onSave = vi.fn();
		await renderModal({ tier: goldTier, onSave, membershipQuestionnaires: [vibeCheck] });

		const approval = screen.getByLabelText(/manual approval/i);

		await user.selectOptions(approval, 'require');
		await user.click(screen.getByRole('button', { name: /update tier/i }));
		expect(onSave).toHaveBeenLastCalledWith(
			expect.objectContaining({ requires_membership_approval: true })
		);

		await user.selectOptions(approval, 'inherit');
		await user.click(screen.getByRole('button', { name: /update tier/i }));
		expect(onSave).toHaveBeenLastCalledWith(
			expect.objectContaining({ requires_membership_approval: null })
		);
	});

	it('clears the questionnaire override back to inherit', async () => {
		const user = userEvent.setup();
		const onSave = vi.fn();
		await renderModal({ tier: goldTier, onSave, membershipQuestionnaires: [vibeCheck] });

		await user.selectOptions(screen.getByLabelText(/membership questionnaire/i), '');
		await user.click(screen.getByRole('button', { name: /update tier/i }));

		expect(onSave).toHaveBeenLastCalledWith(
			expect.objectContaining({ membership_questionnaire_id: null })
		);
	});

	it('spells out an org default of "approval required" in the inherit option', async () => {
		await renderModal({ orgDefaultRequiresApproval: true });
		const approval = screen.getByLabelText(/manual approval/i);
		// Anchored on the parenthesis: a bare /approval required/i also matches the
		// "no approval required" label, so it could not fail if the ternary collapsed.
		expect(within(approval).getByRole('option', { name: /\(approval required\)/i })).toHaveValue(
			'inherit'
		);
	});

	it('spells out an org default of "no approval required" in the inherit option', async () => {
		await renderModal({ orgDefaultRequiresApproval: false });
		const approval = screen.getByLabelText(/manual approval/i);
		expect(within(approval).getByRole('option', { name: /no approval required/i })).toHaveValue(
			'inherit'
		);
	});

	// The parent (TiersTab) keeps `tier` at `null` for every create attempt and
	// leaves the modal mounted, so `open` is the only prop that changes between
	// an abandoned draft and the next one. An effect that tracked `tier` alone
	// never re-ran, and the second tier was silently POSTed with the first
	// draft's questionnaire and approval overrides — the two fields that decide
	// who can join it.
	it('resets the overrides when create mode is reopened after an abandoned draft', async () => {
		const user = userEvent.setup();
		const onSave = vi.fn();
		const { rerender } = await renderModal({ onSave, membershipQuestionnaires: [vibeCheck] });

		// First attempt: fill the overrides in, then abandon it.
		await user.type(screen.getByLabelText(/tier name/i), 'Gold');
		await user.selectOptions(screen.getByLabelText(/membership questionnaire/i), 'oq-1');
		await user.selectOptions(screen.getByLabelText(/manual approval/i), 'require');

		await rerender({ open: false });
		await waitFor(() => expect(screen.queryByLabelText(/tier name/i)).toBeNull());
		await rerender({ open: true });
		await focusSettled();

		expect(screen.getByLabelText(/tier name/i)).toHaveValue('');
		expect(screen.getByLabelText(/membership questionnaire/i)).toHaveValue('');
		expect(screen.getByLabelText(/manual approval/i)).toHaveValue('inherit');

		// And the payload the second tier is actually created with.
		await user.type(screen.getByLabelText(/tier name/i), 'Bronze');
		await user.click(screen.getByRole('button', { name: /create tier/i }));

		expect(onSave).toHaveBeenCalledWith({
			kind: 'standard',
			name: 'Bronze',
			description: '',
			membership_questionnaire_id: null,
			requires_membership_approval: null
		});
	});
});

describe('TierFormModal kind selector', () => {
	it('is shown on create with Standard preselected', async () => {
		await renderModal();
		const group = screen.getByTestId('tier-kind');
		expect(within(group).getByRole('radio', { name: /standard/i })).toBeChecked();
		expect(within(group).getByRole('radio', { name: /day membership/i })).not.toBeChecked();
		// The explanation says day memberships grant no member benefits.
		expect(group).toHaveTextContent(/no member benefits/i);
	});

	it('is not shown on edit (the kind is immutable)', async () => {
		await renderModal({ tier: goldTier });
		expect(screen.queryByTestId('tier-kind')).not.toBeInTheDocument();
	});

	it('hides the questionnaire and approval fields once temporary is picked', async () => {
		const user = userEvent.setup();
		await renderModal({ membershipQuestionnaires: [vibeCheck] });
		expect(screen.getByLabelText(/membership questionnaire/i)).toBeInTheDocument();

		await user.click(screen.getByRole('radio', { name: /day membership/i }));

		expect(screen.queryByLabelText(/membership questionnaire/i)).not.toBeInTheDocument();
		expect(screen.queryByLabelText(/manual approval/i)).not.toBeInTheDocument();
		expect(screen.getByTestId('temporary-tier-no-gating')).toBeInTheDocument();
	});

	it('creates a temporary tier without questionnaire or approval keys', async () => {
		const user = userEvent.setup();
		const onSave = vi.fn();
		await renderModal({ onSave, membershipQuestionnaires: [vibeCheck] });

		await user.type(screen.getByLabelText(/tier name/i), 'Door pass');
		await user.click(screen.getByRole('radio', { name: /day membership/i }));
		await user.click(screen.getByRole('button', { name: /create tier/i }));

		expect(onSave).toHaveBeenCalledWith({
			kind: 'temporary',
			name: 'Door pass',
			description: ''
		});
	});

	it('does not send kind when editing', async () => {
		const user = userEvent.setup();
		const onSave = vi.fn();
		await renderModal({ tier: goldTier, onSave });
		await user.click(screen.getByRole('button', { name: /update/i }));
		expect(onSave).toHaveBeenCalledWith(expect.not.objectContaining({ kind: expect.anything() }));
	});
});

describe('TierFormModal join-flow summary', () => {
	const summary = () => screen.getByTestId('membership-flow-summary');

	it('inherits the org default questionnaire and approval', async () => {
		await renderModal({
			membershipQuestionnaires: [vibeCheck],
			orgDefaultQuestionnaireId: 'oq-1',
			orgDefaultRequiresApproval: true
		});
		expect(summary()).toHaveTextContent(
			m['membershipFlow.summaryQuestionnaireReview']({ questionnaire: 'Vibe check' })
		);
	});

	it('inherits an org default without approval as an instant join', async () => {
		await renderModal({
			membershipQuestionnaires: [vibeCheck],
			orgDefaultQuestionnaireId: 'oq-1',
			orgDefaultRequiresApproval: false
		});
		expect(summary()).toHaveTextContent(
			m['membershipFlow.summaryQuestionnaireInstant']({ questionnaire: 'Vibe check' })
		);
	});

	it('still names a questionnaire step when the questionnaire list is empty', async () => {
		await renderModal({
			membershipQuestionnaires: [],
			orgDefaultQuestionnaireId: 'oq-1',
			orgDefaultRequiresApproval: false
		});
		expect(summary()).toHaveTextContent(m['membershipFlow.summaryUnnamedQuestionnaireInstant']());
	});

	it('an override wins over the org default', async () => {
		const user = userEvent.setup();
		await renderModal({
			membershipQuestionnaires: [vibeCheck],
			orgDefaultQuestionnaireId: 'oq-1',
			orgDefaultRequiresApproval: true
		});
		const inherited = summary().textContent;
		await user.selectOptions(screen.getByLabelText(/manual approval/i), 'norequire');
		expect(summary().textContent).not.toBe(inherited);
		expect(summary()).toHaveTextContent(
			m['membershipFlow.summaryQuestionnaireInstant']({ questionnaire: 'Vibe check' })
		);
	});
});

describe('TierFormModal unpublished questionnaire warning (#1338)', () => {
	const draft = {
		...vibeCheck,
		id: 'oq-2',
		questionnaire: { id: 'q-2', name: 'Draft check', status: 'draft' }
	} as unknown as OrganizationQuestionnaireInListSchema;
	const both = [vibeCheck, draft];
	const list = () => screen.getByTestId('tier-questionnaire-warnings');
	const items = () => list().querySelectorAll('li');

	it('follows the chosen questionnaire and links to the questionnaires page', async () => {
		const user = userEvent.setup();
		await renderModal({ membershipQuestionnaires: both });
		const select = screen.getByLabelText(/membership questionnaire/i);
		expect(items()).toHaveLength(0);

		await user.selectOptions(select, 'oq-2');
		expect(items()).toHaveLength(1);
		expect(list()).toHaveTextContent(m['adminWarnings.questionnaireF2Title']());
		expect(
			within(list()).getByRole('link', { name: m['adminWarnings.fixOpenQuestionnaires']() })
		).toHaveAttribute('href', '/org/club/admin/questionnaires');
		// A new tier has no id yet, so the hint cannot be dismissed.
		expect(within(list()).queryByRole('button')).not.toBeInTheDocument();

		await user.selectOptions(select, 'oq-1');
		expect(items()).toHaveLength(0);
	});

	it('can be dismissed on a saved tier', async () => {
		const user = userEvent.setup();
		await renderModal({
			tier: { ...goldTier, membership_questionnaire_id: 'oq-2' },
			membershipQuestionnaires: both
		});
		await user.click(within(list()).getByRole('button'));
		expect(items()).toHaveLength(0);
		expect(localStorage.getItem(DISMISSED_STORAGE_KEY)).toContain('t1:F2-oq-2');
	});

	it('does not warn about the inherited default', async () => {
		const user = userEvent.setup();
		await renderModal({ membershipQuestionnaires: both, orgDefaultQuestionnaireId: 'oq-2' });
		expect(items()).toHaveLength(0);
		// Positive control: the same questionnaire warns once it is chosen.
		await user.selectOptions(screen.getByLabelText(/membership questionnaire/i), 'oq-2');
		expect(items()).toHaveLength(1);
	});

	it('is hidden for a temporary tier', async () => {
		const user = userEvent.setup();
		await renderModal({ membershipQuestionnaires: both });
		await user.selectOptions(screen.getByLabelText(/membership questionnaire/i), 'oq-2');
		expect(items()).toHaveLength(1);

		await user.click(screen.getByRole('radio', { name: /day membership/i }));
		expect(screen.queryByTestId('tier-questionnaire-warnings')).not.toBeInTheDocument();
	});
});
