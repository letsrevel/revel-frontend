import { render, screen, waitFor } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';
import { toast } from 'svelte-sonner';
import { QueryClient } from '@tanstack/svelte-query';
import QueryClientTestWrapper from '$lib/test-utils/QueryClientTestWrapper.svelte';
import {
	eventadmincoreAddTags,
	eventadmincoreRemoveTags,
	eventadmincoreUpdateEvent,
	eventadmincoreUpdateEventFaq,
	eventadmincoreUpdateEventSchedule
} from '$lib/api/generated/sdk.gen';
import type { EventDetailSchema, OrganizationRetrieveSchema } from '$lib/api/generated/types.gen';
import EventEditor from './EventEditor.svelte';

// The real editor, sections and save flow: only the SDK is mocked.
vi.mock('$lib/api/generated/sdk.gen', async (importOriginal) => {
	const actual = await importOriginal<object>();
	return Object.fromEntries(
		Object.keys(actual).map((name) => [name, vi.fn().mockResolvedValue({ data: { results: [] } })])
	);
});
vi.mock('$app/navigation', () => ({ goto: vi.fn(), invalidate: vi.fn() }));
vi.mock('svelte-sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const organization = { id: 'o1', slug: 'acme', name: 'Acme' } as OrganizationRetrieveSchema;

function mount(tags: string[]) {
	const existingEvent = {
		id: 'e1',
		slug: 'party',
		name: 'Party',
		status: 'draft',
		requires_ticket: false,
		start: '2030-06-01T18:00:00Z',
		end: '2030-06-01T23:00:00Z',
		city: { id: 1, name: 'Vienna' },
		tags
	} as unknown as EventDetailSchema;
	render(QueryClientTestWrapper, {
		props: {
			client: new QueryClient(),
			component: EventEditor,
			componentProps: { organization, existingEvent, previewHref: '/events/acme/party' }
		}
	});
}

let user: ReturnType<typeof userEvent.setup>;

const chip = (tag: string) => screen.queryByRole('button', { name: `Remove ${tag} tag` });

async function typeTag(tag: string): Promise<void> {
	await user.type(screen.getByRole('combobox', { name: 'Tags' }), tag);
	await user.keyboard('{Enter}');
}

async function save(): Promise<void> {
	await user.click(screen.getAllByRole('button', { name: 'Save' })[0]);
	await waitFor(() => expect(toast.success).toHaveBeenCalledTimes(1));
}

beforeAll(() => {
	Element.prototype.scrollIntoView = vi.fn();
});

describe('EventEditor: tag chips after a save (#1325)', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		user = userEvent.setup();
		const ok = { data: { id: 'e1' }, response: new Response(null, { status: 200 }) };
		vi.mocked(eventadmincoreUpdateEvent).mockResolvedValue(ok as never);
		vi.mocked(eventadmincoreUpdateEventSchedule).mockResolvedValue(ok as never);
		vi.mocked(eventadmincoreUpdateEventFaq).mockResolvedValue(ok as never);
	});

	it('shows the stored casing again after a case-only edit, without a tag request', async () => {
		mount(['Fun']);
		await user.click(screen.getByRole('button', { name: 'Remove Fun tag' }));
		await typeTag('fun');
		expect(chip('fun')).toBeInTheDocument();
		await save();

		expect(chip('Fun')).toBeInTheDocument();
		expect(chip('fun')).not.toBeInTheDocument();
		expect(eventadmincoreAddTags).not.toHaveBeenCalled();
		expect(eventadmincoreRemoveTags).not.toHaveBeenCalled();
		expect(screen.getAllByText('All changes saved').length).toBeGreaterThan(0);
	});

	it('shows the casing of the add response and does not adopt other tags', async () => {
		vi.mocked(eventadmincoreAddTags).mockResolvedValue({
			data: [{ name: 'Fun' }, { name: 'Elsewhere' }]
		} as never);
		mount([]);
		await typeTag('fun');
		await save();

		expect(chip('Fun')).toBeInTheDocument();
		expect(chip('fun')).not.toBeInTheDocument();
		expect(chip('Elsewhere')).not.toBeInTheDocument();
		expect(screen.getAllByText('All changes saved').length).toBeGreaterThan(0);
	});
});
