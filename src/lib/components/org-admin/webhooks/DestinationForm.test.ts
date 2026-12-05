import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi } from 'vitest';
import type { DestinationSchema } from '$lib/api/generated/types.gen';
import { buildUpdatePayload, type DestinationFormValues } from '$lib/utils/webhooks';
import DestinationForm from './DestinationForm.svelte';

vi.mock('$app/paths', () => ({ resolve: (p: string) => p }));

const stored: DestinationSchema = {
	id: 'd1',
	name: 'Ops',
	provider: 'slack',
	enabled: true,
	target_hint: 'hooks.slack.com/…ab12',
	event_types: ['ticket.sold'],
	include_attendee_names: false,
	created_at: '2026-01-01T00:00:00Z',
	updated_at: '2026-01-01T00:00:00Z'
};
const terms = { version: 'v1', available: true };

function setup(props: Record<string, unknown> = {}) {
	const onSubmit = vi.fn();
	render(DestinationForm, {
		mode: 'create',
		eventTypes: ['ticket.sold', 'rsvp.updated', 'brand.new'],
		terms,
		cancelHref: '/back',
		onSubmit,
		...props
	});
	return onSubmit;
}

describe('DestinationForm', () => {
	it('never renders the generic provider', () => {
		setup();
		expect(screen.getAllByRole('radio', { name: /Discord|Slack|Pushover/ })).toHaveLength(3);
		expect(screen.queryByText(/generic/i)).toBeNull();
	});

	it('lists an unknown event type under its raw name', () => {
		setup();
		expect(screen.getByRole('checkbox', { name: 'brand.new' })).toBeTruthy();
	});

	it('edit mode shows the masked hint only and empty credential inputs', async () => {
		const onSubmit = setup({ mode: 'edit', initial: stored });
		expect(screen.getByTestId('webhook-target-hint').textContent).toContain(
			'hooks.slack.com/…ab12'
		);
		const url = screen.getByLabelText(/^Incoming webhook URL/) as HTMLInputElement;
		expect(url.value).toBe('');
		expect(url.required).toBe(false);
		expect(url.type).toBe('password');
		expect(screen.getByText(/Leave empty to keep the current value/)).toBeTruthy();

		await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
		expect(onSubmit).toHaveBeenCalledTimes(1);
		const values = onSubmit.mock.calls[0][0] as DestinationFormValues;
		const payload = buildUpdatePayload(values, stored);
		expect('credentials' in payload).toBe(false);
		expect(payload.name).toBe('Ops');
	});

	it('offers "Organization default" for the timezone on create', async () => {
		setup({ mode: 'create' });
		await userEvent.click(screen.getByRole('radio', { name: 'Daily' }));
		expect(screen.getByRole('option', { name: 'Organization default' })).toBeTruthy();
	});

	it('hides "Organization default" in edit mode when a timezone is stored', () => {
		setup({
			mode: 'edit',
			initial: { ...stored, summary_cadence: 'daily', timezone: 'Europe/Rome' }
		});
		expect(screen.getByLabelText('Time zone')).toBeTruthy();
		expect(screen.queryByRole('option', { name: /default/i })).toBeNull();
	});

	it('keeps the default option after the user picks a zone (stored null)', async () => {
		setup({ mode: 'edit', initial: { ...stored, summary_cadence: 'daily', timezone: null } });
		await userEvent.selectOptions(screen.getByLabelText('Time zone'), 'Europe/Rome');
		expect(screen.getByRole('option', { name: /default/i })).toBeTruthy();
	});

	it('keeps the default option in edit mode while no timezone is stored', () => {
		setup({ mode: 'edit', initial: { ...stored, summary_cadence: 'daily', timezone: null } });
		expect(screen.getByRole('option', { name: /default/i })).toBeTruthy();
	});

	it('drops the default option once a zone is stored, and shows that zone', async () => {
		const initial = { ...stored, summary_cadence: 'daily' as const, timezone: null };
		const { rerender } = render(DestinationForm, {
			mode: 'edit',
			initial,
			eventTypes: ['ticket.sold'],
			terms,
			cancelHref: '/back',
			onSubmit: vi.fn()
		});
		expect(screen.getByRole('option', { name: /default/i })).toBeTruthy();
		await rerender({ initial: { ...initial, timezone: 'Europe/Berlin' } });
		expect(screen.queryByRole('option', { name: /default/i })).toBeNull();
		expect((screen.getByLabelText('Time zone') as HTMLSelectElement).value).toBe('Europe/Berlin');
	});

	it('toggles secret visibility with a swapping label', async () => {
		setup();
		const input = screen.getByLabelText(/^Webhook URL/) as HTMLInputElement;
		expect(input.type).toBe('password');
		expect(input.autocomplete).toBe('off');
		const toggle = screen.getByRole('button', { name: /Show Webhook URL/ });
		expect(toggle.hasAttribute('aria-pressed')).toBe(false);
		await userEvent.click(toggle);
		expect(input.type).toBe('text');
		expect(
			screen.getByRole('button', { name: /Hide Webhook URL/ }).hasAttribute('aria-pressed')
		).toBe(false);
	});

	it('create submits the typed credentials', async () => {
		const onSubmit = setup();
		await userEvent.type(screen.getByLabelText(/Name/), 'Alerts');
		await userEvent.type(screen.getByLabelText(/^Webhook URL/), 'https://discord.test/hook');
		await userEvent.click(screen.getByRole('button', { name: 'Create destination' }));
		expect(onSubmit).toHaveBeenCalledTimes(1);
		expect(onSubmit.mock.calls[0][0]).toMatchObject({
			provider: 'discord',
			name: 'Alerts',
			discordUrl: 'https://discord.test/hook'
		});
	});

	it('marks fields invalid and describes them', () => {
		setup({
			errors: {
				fieldErrors: {
					name: [{ key: 'validation' }],
					discord_url: [{ key: 'invalid_credentials' }]
				},
				formError: { kind: 'limit' }
			}
		});
		const name = screen.getByLabelText(/Name/);
		expect(name.getAttribute('aria-invalid')).toBe('true');
		expect(
			document.getElementById(name.getAttribute('aria-describedby') as string)?.textContent
		).toContain('This value is not valid.');
		const url = screen.getByLabelText(/^Webhook URL/);
		expect(url.getAttribute('aria-invalid')).toBe('true');
		expect(screen.getByTestId('webhook-form-error').textContent).toContain(
			'You reached the limit of destinations.'
		);
	});

	it('attendee names need the terms to be accepted', async () => {
		const onSubmit = setup({ mode: 'edit', initial: stored });
		await userEvent.click(screen.getByRole('checkbox', { name: /Include attendee names/ }));
		const accept = screen.getByRole('checkbox', {
			name: /accept the attendee name terms \(version v1\)/
		});
		await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
		expect(onSubmit).not.toHaveBeenCalled();

		await userEvent.click(accept);
		await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
		expect(onSubmit).toHaveBeenCalledTimes(1);
		expect(onSubmit.mock.calls[0][0]).toMatchObject({
			includeAttendeeNames: true,
			acceptTermsVersion: 'v1'
		});
		const link = screen.getByRole('link', { name: /Read the terms/ });
		expect(link.getAttribute('rel')).toContain('noopener');
		expect(link.getAttribute('target')).toBe('_blank');
	});

	it('hides attendee names when the terms are not available', () => {
		setup({ terms: { version: 'v1', available: false } });
		expect(screen.queryByRole('checkbox', { name: /Include attendee names/ })).toBeNull();
	});
});
