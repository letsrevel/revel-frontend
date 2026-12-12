import { render, screen, waitFor, fireEvent } from '@testing-library/svelte';
import { describe, it, expect, vi, afterEach } from 'vitest';
import * as m from '$lib/paraglide/messages.js';
import { setLocale } from '$lib/paraglide/runtime.js';
import Page from './+page.svelte';
import type { PageData } from './$types';

vi.mock('$lib/stores/auth.svelte', () => ({
	authStore: { accessToken: 'token', user: null, setUser: vi.fn() }
}));
const pageStore = vi.hoisted(() => ({ set: vi.fn() as (value: unknown) => void }));
vi.mock('$app/stores', async () => {
	const { writable } = await import('svelte/store');
	const store = writable({
		url: new URL('http://localhost/account/profile'),
		data: { tenant: null, features: { telegram: false } }
	});
	pageStore.set = store.set;
	return { page: { subscribe: store.subscribe } };
});
function setUrl(url: string): void {
	pageStore.set({
		url: new URL(url),
		data: { tenant: null, features: { telegram: false } }
	});
}
const gotoMock = vi.hoisted(() => vi.fn());
vi.mock('$app/forms', () => ({
	applyAction: vi.fn(),
	// Runs the page's own submit callback with a successful save, no network.
	enhance: (
		form: HTMLFormElement,
		submit: () => (opts: { result: unknown }) => Promise<void> | undefined
	) => {
		form.addEventListener('submit', (event) => {
			event.preventDefault();
			const after = submit();
			void after?.({
				result: { type: 'success', data: { user: { first_name: 'Ada', language: 'en' } } }
			});
		});
		return { destroy: vi.fn() };
	}
}));
vi.mock('$app/navigation', () => ({ goto: gotoMock }));
vi.mock('$lib/api/generated', () => ({ accountResendVerificationEmail: vi.fn() }));
vi.mock('$lib/components/profile/DietaryPreferencesManager.svelte', async () => ({
	default: (await import('$lib/components/common/__mocks__/StubPlatformFooter.svelte')).default
}));
vi.mock('$lib/components/profile/DietaryRestrictionsManager.svelte', async () => ({
	default: (await import('$lib/components/common/__mocks__/StubPlatformFooter.svelte')).default
}));
vi.mock('$lib/components/profile/TelegramConnectionManager.svelte', async () => ({
	default: (await import('$lib/components/common/__mocks__/StubPlatformFooter.svelte')).default
}));
vi.mock('$lib/components/profile/ProfilePictureUploader.svelte', async () => ({
	default: (await import('$lib/components/common/__mocks__/StubPlatformFooter.svelte')).default
}));
vi.mock('$lib/components/forms/MarkdownEditor.svelte', async () => ({
	default: (await import('$lib/components/common/__mocks__/StubPlatformFooter.svelte')).default
}));

function dataWithPronouns(pronouns: string): PageData {
	return {
		user: {
			email: 'a@example.com',
			email_verified: true,
			first_name: 'Ada',
			last_name: 'Lovelace',
			preferred_name: '',
			display_name: 'Ada',
			pronouns,
			language: 'en',
			bio: '',
			profile_picture_url: null
		}
	} as unknown as PageData;
}

describe('profile page pronoun label', () => {
	afterEach(() => {
		setLocale('en', { reload: false });
	});

	it('points the label at the free-text input when the saved value is not in the German list', () => {
		setLocale('de', { reload: false });
		render(Page, { props: { data: dataWithPronouns('she/her'), form: null } });
		const field = screen.getByLabelText(m['profilePage.pronounsLabel']());
		expect(field.id).toBe('pronouns');
		expect(field.tagName).toBe('INPUT');
	});

	it('points the label at the select when the saved value is in the English list', () => {
		setLocale('en', { reload: false });
		render(Page, { props: { data: dataWithPronouns('she/her'), form: null } });
		const field = screen.getByLabelText(m['profilePage.pronounsLabel']());
		expect(field.id).toBe('pronouns-select');
		expect(field.tagName).toBe('SELECT');
	});
});

describe('profile page photo hint (event gate)', () => {
	afterEach(() => {
		setUrl('http://localhost/account/profile');
	});

	it('shows the banner sentence and the photo hint when redirect is set', () => {
		setUrl('http://localhost/account/profile?redirect=%2Fevents%2Fx&gate=complete_profile');
		render(Page, { props: { data: dataWithPronouns(''), form: null } });
		expect(screen.getByText(m['profile.photoWhyComplete']())).toBeInTheDocument();
		expect(screen.getByText(m['profile.photoHint']())).toHaveAttribute(
			'id',
			'profile-photo-gate-hint'
		);
	});

	it('shows neither without the gate marker or redirect', () => {
		render(Page, { props: { data: dataWithPronouns(''), form: null } });
		expect(screen.queryByText(m['profile.photoWhyComplete']())).not.toBeInTheDocument();
		expect(screen.queryByText(m['profile.photoHint']())).not.toBeInTheDocument();
	});

	it('shows neither for a plain redirect from another link', () => {
		setUrl('http://localhost/account/profile?redirect=%2Fevents%2Fx');
		render(Page, { props: { data: dataWithPronouns(''), form: null } });
		expect(screen.queryByText(m['profile.photoWhyComplete']())).not.toBeInTheDocument();
		expect(screen.queryByText(m['profile.photoHint']())).not.toBeInTheDocument();
	});
});

describe('profile page org gate (#1455)', () => {
	afterEach(() => {
		setUrl('http://localhost/account/profile');
	});

	it('shows the org wording and not the event wording', () => {
		setUrl('http://localhost/account/profile?redirect=%2Forg%2Facme&gate=membership_profile');
		render(Page, { props: { data: dataWithPronouns(''), form: null } });
		expect(screen.getByText(m['profile.photoWhyCompleteOrg']())).toBeInTheDocument();
		expect(screen.getByText(m['profile.photoHintOrg']())).toHaveAttribute(
			'id',
			'profile-photo-gate-hint'
		);
		expect(screen.queryByText(m['profile.photoWhyComplete']())).not.toBeInTheDocument();
		expect(screen.queryByText(m['profile.photoHint']())).not.toBeInTheDocument();
	});

	it('shows the org wording without a redirect, and no return sentence', () => {
		setUrl('http://localhost/account/profile?gate=membership_profile');
		render(Page, { props: { data: dataWithPronouns(''), form: null } });
		expect(screen.getByText(m['profile.photoWhyCompleteOrg']())).toBeInTheDocument();
		expect(screen.getByText(m['profile.photoHintOrg']())).toBeInTheDocument();
		expect(screen.queryByText(m['profile.completeToReturn']())).not.toBeInTheDocument();
	});

	it('keeps the event wording for the event gate', () => {
		setUrl('http://localhost/account/profile?redirect=%2Fevents%2Fx&gate=complete_profile');
		render(Page, { props: { data: dataWithPronouns(''), form: null } });
		expect(screen.queryByText(m['profile.photoWhyCompleteOrg']())).not.toBeInTheDocument();
		expect(screen.queryByText(m['profile.photoHintOrg']())).not.toBeInTheDocument();
	});

	async function saveWithRedirect(redirect: string): Promise<void> {
		setUrl(
			`http://localhost/account/profile?gate=membership_profile&redirect=${encodeURIComponent(redirect)}`
		);
		gotoMock.mockReset();
		const { container } = render(Page, { props: { data: dataWithPronouns(''), form: null } });
		await fireEvent.submit(container.querySelector('form[action="?/updateProfile"]') as Element);
	}

	it('goes to a same-site redirect after the save', async () => {
		await saveWithRedirect('/org/acme/membership');
		await waitFor(() => expect(gotoMock).toHaveBeenCalledWith('/org/acme/membership'), {
			timeout: 3000
		});
	});

	it('never passes an off-site redirect to goto as is', async () => {
		await saveWithRedirect('https://evil.example/x');
		await waitFor(() => expect(gotoMock).toHaveBeenCalledTimes(1), { timeout: 3000 });
		expect(gotoMock).not.toHaveBeenCalledWith('https://evil.example/x');
		expect(gotoMock).toHaveBeenCalledWith('/');
	});
});
