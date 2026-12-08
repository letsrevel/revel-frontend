import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi, afterEach } from 'vitest';
import type { DestinationSchema } from '$lib/api/generated/types.gen';
import DestinationCard from './DestinationCard.svelte';

const base: DestinationSchema = {
	id: 'd1',
	name: 'Ops channel',
	provider: 'discord',
	enabled: true,
	target_hint: 'discord.com/…9f2a',
	event_types: ['ticket.sold', 'rsvp.updated'],
	summary_cadence: 'daily',
	summary_hour: 9,
	include_attendee_names: false,
	created_at: '2026-01-01T00:00:00Z',
	updated_at: '2026-01-01T00:00:00Z'
};

function setup(over: Partial<DestinationSchema> = {}, props: Record<string, unknown> = {}) {
	const handlers = { onTest: vi.fn(), onToggle: vi.fn(), onDelete: vi.fn() };
	render(DestinationCard, {
		destination: { ...base, ...over },
		editHref: '/edit',
		...handlers,
		...props
	});
	return handlers;
}

describe('DestinationCard', () => {
	it('shows name, provider, masked hint, events, summary and health', () => {
		setup();
		expect(screen.getByRole('heading', { name: 'Ops channel' })).toBeTruthy();
		expect(screen.getByTestId('target-hint').textContent).toBe('discord.com/…9f2a');
		expect(screen.getByText('Ticket sold, RSVP updated')).toBeTruthy();
		expect(screen.getByText(/^Daily at 9:00\s?AM$/)).toBeTruthy();
		expect(screen.getByText('Active')).toBeTruthy();
	});

	it('announces the test result in a status region', () => {
		setup({}, { testResult: { ok: false, error_class: 'http_404', status: 404 } });
		const region = screen.getByRole('status');
		expect(region.textContent).toContain('refused or removed');
		expect(region.textContent).toContain('http_404');
	});

	it('keeps an empty status region before any test', () => {
		setup();
		expect(screen.getByRole('status').textContent?.trim()).toBe('');
	});

	it('wires test and toggle', async () => {
		const h = setup();
		await userEvent.click(screen.getByRole('button', { name: /Send test/ }));
		await userEvent.click(screen.getByRole('button', { name: /Disable/ }));
		expect(h.onTest).toHaveBeenCalled();
		expect(h.onToggle).toHaveBeenCalled();
	});

	it('offers Enable for a disabled destination', () => {
		setup({ enabled: false, disabled_reason: 'disabled by the organization' });
		expect(screen.getByRole('button', { name: /Enable/ })).toBeTruthy();
		expect(screen.getByText('Disabled by you')).toBeTruthy();
		// The known reason is conveyed by the localized badge, not the raw English text.
		expect(screen.queryByText('disabled by the organization')).toBeNull();
		expect(screen.queryByText('Reason:')).toBeNull();
	});

	it('shows the raw reason only when it is not a known one', () => {
		setup({ enabled: false, disabled_reason: 'too many failures' });
		expect(screen.getByText('Reason:')).toBeTruthy();
		expect(screen.getByText('too many failures')).toBeTruthy();
	});

	it('hides edit, test and enable when Revel disabled it', () => {
		setup({ enabled: false, disabled_reason: 'disabled by an admin' });
		expect(screen.getByTestId('locked-by-revel')).toBeTruthy();
		expect(screen.queryByRole('button', { name: /Enable/ })).toBeNull();
		expect(screen.queryByRole('button', { name: /Send test/ })).toBeNull();
		expect(screen.queryByRole('link', { name: /Edit/ })).toBeNull();
		expect(screen.getByRole('button', { name: /Delete/ })).toBeTruthy();
	});

	it('warns when names are paused for outdated terms', () => {
		setup({ include_attendee_names: true, attendee_names_terms_current: false });
		expect(screen.getByTestId('names-paused')).toBeTruthy();
	});

	it('names the destination in the delete dialog and confirms', async () => {
		const h = setup();
		await userEvent.click(screen.getByRole('button', { name: /Delete/ }));
		const dialog = await screen.findByRole('dialog');
		expect(dialog.textContent).toContain('Ops channel');
		await userEvent.click(screen.getByRole('button', { name: 'Delete destination' }));
		expect(h.onDelete).toHaveBeenCalled();
	});

	describe('paused clock', () => {
		afterEach(() => vi.useRealTimers());

		it('drops the paused badge and row once paused_until passes', async () => {
			vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
			vi.setSystemTime(new Date('2026-06-01T12:00:00Z'));
			setup({ paused_until: '2026-06-01T12:01:00Z' });
			expect(screen.getByText('Paused')).toBeTruthy();
			await vi.advanceTimersByTimeAsync(62_000);
			expect(screen.queryByText('Paused')).toBeNull();
			expect(screen.getByText('Active')).toBeTruthy();
		});

		it('re-arms past the setTimeout cap for a pause longer than 24.8 days', async () => {
			vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
			vi.setSystemTime(new Date('2026-06-01T12:00:00Z'));
			setup({ paused_until: '2026-07-01T12:00:00Z' });
			expect(screen.getByText('Paused')).toBeTruthy();
			await vi.advanceTimersByTimeAsync(2 ** 31 - 1);
			expect(screen.getByText('Paused')).toBeTruthy();
			await vi.advanceTimersByTimeAsync(30 * 86_400_000 - (2 ** 31 - 1) + 2_000);
			expect(screen.queryByText('Paused')).toBeNull();
		});
	});

	describe('owner review', () => {
		const marked = { enabled: false, owner_review_required: true } as const;

		it('lets the owner enable and shows the review notice', async () => {
			const h = setup(marked, { isOwner: true });
			expect(screen.getByTestId('owner-review').textContent).toContain(
				'Review needed after the ownership transfer'
			);
			await userEvent.click(screen.getByRole('button', { name: /Enable/ }));
			expect(h.onToggle).toHaveBeenCalled();
		});

		it('disables enable, test and edit for staff, keeps delete', () => {
			setup(marked, { isOwner: false });
			expect(screen.getByRole('button', { name: /Enable/ }).hasAttribute('disabled')).toBe(true);
			expect(screen.getByRole('button', { name: /Send test/ }).hasAttribute('disabled')).toBe(true);
			expect(screen.getByRole('button', { name: /Edit/ }).hasAttribute('disabled')).toBe(true);
			expect(screen.getByRole('button', { name: /Delete/ }).hasAttribute('disabled')).toBe(false);
		});

		it('gives the owner no "enable it" instruction on an unsupported provider', () => {
			setup({ ...marked, provider: 'generic' }, { isOwner: true });
			const text = screen.getByTestId('owner-review').textContent ?? '';
			expect(text).toContain('Review needed after the ownership transfer');
			expect(text).not.toContain('enable it');
		});

		it('keeps disable available to staff on an enabled marked destination', () => {
			setup({ enabled: true, owner_review_required: true }, { isOwner: false });
			expect(screen.getByRole('button', { name: /Disable/ }).hasAttribute('disabled')).toBe(false);
		});

		it('shows no review notice for a plain disabled destination', () => {
			setup({ enabled: false });
			expect(screen.queryByTestId('owner-review')).toBeNull();
			expect(screen.getByRole('button', { name: /Enable/ }).hasAttribute('disabled')).toBe(false);
		});

		it('lets the Revel lock win: no review notice, no actions', () => {
			setup({ ...marked, disabled_reason: 'disabled by an admin' }, { isOwner: true });
			expect(screen.queryByTestId('owner-review')).toBeNull();
			expect(screen.getByTestId('locked-by-revel')).toBeTruthy();
			expect(screen.queryByRole('button', { name: /Enable/ })).toBeNull();
		});
	});
});
