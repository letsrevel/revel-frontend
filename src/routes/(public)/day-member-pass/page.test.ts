import { render, screen, waitFor, fireEvent } from '@testing-library/svelte';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import Page from './+page.svelte';
import type { DayMemberPass, DeleteOutcome, WaitingPass } from '$lib/server/day-member-pass';
import { formatDate, formatEventDate } from '$lib/utils/date';
import * as m from '$lib/paraglide/messages.js';

/** Stands in for `enhance`: counts the submits, then gives back `answer`. */
const posts = vi.hoisted(() => vi.fn());
const answer = vi.hoisted(() => ({ type: 'success' }));
// Never settles: a sent request stays in flight.
const update = vi.hoisted(() => vi.fn(() => new Promise<void>(() => undefined)));
vi.mock('$app/forms', () => ({
	enhance: (
		form: HTMLFormElement,
		submit: (input: { cancel: () => void }) => ((r: unknown) => unknown) | undefined
	) => {
		const onSubmit = async (event: Event) => {
			event.preventDefault();
			let cancelled = false;
			const done = submit({ cancel: () => (cancelled = true) });
			if (cancelled) return;
			posts(form.getAttribute('action'));
			await done?.({ result: answer, update });
		};
		form.addEventListener('submit', onSubmit);
		return { destroy: () => form.removeEventListener('submit', onSubmit) };
	}
}));
const waiting: WaitingPass = {
	state: 'waiting',
	eventName: 'Summer Night',
	// 23:30 UTC on 1 June is 2 June in Vienna.
	eventStart: '2027-06-01T23:30:00Z',
	eventTimezone: 'Europe/Vienna',
	organizationName: 'Verein X',
	organizationSlug: 'verein-x',
	eventLocation: 'Hall 1',
	eventLocationUrl: 'https://maps.example.org/x',
	tierName: 'Door',
	fullName: 'Ada Lovelace',
	email: 'ada@example.com',
	qrDataUrl: 'data:image/png;base64,QR',
	texts: ['**Rules of the club**'],
	deleteAfter: '2027-06-03T12:00:00Z',
	dataNotice: 'We keep your **data** safe.',
	contactEmail: 'contact@example.org',
	pdfUrl: 'https://api.example.org/day-member-pass/pdf?token=t',
	appleWalletUrl: 'https://api.example.org/day-member-pass/apple?token=t',
	googleWalletUrl: 'https://pay.google.com/gp/v/save/x'
};

const ended = (state: 'confirmed' | 'deleted' | 'cancelled'): DayMemberPass => ({
	state,
	eventName: waiting.eventName,
	eventStart: waiting.eventStart,
	eventTimezone: waiting.eventTimezone,
	organizationName: waiting.organizationName,
	organizationSlug: waiting.organizationSlug
});

const props = (pass: DayMemberPass, result?: DeleteOutcome) =>
	({ data: { token: 'tok/1', pass }, form: result ? { result } : undefined }) as never;

const renderPage = (pass: DayMemberPass = waiting, result?: DeleteOutcome) =>
	render(Page, { props: props(pass, result) });

function expectNoTicket(): void {
	expect(screen.queryByRole('img')).not.toBeInTheDocument();
	expect(screen.queryByText('Yes, delete my data')).not.toBeInTheDocument();
	expect(document.body).not.toHaveTextContent(/Ada|ada@|Rules of the club/);
}

const heading = () => screen.getByRole('heading', { level: 1 });

describe('day-member-pass page', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		answer.type = 'success';
	});

	it('shows the ticket, with the date in the event timezone', () => {
		renderPage();
		expect(screen.getByText('Summer Night')).toBeInTheDocument();
		const date = formatEventDate(waiting.eventStart, 'Europe/Vienna');
		expect(date).toMatch(/\b2 Jun\b/);
		expect(screen.getByText(date)).toBeInTheDocument();
		for (const text of ['Hall 1', 'Door', 'Ada Lovelace', 'ada@example.com']) {
			expect(screen.getByText(text)).toBeInTheDocument();
		}
		expect(screen.getByText('Rules of the club').tagName).toBe('STRONG');
		expect(screen.getByRole('link', { name: 'Open the map' })).toHaveAttribute(
			'href',
			waiting.eventLocationUrl
		);
		const organization = { organization: 'Verein X' };
		expect(screen.getByText(m['dayMember.checkInNotice'](organization))).toBeInTheDocument();
		expect(
			screen.getByText(m['dayMember.waitingSubtitle']({ ...organization, event: 'Summer Night' }))
		).toBeInTheDocument();
		expect(screen.getByRole('heading', { name: m['dayMember.textsTitle']() })).toBeInTheDocument();
		const deleteBy = formatDate(waiting.deleteAfter, 'Europe/Vienna');
		expect(
			screen.getByText(m['dayMember.dataDeleteAfter']({ date: deleteBy }))
		).toBeInTheDocument();
		// At once: the image comes with the page data, not from a client effect.
		expect(screen.getByRole('img', { name: 'QR code of your ticket' })).toHaveAttribute(
			'src',
			waiting.qrDataUrl
		);
		expect(document.head.querySelector('meta[name="robots"]')).toHaveAttribute(
			'content',
			'noindex,nofollow'
		);
	});

	const files = [
		['Download PDF', 'pdfUrl'],
		['Add to Apple Wallet', 'appleWalletUrl'],
		['Add to Google Wallet', 'googleWalletUrl']
	] as const;

	it.each(files)('gives a plain link for "%s" that sends no referrer', (name, key) => {
		renderPage();
		const link = screen.getByRole('link', { name });
		expect(link).toHaveAttribute('href', waiting[key]);
		expect(link.getAttribute('rel')?.split(' ')).toEqual(
			expect.arrayContaining(['external', 'noreferrer'])
		);
	});

	it.each(files)('leaves out only "%s" when it has no URL', (name, key) => {
		renderPage({ ...waiting, [key]: null });
		const shown = files.filter(
			// Not by role: an anchor without a URL has no link role.
			([label]) => screen.queryByText(label) ?? screen.queryByAltText(label)
		);
		expect(shown.map(([label]) => label)).toEqual(
			files.map(([label]) => label).filter((label) => label !== name)
		);
	});

	it('says in the question that saved files stop working too', () => {
		renderPage();
		expect(screen.getByText(/also in a file or wallet pass that you saved/)).toBeInTheDocument();
	});

	it('says so when there is no QR code', () => {
		renderPage({ ...waiting, qrDataUrl: null });
		expect(screen.getByRole('alert')).toHaveTextContent(m['dayMember.qrFailed']());
		expect(screen.queryByRole('img', { name: m['dayMember.qrAlt']() })).not.toBeInTheDocument();
	});

	it.each(['throttled', 'error'] as const)(
		'offers a retry that reloads the page on the %s view',
		(state) => {
			renderPage({ state });
			// By text: testing-library gives `href=""` no link role, browsers do.
			const retry = screen.getByText(m['dayMember.retry']());
			expect(retry.tagName).toBe('A');
			expect(retry).toHaveAttribute('href', '');
			expect(retry).toHaveAttribute('data-sveltekit-reload');
		}
	);

	it('uses the other notice without texts, and gives no map link without a URL', () => {
		renderPage({ ...waiting, texts: [], eventLocationUrl: null });
		const organization = { organization: 'Verein X' };
		expect(screen.queryByText(m['dayMember.checkInNotice'](organization))).not.toBeInTheDocument();
		expect(screen.getByText(m['dayMember.checkInNoticeNoTexts'](organization))).toBeInTheDocument();
		expect(screen.queryByRole('link', { name: 'Open the map' })).not.toBeInTheDocument();
	});

	it('shows the data notice, the contact and the privacy link', () => {
		renderPage();
		expect(
			screen.getByRole('heading', { name: m['dayMember.yourDataTitle']() })
		).toBeInTheDocument();
		expect(screen.getByText('data').tagName).toBe('STRONG');
		expect(screen.getByText(m['dayMember.contactLabel']())).toBeInTheDocument();
		expect(screen.getByRole('link', { name: 'contact@example.org' })).toHaveAttribute(
			'href',
			'mailto:contact@example.org'
		);
		expect(screen.getByRole('link', { name: m['dayMember.privacyLink']() })).toHaveAttribute(
			'href',
			'/legal/privacy'
		);
	});

	it('keeps the email address of a guest buyer in the notice, as one mail link', () => {
		const address = 'greta_guest.buyer+e2e@example.net';
		renderPage({ ...waiting, dataNotice: `We got your data from <${address}>. They bought it.` });
		expect(screen.getByRole('link', { name: address })).toHaveAttribute(
			'href',
			`mailto:${address}`
		);
	});

	it('leaves out a missing notice and contact, and keeps the privacy link', () => {
		renderPage({ ...waiting, dataNotice: null, contactEmail: null });
		expect(screen.queryByText(m['dayMember.contactLabel']())).not.toBeInTheDocument();
		expect(document.querySelector('a[href^="mailto:"]')).toBeNull();
		expect(document.body).not.toHaveTextContent('We keep your');
		expect(screen.getByRole('link', { name: m['dayMember.privacyLink']() })).toBeInTheDocument();
	});

	it('does not let the contact address add mail headers', () => {
		renderPage({ ...waiting, contactEmail: 'a@example.org?bcc=x@example.org' });
		expect(document.querySelector('a[href^="mailto:"]')?.getAttribute('href')).not.toContain('?');
	});

	it.each([
		['waiting', waiting],
		['deleted', ended('deleted')],
		['confirmed', ended('confirmed')],
		['cancelled', ended('cancelled')],
		['not_found', { state: 'not_found' } as const],
		['error', { state: 'error' } as const]
	])('offers no account on the %s view', (_name, pass) => {
		renderPage(pass);
		expect(document.querySelector('a[href*="register"], a[href*="login"]')).toBeNull();
	});

	it('says that a hash of the email stays, before and right after the own deletion', async () => {
		const view = renderPage();
		expect(screen.getByText(m['dayMember.deleteHashNote']())).toBeInTheDocument();
		await view.rerender(props(ended('deleted'), 'deleted'));
		expect(heading()).toHaveTextContent(m['dayMember.deletedTitle']());
		expect(screen.getByText(m['dayMember.deleteHashNote']())).toBeInTheDocument();
	});

	it('says nothing about a hash later: the clean-up also gives "deleted", and keeps none', () => {
		renderPage(ended('deleted'));
		expect(screen.getByText(m['dayMember.deletedBody']())).toBeInTheDocument();
		expect(screen.queryByText(m['dayMember.deleteHashNote']())).not.toBeInTheDocument();
	});

	it('asks once, moves focus to the question, and back on cancel', async () => {
		renderPage();
		const trigger = screen.getByText('Delete my data');
		const details = trigger.closest('details') as HTMLDetailsElement;
		expect(details.open).toBe(false);

		await fireEvent.click(trigger);
		const question = screen.getByRole('heading', { name: 'Delete your data?' });
		await waitFor(() => expect(question).toHaveFocus());
		expect(screen.getByText(/You cannot undo this/)).toBeInTheDocument();
		expect(posts).not.toHaveBeenCalled();

		await fireEvent.click(screen.getByText('Keep my ticket'));
		expect(details.open).toBe(false);
		expect(trigger).toHaveFocus();
		expect(posts).not.toHaveBeenCalled();
	});

	it('posts only from the confirm button, keeps ?token=, and sends a double click once', async () => {
		renderPage();
		await fireEvent.click(screen.getByText('Delete my data'));
		const confirm = screen.getByText('Yes, delete my data').closest('button') as HTMLButtonElement;
		expect(confirm.closest('form')).toHaveAttribute('method', 'POST');
		await fireEvent.click(confirm);
		await fireEvent.click(confirm);
		expect(posts).toHaveBeenCalledExactlyOnceWith('?token=tok%2F1');
	});

	it.each(['throttled', 'error'] as const)(
		'keeps the ticket and announces a %s answer',
		(result) => {
			renderPage(waiting, result);
			expect(screen.getByRole('alert')).toHaveTextContent(
				result === 'throttled' ? 'Too many requests' : 'We could not delete your data'
			);
			expect(screen.getByText('Ada Lovelace')).toBeInTheDocument();
			expect(
				(screen.getByText('Delete my data').closest('details') as HTMLDetailsElement).open
			).toBe(true);
		}
	);

	it('keeps the ticket when the POST does not reach the server', async () => {
		answer.type = 'error';
		renderPage();
		await fireEvent.click(screen.getByText('Delete my data'));
		await fireEvent.click(screen.getByText('Yes, delete my data'));
		expect(await screen.findByRole('alert')).toHaveTextContent(m['dayMember.deleteFailed']());
		expect(screen.getByRole('img', { name: m['dayMember.qrAlt']() })).toBeInTheDocument();
		// `update` with an `error` result would put the error page in place of the ticket.
		expect(update).not.toHaveBeenCalled();
	});

	it.each([
		['deleted', 'Your data is deleted'],
		['confirmed', 'Your day membership is confirmed'],
		['not_found', 'This link is not valid']
	] as const)('replaces the ticket after the answer %s', async (result, title) => {
		const view = renderPage();
		await view.rerender(props(waiting, result));
		expect(heading()).toHaveTextContent(title);
		expectNoTicket();
		await waitFor(() => expect(document.activeElement).toContainElement(heading()));
		expect(document.activeElement).not.toBe(document.body);
	});

	it.each(['deleted', 'cancelled'] as const)(
		'shows the event and date, and no personal data, when %s',
		(state) => {
			renderPage(ended(state));
			expectNoTicket();
			expect(screen.getByText('Summer Night')).toBeInTheDocument();
			expect(
				screen.getByText(formatEventDate(waiting.eventStart, 'Europe/Vienna'))
			).toBeInTheDocument();
		}
	);

	it('links a confirmed person to the organization', () => {
		renderPage(ended('confirmed'));
		expectNoTicket();
		expect(screen.getByRole('link', { name: 'Go to Verein X' })).toHaveAttribute(
			'href',
			'/org/verein-x'
		);
	});

	it.each([
		['not_found', 'This link is not valid'],
		['throttled', 'Too many requests'],
		['error', 'The page did not load']
	] as const)('shows the %s view', (state, title) => {
		renderPage({ state });
		expect(heading()).toHaveTextContent(title);
		expectNoTicket();
	});
});
