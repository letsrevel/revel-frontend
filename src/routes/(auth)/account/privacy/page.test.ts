import * as m from '$lib/paraglide/messages.js';
import { render, screen, waitFor } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { QueryClient } from '@tanstack/svelte-query';
import QueryClientTestWrapper from '$lib/test-utils/QueryClientTestWrapper.svelte';
import Page from './+page.svelte';
import {
	questionnairefileListFiles,
	questionnairefileDeleteFile
} from '$lib/api/generated/sdk.gen';

vi.mock('$lib/api/generated/sdk.gen', async (importOriginal) => ({
	...(await importOriginal<typeof import('$lib/api/generated/sdk.gen')>()),
	questionnairefileListFiles: vi.fn(),
	questionnairefileDeleteFile: vi.fn()
}));
vi.mock('$app/forms', () => ({
	enhance: () => ({
		destroy: () => {
			// no-op: the account-deletion form action is not under test
		}
	})
}));

type ListResult = Awaited<ReturnType<typeof questionnairefileListFiles>>;
type DeleteResult = Awaited<ReturnType<typeof questionnairefileDeleteFile>>;

const file = {
	id: 'file-1',
	original_filename: 'answer.pdf',
	mime_type: 'application/pdf',
	file_size: 1024,
	file_url: null,
	created_at: '2026-09-01T10:00:00Z'
};

function renderPage(attendeeNameSharing: boolean | null = true, enabled = true) {
	// Mirror the app-level QueryClient contract from +layout.svelte: mutations
	// without a local onError fall through to a global handler that surfaces
	// the failure. The page's delete mutation must throw for that to happen.
	const onMutationError = vi.fn();
	const client = new QueryClient({
		defaultOptions: {
			queries: { retry: false },
			mutations: { retry: false, onError: onMutationError }
		}
	});
	render(QueryClientTestWrapper, {
		props: {
			client,
			component: Page,
			componentProps: {
				form: null,
				data: { attendeeNameSharing, attendeeNameSharingEnabled: enabled }
			}
		}
	});
	return { onMutationError };
}

describe('privacy page file delete error handling', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		vi.mocked(questionnairefileListFiles).mockResolvedValue({
			data: { results: [file], count: 1 },
			error: undefined,
			response: { ok: true, status: 200 } as Response
		} as unknown as ListResult);
	});

	it('propagates a failed delete to the global mutation error handler and keeps the file listed', async () => {
		vi.mocked(questionnairefileDeleteFile).mockResolvedValue({
			data: undefined,
			error: { detail: 'Nope' },
			response: { ok: false, status: 400 } as Response
		} as unknown as DeleteResult);
		const user = userEvent.setup();
		const { onMutationError } = renderPage();

		await user.click(await screen.findByRole('button', { name: 'Delete file' }));
		await user.click(await screen.findByRole('button', { name: 'Delete File' }));

		await waitFor(() => expect(onMutationError).toHaveBeenCalled());
		expect(screen.getByText('answer.pdf')).toBeInTheDocument();
	});
});

describe('privacy page attendee name sharing (#1371)', () => {
	beforeEach(() => {
		vi.mocked(questionnairefileListFiles).mockResolvedValue({
			data: { results: [], count: 0 },
			error: undefined,
			response: { ok: true, status: 200 } as Response
		} as unknown as ListResult);
	});

	it('renders a labelled toggle with the loaded state', () => {
		renderPage(false);
		const box = screen.getByRole('checkbox', {
			name: m['accountPrivacyPage.attendeeNames.label']()
		});
		expect(box).toHaveAttribute('aria-checked', 'false');
	});

	it('is on when the user shares their name', () => {
		renderPage(true);
		expect(
			screen.getByRole('checkbox', { name: m['accountPrivacyPage.attendeeNames.label']() })
		).toHaveAttribute('aria-checked', 'true');
	});

	it('renders no switch, heading or policy link when the platform flag is off', () => {
		renderPage(true, false);
		expect(
			screen.queryByRole('checkbox', { name: m['accountPrivacyPage.attendeeNames.label']() })
		).not.toBeInTheDocument();
		expect(
			screen.queryByText(m['accountPrivacyPage.attendeeNames.label']())
		).not.toBeInTheDocument();
		expect(
			screen.queryByRole('link', { name: m['accountPrivacyPage.attendeeNames.policyLink']() })
		).not.toBeInTheDocument();
		expect(screen.queryByRole('alert')).not.toBeInTheDocument();
	});

	it('links to the privacy policy', () => {
		renderPage(true);
		expect(
			screen.getByRole('link', { name: m['accountPrivacyPage.attendeeNames.policyLink']() })
		).toHaveAttribute('href', '/legal/privacy');
	});

	it('shows an error line and no toggle when the state did not load', () => {
		renderPage(null);
		expect(screen.getByRole('alert')).toHaveTextContent(
			m['accountPrivacyPage.attendeeNames.loadError']()
		);
		expect(
			screen.queryByRole('checkbox', { name: m['accountPrivacyPage.attendeeNames.label']() })
		).not.toBeInTheDocument();
	});

	it('posts the changed choice to the action', async () => {
		const user = userEvent.setup();
		renderPage(true);
		const box = screen.getByRole('checkbox', {
			name: m['accountPrivacyPage.attendeeNames.label']()
		});
		const save = screen.getByRole('button', { name: m['accountPrivacyPage.attendeeNames.save']() });
		expect(save).toBeDisabled();
		await user.click(box);
		expect(save).toBeEnabled();
		const form = save.closest('form') as HTMLFormElement;
		expect(form.getAttribute('action')).toBe('?/setAttendeeNameSharing');
		expect(new FormData(form).get('shared')).toBe('false');
	});
});
