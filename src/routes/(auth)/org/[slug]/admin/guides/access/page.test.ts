import { render, screen, within } from '@testing-library/svelte';
import { describe, expect, it } from 'vitest';
import Page from './+page.svelte';
import type { PageData } from './$types';

const ADMIN = '/org/acme/admin';

function renderGuide(viewer: 'owner' | Record<string, boolean>) {
	const data = {
		organization: { id: 'o1', slug: 'acme' },
		isOwner: viewer === 'owner',
		permissions: {
			organization_permissions: { o1: viewer === 'owner' ? 'owner' : { default: viewer } }
		}
	} as unknown as PageData;
	return render(Page, { props: { data } });
}

const where = (id: string) => within(screen.getByTestId(`access-guide-where-${id}`));

describe('access guide', () => {
	it('has one h1, and a named section with an h2 for each topic', () => {
		renderGuide('owner');
		expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
		expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Who can get in');

		const names = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
		expect(names).toEqual([
			'Seeing the event and taking part',
			'Invitations',
			'Members',
			'Questionnaires',
			'Bans and the name check',
			'Full events and the waitlist',
			'Draft, closed, cancelled and finished events',
			'Series passes',
			'Telegram, your own domain and outside platforms'
		]);
		expect(screen.getAllByRole('region').map((r) => r.getAttribute('aria-labelledby'))).toEqual(
			screen.getAllByRole('heading', { level: 2 }).map((h) => h.id)
		);
	});

	it('jumps from the contents to every section, and the section can take the focus', () => {
		renderGuide('owner');
		const nav = screen.getByRole('navigation', { name: 'On this page' });
		const links = within(nav).getAllByRole('link');
		expect(links).toHaveLength(9);
		for (const link of links) {
			const target = document.getElementById(link.getAttribute('href')?.slice(1) ?? '');
			expect(target).toHaveAccessibleName(link.textContent ?? '');
			expect(target).toHaveAttribute('tabindex', '-1');
		}
	});

	it('uses the names of the settings as the screens show them', () => {
		renderGuide('owner');
		const invitations = within(screen.getByRole('region', { name: 'Invitations' }));
		expect(invitations.getByText('May exceed capacity:')).toBeInTheDocument();
		expect(invitations.getByText('Waive application deadline:')).toBeInTheDocument();
		expect(document.body.textContent).not.toMatch(/\{\w+\}|undefined/);
	});

	it('says what a guest needs to go over the capacity', () => {
		renderGuide('owner');
		const invitations = screen.getByRole('region', { name: 'Invitations' });
		expect(invitations).toHaveTextContent(
			'A guest needs an invitation link with this permission. With a personal invitation only, they must log in or create an account first.'
		);
	});

	it('links the owner to each page', () => {
		renderGuide('owner');
		const page = (id: string) => where(id).getByRole('link').getAttribute('href');
		expect(page('visibility-and-type')).toBe(`${ADMIN}/events`);
		expect(page('members')).toBe(`${ADMIN}/members`);
		expect(page('questionnaires')).toBe(`${ADMIN}/questionnaires`);
		expect(page('bans')).toBe(`${ADMIN}/blacklist`);
		expect(page('series-passes')).toBe(`${ADMIN}/event-series`);
		expect(page('other-ways-in')).toBe(`${ADMIN}/integrations`);
	});

	it('shows staff without the permission a note in place of the link', () => {
		renderGuide({ manage_members: false });
		for (const id of ['members', 'bans']) {
			expect(where(id).queryByRole('link')).toBeNull();
			expect(where(id).getByText(/Needs the "Manage members" permission/)).toBeInTheDocument();
		}
		expect(where('other-ways-in').queryByRole('link')).toBeNull();
		expect(
			where('other-ways-in').getByText('Only an owner can open this page.')
		).toBeInTheDocument();
		expect(where('questionnaires').getByRole('link')).toBeInTheDocument();
	});

	it('links staff with the permission to members and blacklist, but not to integrations', () => {
		renderGuide({ manage_members: true });
		expect(where('members').getByRole('link')).toBeInTheDocument();
		expect(where('bans').getByRole('link')).toBeInTheDocument();
		expect(where('other-ways-in').queryByRole('link')).toBeNull();
	});

	it('stays out of search engines', () => {
		renderGuide('owner');
		expect(document.head.querySelector('meta[name="robots"]')).toHaveAttribute(
			'content',
			'noindex, nofollow'
		);
	});
});
