import { flushSync } from 'svelte';
import { SvelteSet } from 'svelte/reactivity';
import { render, screen } from '@testing-library/svelte';
import { userEvent } from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { EventInvitationListSchema } from '$lib/api/generated/types.gen';
import EssentialsStep from '$lib/components/events/admin/EssentialsStep.svelte';
import InvitationFormDialogs from '$lib/components/invitations/InvitationFormDialogs.svelte';
import EventTokenModal from '$lib/components/tokens/EventTokenModal.svelte';

vi.mock('$app/forms', () => ({ enhance: () => ({ destroy: () => undefined }) }));

const GUIDE = '/org/acme/admin/guides/access';
const HINT = /buy one ticket when the event or the ticket type is sold out, if they have none/;

function expectGuideLink(name: RegExp, href: string) {
	const link = screen.getByRole('link', { name });
	expect(link).toHaveAttribute('href', href);
	expect(link).toHaveAttribute('target', '_blank');
	expect(link).toHaveAccessibleName(/opens in a new tab/);
}

const invitation = {
	id: 'i1',
	user: { id: 'u1', email: 'a@example.com' },
	tiers: []
} as unknown as EventInvitationListSchema;

interface Dialogs {
	openCreate: () => void;
	openEdit: (invitation: EventInvitationListSchema, type: 'registered') => void;
	openBulk: () => void;
}

describe('links to the access guide', () => {
	it('is next to the visibility and the type in the recurring event wizard', () => {
		render(EssentialsStep, {
			formData: { visibility: 'public', event_type: 'public' },
			validationErrors: {},
			organizationSlug: 'acme',
			onUpdate: vi.fn()
		});
		expectGuideLink(/Who can get in/, GUIDE);
	});

	it.each<[string, (d: Dialogs) => void]>([
		['create', (d) => d.openCreate()],
		['edit', (d) => d.openEdit(invitation, 'registered')],
		['bulk edit', (d) => d.openBulk()]
	])('is in the %s dialog, with the limits of the capacity option', (_name, open) => {
		const { component } = render(InvitationFormDialogs, {
			organizationSlug: 'acme',
			accessToken: null,
			registeredInvitations: [invitation],
			pendingInvitations: [],
			selectedRegisteredIds: new SvelteSet(['i1']),
			selectedPendingIds: new SvelteSet<string>(),
			onClearSelections: () => undefined
		});
		flushSync(() => open(component as unknown as Dialogs));
		expectGuideLink(/What can an invitation allow/, `${GUIDE}#invitations`);
		expect(
			screen.getByRole('checkbox', { name: 'May exceed capacity' })
		).toHaveAccessibleDescription(HINT);
	});

	it('is in the form of an invitation link, with the same limits', async () => {
		render(EventTokenModal, {
			open: true,
			organizationSlug: 'acme',
			onClose: vi.fn(),
			onSave: vi.fn()
		});
		await userEvent.click(screen.getByRole('button', { name: /Advanced Invitation Options/ }));
		expectGuideLink(/What can an invitation allow/, `${GUIDE}#invitations`);
		expect(
			screen.getByRole('checkbox', { name: 'May exceed capacity' })
		).toHaveAccessibleDescription(HINT);
	});
});
