import { render, screen, within } from '@testing-library/svelte';
import { userEvent } from '@testing-library/user-event';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { QueryClient } from '@tanstack/svelte-query';
import { readable } from 'svelte/store';
import QueryClientTestWrapper from '$lib/test-utils/QueryClientTestWrapper.svelte';
import { resetDismissedForTests } from '$lib/utils/admin-warnings/dismissed.svelte';
import Page from './+page.svelte';

const pageData = vi.hoisted(() => ({ features: { telegram: true } as Record<string, boolean> }));
vi.mock('$app/stores', () => ({ page: readable({ data: pageData }) }));
type AfterSubmit = (answer: {
	result: { type: string };
	update: () => Promise<void>;
}) => Promise<void>;
const result = { type: 'success' };
const forms = vi.hoisted(() => ({ submit: undefined as undefined | (() => unknown) }));
vi.mock('$app/forms', () => ({
	enhance: (_form: HTMLFormElement, submit?: () => unknown) => {
		forms.submit = submit;
		return { destroy: vi.fn() };
	}
}));
const addTags = vi.hoisted(() => vi.fn());
const removeTags = vi.hoisted(() => vi.fn());
const deleteLogo = vi.hoisted(() => vi.fn());
const deleteCover = vi.hoisted(() => vi.fn());
const uploadLogo = vi.hoisted(() => vi.fn());
vi.mock('$lib/api/generated/sdk.gen', async (importOriginal) => ({
	...(await importOriginal<typeof import('$lib/api/generated/sdk.gen')>()),
	organizationadminmembersAddTags: addTags,
	organizationadminmembersRemoveTags: removeTags,
	organizationadmincoreDeleteLogo: deleteLogo,
	organizationadmincoreDeleteCoverArt: deleteCover,
	organizationadmincoreUploadLogo: uploadLogo
}));
vi.mock('$lib/components/common/ImageCropperModal.svelte', async () => ({
	default: (await import('$lib/components/forms/__mocks__/CropperModalStub.svelte')).default
}));
const toastError = vi.hoisted(() => vi.fn());
vi.mock('svelte-sonner', () => ({ toast: { error: toastError, success: vi.fn() } }));
vi.mock('$lib/stores/auth.svelte', async (importOriginal) => {
	const original = await importOriginal<typeof import('$lib/stores/auth.svelte')>();
	return {
		...original,
		authStore: new Proxy(original.authStore, {
			get: (store, key) => (key === 'accessToken' ? 'tok' : Reflect.get(store, key, store))
		})
	};
});
vi.mock('$app/navigation', () => ({
	goto: vi.fn(),
	invalidateAll: vi.fn().mockResolvedValue(undefined)
}));
vi.mock('$lib/api/generated', () => ({}));
const faqByOrg = vi.hoisted(
	() =>
		({
			'org-a': [{ question: 'Alpha?', answer: 'A' }],
			'org-b': [{ question: 'Beta?', answer: 'B' }]
		}) as Record<string, { question: string; answer: string }[]>
);
vi.mock('$lib/components/faq/org-faq-api', () => ({
	orgFaqApi: (slug: string) => ({
		save: vi.fn(),
		reload: vi.fn().mockResolvedValue({ entries: faqByOrg[slug] ?? [], etag: null })
	})
}));

const COUNTS = { publicEventCount: 3, inSeriesCount: 0, partial: false };

function makeOrg(over: Record<string, unknown> = {}) {
	return {
		id: 'org-1',
		slug: 'acme',
		name: 'Acme',
		visibility: 'members-only',
		accept_membership_requests: false,
		contact_method: 'none',
		revenue_report_cadence: 'none',
		default_membership_questionnaire_id: null,
		default_requires_membership_approval: false,
		requires_full_profile: false,
		custom_domain: null,
		tags: [],
		...over
	};
}

function setup(over: {
	isOwner?: boolean;
	canEditOrganization?: boolean;
	org?: Record<string, unknown>;
	warningCounts?: unknown;
	questionnaires?: unknown[];
}) {
	return render(QueryClientTestWrapper, {
		props: {
			client: new QueryClient({ defaultOptions: { queries: { retry: false } } }),
			component: Page,
			componentProps: {
				data: {
					isOwner: over.isOwner ?? false,
					canEditOrganization: over.canEditOrganization ?? false,
					organization: makeOrg(over.org),
					membershipQuestionnaires: over.questionnaires ?? [],
					warningCounts: over.warningCounts === undefined ? COUNTS : over.warningCounts,
					continueSetupHref: null
				},
				form: null
			}
		}
	});
}

const oq = (id: string, status: string) => ({
	id,
	questionnaire_type: 'membership',
	questionnaire: { name: `Q ${id}`, status }
});

describe('org settings: warnings', () => {
	beforeEach(() => {
		localStorage.clear();
		resetDismissedForTests();
	});

	it('shows A1 as a Warn with the count while the visibility is restricted', () => {
		setup({});
		const list = screen.getByTestId('org-visibility-warnings');
		expect(within(list).getByText('Upcoming events need a more visible organization')).toBeTruthy();
		expect(list.textContent).toContain('Upcoming events that need this: 3.');
		expect(list.querySelector('[data-tone="warning"]')).not.toBeNull();
		// Warn is never dismissible.
		expect(within(list).queryByRole('button', { name: /dismiss/i })).toBeNull();
	});

	it('removes A1 when the visibility changes to public, and brings it back', async () => {
		const user = userEvent.setup();
		setup({});
		const list = screen.getByTestId('org-visibility-warnings');
		const select = screen.getByLabelText('Visibility');
		await user.selectOptions(select, 'public');
		expect(within(list).queryByText('Upcoming events need a more visible organization')).toBeNull();
		await user.selectOptions(select, 'staff-only');
		expect(within(list).getByText('Upcoming events need a more visible organization')).toBeTruthy();
	});

	it('shows no A1 when the counts failed to load', () => {
		setup({ warningCounts: null });
		const list = screen.getByTestId('org-visibility-warnings');
		expect(within(list).queryByRole('listitem')).toBeNull();
	});

	it('still fires for a private organization (not in the select)', () => {
		setup({ org: { visibility: 'private' } });
		const list = screen.getByTestId('org-visibility-warnings');
		expect(within(list).getByText('Upcoming events need a more visible organization')).toBeTruthy();
	});

	it('shows A5 (Info, dismissible) for an active custom domain on a restricted org', () => {
		setup({ org: { custom_domain: 'events.acme.test' }, warningCounts: null });
		const list = screen.getByTestId('org-visibility-warnings');
		expect(within(list).getByText('The custom domain shows a hidden organization')).toBeTruthy();
		expect(within(list).getByRole('button', { name: /dismiss/i })).toBeTruthy();
	});

	it('shows A4 under the accept-requests help only while the toggle is on', async () => {
		const user = userEvent.setup();
		setup({});
		const list = screen.getByTestId('org-requests-warnings');
		expect(within(list).queryByRole('listitem')).toBeNull();
		await user.click(screen.getByLabelText(/let people join or apply/i));
		expect(within(list).getByText('Membership requests are not reachable')).toBeTruthy();
	});

	it('shows F2 (Info) for a draft default questionnaire with a questionnaire-specific id', () => {
		setup({
			org: { default_membership_questionnaire_id: 'oq-1' },
			questionnaires: [oq('oq-1', 'draft')]
		});
		const list = screen.getByTestId('org-questionnaire-warnings');
		expect(within(list).getByText('Membership questionnaire is not published')).toBeTruthy();
		expect(list.querySelector('[data-tone="info"]')).not.toBeNull();
	});

	it('shows no F2 for a published default questionnaire or none', () => {
		setup({
			org: { default_membership_questionnaire_id: 'oq-1' },
			questionnaires: [oq('oq-1', 'published')]
		});
		expect(
			within(screen.getByTestId('org-questionnaire-warnings')).queryByRole('listitem')
		).toBeNull();
	});

	it('dismissal of F2 follows the chosen questionnaire', async () => {
		const user = userEvent.setup();
		setup({
			org: { default_membership_questionnaire_id: 'oq-1' },
			questionnaires: [oq('oq-1', 'draft'), oq('oq-2', 'draft')]
		});
		const list = screen.getByTestId('org-questionnaire-warnings');
		await user.click(within(list).getByRole('button', { name: /dismiss/i }));
		expect(within(list).queryByRole('listitem')).toBeNull();
		await user.selectOptions(screen.getByLabelText(/default.*questionnaire/i), 'oq-2');
		expect(within(list).getByText('Membership questionnaire is not published')).toBeTruthy();
	});
});

describe('org settings: ownership transfer entry', () => {
	const linkName = 'Go to the transfer page';

	beforeEach(() => {
		pageData.features = { telegram: true };
	});

	it('links to the transfer page for the owner when the flag is on', () => {
		pageData.features = { telegram: true, ownership_transfer: true };
		setup({ isOwner: true });
		expect(screen.getByRole('heading', { name: 'Transfer ownership' })).toBeTruthy();
		const link = screen.getByRole('link', { name: linkName });
		expect(link.getAttribute('href')).toBe('/org/acme/admin/settings/ownership-transfer');
	});

	it('hides the entry when the flag is off', () => {
		pageData.features = { telegram: true, ownership_transfer: false };
		setup({ isOwner: true });
		expect(screen.queryByRole('link', { name: linkName })).toBeNull();
		expect(screen.queryByRole('heading', { name: 'Transfer ownership' })).toBeNull();
	});

	it('hides the entry from staff even when the flag is on', () => {
		pageData.features = { telegram: true, ownership_transfer: true };
		setup({ isOwner: false });
		expect(screen.queryByRole('link', { name: linkName })).toBeNull();
		expect(screen.queryByRole('heading', { name: 'Transfer ownership' })).toBeNull();
	});
});

describe('org settings: require complete profile', () => {
	const label = 'Require a complete profile to join';

	it('renders the checkbox with its label, unchecked by default', () => {
		setup({});
		const box = screen.getByRole('checkbox', { name: label });
		expect((box as HTMLInputElement).checked).toBe(false);
	});

	it('is checked when the org already requires a complete profile', () => {
		setup({ org: { requires_full_profile: true } });
		const box = screen.getByRole('checkbox', { name: label });
		expect((box as HTMLInputElement).checked).toBe(true);
	});
});

describe('org settings: FAQ editor', () => {
	it('is absent without the edit_organization permission', () => {
		setup({ canEditOrganization: false });
		expect(screen.queryByRole('button', { name: 'Save FAQ' })).toBeNull();
	});

	it('is present with the edit_organization permission', () => {
		setup({ canEditOrganization: true });
		expect(screen.getByRole('button', { name: 'Save FAQ' })).toBeInTheDocument();
	});

	it('remounts the FAQ editor when the organization changes (no stale entries)', async () => {
		const dataFor = (slug: string, question: string) => ({
			isOwner: false,
			canEditOrganization: true,
			organization: makeOrg({ slug, faq: [{ question, answer: 'x' }] }),
			membershipQuestionnaires: [],
			warningCounts: COUNTS,
			continueSetupHref: null
		});
		const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
		const { rerender } = render(QueryClientTestWrapper, {
			props: {
				client,
				component: Page,
				componentProps: { data: dataFor('org-a', 'Alpha?'), form: null }
			}
		});
		expect(screen.getByLabelText(/^Question 1/, { selector: 'input' })).toHaveValue('Alpha?');
		await rerender({
			client,
			component: Page,
			componentProps: { data: dataFor('org-b', 'Beta?'), form: null }
		});
		expect(screen.getByLabelText(/^Question 1/, { selector: 'input' })).toHaveValue('Beta?');
	});
});

describe('org settings: tag save failure', () => {
	it('shows a toast and no success banner until the tags are saved', async () => {
		const user = userEvent.setup();
		const data = {
			isOwner: false,
			canEditOrganization: false,
			organization: makeOrg(),
			membershipQuestionnaires: [],
			warningCounts: COUNTS,
			continueSetupHref: null
		};
		const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
		const props = (form: unknown) => ({
			client,
			component: Page,
			componentProps: { data, form }
		});
		const { rerender } = render(QueryClientTestWrapper, { props: props(null) });
		const update = vi.fn(() => rerender(props({ success: true })));
		const submit = () => (forms.submit?.() as AfterSubmit)({ result, update });
		const banner = 'Your organization settings have been updated successfully.';

		addTags.mockResolvedValueOnce({ error: { detail: 'no' } }).mockResolvedValue({});
		await user.type(screen.getByLabelText('Tags'), 'new{Enter}');
		await submit();
		expect(update).toHaveBeenCalledTimes(1);
		expect(toastError).toHaveBeenCalledWith('Failed to save the tags. Please try again.');
		expect(screen.queryByText(banner)).not.toBeInTheDocument();
		expect(screen.getByRole('button', { name: /save changes/i })).toBeEnabled();

		await submit();
		expect(screen.getByText(banner)).toBeInTheDocument();
		expect(toastError).toHaveBeenCalledTimes(1);
	});
});

describe('org settings: tags of the right organization, before the images', () => {
	function mount(org: Record<string, unknown>) {
		addTags.mockReset().mockResolvedValue({});
		removeTags.mockReset().mockResolvedValue({});
		deleteLogo.mockReset().mockResolvedValue({});
		deleteCover.mockReset().mockResolvedValue({});
		const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
		const props = (over: Record<string, unknown>) => ({
			client,
			component: Page,
			componentProps: {
				data: {
					isOwner: false,
					canEditOrganization: false,
					organization: makeOrg(over),
					membershipQuestionnaires: [],
					warningCounts: COUNTS,
					continueSetupHref: null
				},
				form: null
			}
		});
		const { rerender } = render(QueryClientTestWrapper, { props: props(org) });
		return {
			load: (over: Record<string, unknown>) => rerender(props(over)),
			submit: () =>
				(forms.submit?.() as AfterSubmit)({ result, update: vi.fn().mockResolvedValue(undefined) })
		};
	}
	const chip = (tag: string) => screen.queryByRole('button', { name: `Remove ${tag} tag` });
	const A = { id: 'org-a', slug: 'a' };
	const B = { id: 'org-b', slug: 'b' };

	it('drops the unsaved tags when the page shows another organization', async () => {
		const user = userEvent.setup();
		const { load, submit } = mount({ ...A, tags: ['old'] });
		await user.type(screen.getByLabelText('Tags'), 'mine{Enter}');
		await load({ ...B, tags: ['theirs'] });

		expect(chip('theirs')).toBeInTheDocument();
		expect(chip('mine')).not.toBeInTheDocument();
		expect(chip('old')).not.toBeInTheDocument();
		await submit();
		expect(addTags).not.toHaveBeenCalled();
		expect(removeTags).not.toHaveBeenCalled();
	});

	it('finishes a running save for the old organization only', async () => {
		const user = userEvent.setup();
		const { load, submit } = mount({ ...A, tags: ['old'] });
		let answer!: (value: unknown) => void;
		addTags.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
		await user.click(screen.getByRole('button', { name: 'Remove old tag' }));
		await user.type(screen.getByLabelText('Tags'), 'mine{Enter}');
		const running = submit();
		await load({ ...B, tags: ['old'] });
		answer({ data: [{ name: 'old' }, { name: 'mine' }] });
		await running;

		expect(removeTags).toHaveBeenCalledExactlyOnceWith(
			expect.objectContaining({ path: { slug: 'a' }, body: { tags: ['old'] } })
		);
		expect(chip('old')).toBeInTheDocument();
		await submit();
		expect(addTags).toHaveBeenCalledOnce();
		expect(removeTags).toHaveBeenCalledOnce();
	});

	it('does not remove a new tag after a switch to another organization and back during the save', async () => {
		const user = userEvent.setup();
		const { load, submit } = mount({ ...A, tags: [] });
		let answer!: (value: unknown) => void;
		addTags.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
		await user.type(screen.getByLabelText('Tags'), 'mine{Enter}');
		const running = submit();
		await load({ ...B, tags: [] });
		await load({ ...A, tags: [] });
		answer({ data: [{ name: 'mine' }] });
		await running;
		await load({ ...A, tags: ['mine'] });

		expect(chip('mine')).toBeInTheDocument();
		await submit();
		expect(removeTags).not.toHaveBeenCalled();
	});

	it('sends a waiting save to the organization it belongs to', async () => {
		const user = userEvent.setup();
		const { load, submit } = mount({ ...A, tags: [] });
		let answer!: (value: unknown) => void;
		addTags.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
		await user.type(screen.getByLabelText('Tags'), 'first{Enter}');
		const running = submit();
		await user.type(screen.getByLabelText('Tags'), 'second{Enter}');
		const waiting = submit();
		await load({ ...B, tags: [] });
		answer({});
		await Promise.all([running, waiting]);

		expect(addTags).toHaveBeenCalledTimes(2);
		expect(addTags).toHaveBeenLastCalledWith(
			expect.objectContaining({ path: { slug: 'a' }, body: { tags: ['second'] } })
		);
	});

	it('sends an image change to the organization it was made for', async () => {
		const user = userEvent.setup();
		const { load, submit } = mount({ ...A, tags: [], logo: '/a.png' });
		let answer!: (value: unknown) => void;
		addTags.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
		await user.click(screen.getAllByRole('button', { name: /remove/i })[0]);
		await user.type(screen.getByLabelText('Tags'), 'mine{Enter}');
		const running = submit();
		await load({ ...B, tags: [], logo: '/b.png' });
		answer({});
		await running;

		expect(deleteLogo).toHaveBeenCalledExactlyOnceWith(
			expect.objectContaining({ path: { slug: 'a' } })
		);
		await submit();
		expect(deleteLogo).toHaveBeenCalledOnce();
	});

	it.each([
		['logo', deleteLogo],
		['cover_art', deleteCover]
	])('removes the %s of the old organization when the next one has none', async (field, remove) => {
		const user = userEvent.setup();
		const { load, submit } = mount({ ...A, tags: [], [field]: '/a.png' });
		let answer!: (value: unknown) => void;
		addTags.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
		await user.click(screen.getAllByRole('button', { name: /remove/i })[0]);
		await user.type(screen.getByLabelText('Tags'), 'mine{Enter}');
		const running = submit();
		await load({ ...B, tags: [] });
		answer({});
		await running;

		expect(remove).toHaveBeenCalledExactlyOnceWith(
			expect.objectContaining({ path: { slug: 'a' } })
		);
	});

	it('saves the tags and images of the submit when the page changes before the form answer', async () => {
		const user = userEvent.setup();
		const { load } = mount({ ...A, tags: [], logo: '/a.png' });
		await user.click(screen.getAllByRole('button', { name: /remove/i })[0]);
		await user.type(screen.getByLabelText('Tags'), 'mine{Enter}');
		const afterAnswer = forms.submit?.() as AfterSubmit;
		await load({ ...B, tags: ['theirs'] });
		await afterAnswer({ result, update: vi.fn().mockResolvedValue(undefined) });

		expect(addTags).toHaveBeenCalledExactlyOnceWith(
			expect.objectContaining({ path: { slug: 'a' }, body: { tags: ['mine'] } })
		);
		expect(removeTags).not.toHaveBeenCalled();
		expect(deleteLogo).toHaveBeenCalledExactlyOnceWith(
			expect.objectContaining({ path: { slug: 'a' } })
		);
	});

	it('drops an unsaved image change when the page shows another organization', async () => {
		const user = userEvent.setup();
		const { load, submit } = mount({ ...A, tags: [], logo: '/a.png' });
		await user.click(screen.getAllByRole('button', { name: /remove/i })[0]);
		await load({ ...B, tags: [], logo: '/b.png' });
		await submit();
		expect(deleteLogo).not.toHaveBeenCalled();
	});

	it('starts the image work only after the tag save ended', async () => {
		const user = userEvent.setup();
		const { submit } = mount({ ...A, tags: [], logo: '/logo.png' });
		let answer!: (value: unknown) => void;
		addTags.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
		await user.click(screen.getAllByRole('button', { name: /remove/i })[0]);
		await user.type(screen.getByLabelText('Tags'), 'mine{Enter}');
		const running = submit();
		await new Promise((resolve) => setTimeout(resolve));
		expect(addTags).toHaveBeenCalledOnce();
		expect(deleteLogo).not.toHaveBeenCalled();

		answer({});
		await running;
		expect(deleteLogo).toHaveBeenCalledOnce();
	});
});

describe('org settings: image save failure', () => {
	const banner = 'Your organization settings have been updated successfully.';
	const A = { id: 'org-a', slug: 'a', name: 'Org A' };
	const B = { id: 'org-b', slug: 'b', name: 'Org B' };

	function mount(org: Record<string, unknown>) {
		toastError.mockReset();
		deleteLogo.mockReset().mockResolvedValue({});
		uploadLogo.mockReset().mockResolvedValue({ data: { logo: '/new.png' } });
		vi.spyOn(console, 'error').mockImplementation(() => undefined);
		const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
		const props = (over: Record<string, unknown>, form: unknown) => ({
			client,
			component: Page,
			componentProps: {
				data: {
					isOwner: false,
					canEditOrganization: false,
					organization: makeOrg(over),
					membershipQuestionnaires: [],
					warningCounts: COUNTS,
					continueSetupHref: null
				},
				form
			}
		});
		const user = userEvent.setup();
		const { container, rerender, unmount } = render(QueryClientTestWrapper, {
			props: props(org, null)
		});
		const update = vi.fn(() => rerender(props(org, { success: true })));
		return {
			user,
			update,
			unmount,
			load: (over: Record<string, unknown>) => rerender(props(over, null)),
			submit: () => (forms.submit?.() as AfterSubmit)({ result, update }),
			pickLogo: async () => {
				const input = container.querySelector<HTMLInputElement>('input[type="file"]');
				await user.upload(
					input as HTMLInputElement,
					new File(['x'], 'me.png', { type: 'image/png' })
				);
				await user.click(await screen.findByRole('button', { name: 'save' }));
			}
		};
	}

	it('shows no success banner until a refused logo removal is stored', async () => {
		const { user, submit } = mount({ ...A, logo: '/a.png' });
		deleteLogo.mockResolvedValueOnce({ error: {} });
		await user.click(screen.getByRole('button', { name: /remove image/i }));

		await submit();
		expect(screen.queryByText(banner)).not.toBeInTheDocument();
		expect(screen.getByText('Failed to remove the logo')).toBeInTheDocument();
		expect(toastError).toHaveBeenCalledExactlyOnceWith('Failed to remove the logo');

		await submit();
		expect(deleteLogo).toHaveBeenCalledTimes(2);
		expect(screen.getByText(banner)).toBeInTheDocument();
	});

	it('shows no success banner until a refused upload is stored', async () => {
		const { submit, pickLogo } = mount(A);
		uploadLogo.mockResolvedValueOnce({ error: { detail: 'Too big' } });
		await pickLogo();

		await submit();
		expect(screen.queryByText(banner)).not.toBeInTheDocument();
		expect(screen.getByText('Failed to upload logo - Too big')).toBeInTheDocument();

		await submit();
		expect(uploadLogo).toHaveBeenCalledTimes(2);
		expect(uploadLogo.mock.calls[1][0].body.logo).toBe(uploadLogo.mock.calls[0][0].body.logo);
		expect(screen.getByText(banner)).toBeInTheDocument();
	});

	it('names the old organization and keeps the edits of the new one', async () => {
		const { load, submit, pickLogo, update } = mount(A);
		let answer!: (value: unknown) => void;
		uploadLogo.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
		await pickLogo();
		const running = submit();
		await load(B);
		answer({ error: { detail: 'Too big' } });
		await running;

		expect(toastError).toHaveBeenCalledExactlyOnceWith('Failed to upload logo - Too big', {
			description: 'Org A'
		});
		expect(update).not.toHaveBeenCalled();
		expect(screen.getByRole('button', { name: /save changes/i })).toBeEnabled();
	});

	it.each([
		['failure', 1],
		['error', 1],
		['success', 0]
	])('after a change of organization, a form answer "%s" gives %i toasts', async (type, count) => {
		const { load, update } = mount(A);
		const afterAnswer = forms.submit?.() as AfterSubmit;
		await load(B);
		await afterAnswer({ result: { type }, update });
		expect(update).not.toHaveBeenCalled();
		expect(toastError).toHaveBeenCalledTimes(count);
		if (count) {
			expect(toastError).toHaveBeenCalledWith(expect.any(String), { description: 'Org A' });
		}
	});

	it('still reports unsaved tags when the user left the organization pages', async () => {
		toastError.mockReset();
		addTags.mockReset().mockResolvedValue({ error: { detail: 'no' } });
		const data: Record<string, unknown> = {
			isOwner: false,
			canEditOrganization: false,
			organization: makeOrg(A),
			membershipQuestionnaires: [],
			warningCounts: COUNTS,
			continueSetupHref: null
		};
		const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
		const { unmount } = render(QueryClientTestWrapper, {
			props: { client, component: Page, componentProps: { data, form: null } }
		});
		await userEvent.setup().type(screen.getByLabelText('Tags'), 'mine{Enter}');
		const afterAnswer = forms.submit?.() as AfterSubmit;
		unmount();
		data.organization = undefined; // The `data` of a page such as /account/profile.
		await afterAnswer({ result, update: vi.fn() });
		expect(toastError).toHaveBeenCalledExactlyOnceWith(
			'Failed to save the tags. Please try again.'
		);
	});

	it.each([
		['failure', 1],
		['success', 0]
	])('on another page of the same organization, "%s" gives %i toasts', async (type, count) => {
		const { update, unmount } = mount(A);
		const afterAnswer = forms.submit?.() as AfterSubmit;
		unmount();
		update.mockImplementation(async () => undefined);
		await afterAnswer({ result: { type }, update });
		// update() reloads the data of the organization after a success.
		expect(update).toHaveBeenCalledOnce();
		expect(toastError).toHaveBeenCalledTimes(count);
	});
});
