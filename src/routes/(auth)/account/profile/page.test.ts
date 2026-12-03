import { render, screen } from '@testing-library/svelte';
import { describe, it, expect, vi, afterEach } from 'vitest';
import * as m from '$lib/paraglide/messages.js';
import { setLocale } from '$lib/paraglide/runtime.js';
import Page from './+page.svelte';
import type { PageData } from './$types';

vi.mock('$lib/stores/auth.svelte', () => ({
	authStore: { accessToken: 'token', user: null }
}));
vi.mock('$app/stores', async () => {
	const { readable } = await import('svelte/store');
	return {
		page: readable({
			url: new URL('http://localhost/account/profile'),
			data: { tenant: null, features: { telegram: false } }
		})
	};
});
vi.mock('$app/navigation', () => ({ goto: vi.fn() }));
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
