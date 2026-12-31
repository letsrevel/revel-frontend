import { render, screen } from '@testing-library/svelte';
import { describe, it, expect, vi } from 'vitest';
import GuestQuestionnaireNotice from './GuestQuestionnaireNotice.svelte';

vi.mock('$app/state', () => ({
	page: {
		get url() {
			return new URL('http://localhost/events/acme/party/questionnaire/q-1');
		}
	}
}));

const back = encodeURIComponent('/events/acme/party/questionnaire/q-1');
const link = (name: string) => screen.queryByRole('link', { name });

describe('GuestQuestionnaireNotice', () => {
	it.each([
		['closed', 'This event is not taking answers right now'],
		['deadline', 'The time to answer has ended']
	] as const)(
		'%s: links to the event, and to the login for people with an account',
		(state, title) => {
			render(GuestQuestionnaireNotice, { props: { state, eventUrl: '/events/acme/party' } });
			expect(screen.getByRole('heading', { level: 2, name: title })).toBeInTheDocument();
			expect(link('Back to the event')).toHaveAttribute('href', '/events/acme/party');
			expect(link('Log in')).toHaveAttribute('href', `/login?returnUrl=${back}`);
			expect(link('Create account')).toBeNull();
		}
	);

	it('needs_account: links to login and registration', () => {
		render(GuestQuestionnaireNotice, {
			props: { state: 'needs_account', eventUrl: '/events/acme/party' }
		});
		expect(screen.getByRole('heading', { name: 'These questions need an account' })).toBeVisible();
		expect(link('Log in')).toHaveAttribute('href', `/login?returnUrl=${back}`);
		expect(link('Create account')).toHaveAttribute('href', `/register?returnUrl=${back}`);
	});
});
