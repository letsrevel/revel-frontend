import { describe, it, expect } from 'vitest';
import type { DestinationSchema } from '$lib/api/generated/types.gen';
import {
	DISABLED_BY_ADMIN_REASON,
	DISABLED_BY_ORG_REASON,
	PROVIDERS,
	WebhookApiError,
	buildCreatePayload,
	buildUpdatePayload,
	destinationHealth,
	emptyFormValues,
	formValuesFromDestination,
	groupEventTypes,
	isAwaitingOwnerReview,
	isBlockedForStaff,
	isLockedByRevel,
	isSupportedProvider,
	mapWebhookError,
	testResultKind,
	type DestinationFormValues
} from './webhooks';

const NOW = new Date('2026-12-05T12:00:00Z');

function dest(over: Partial<DestinationSchema> = {}): DestinationSchema {
	return {
		id: 'd1',
		name: 'Ops',
		provider: 'discord',
		enabled: true,
		include_attendee_names: false,
		attendee_names_terms_current: true,
		created_at: '2026-01-01T00:00:00Z',
		updated_at: '2026-01-01T00:00:00Z',
		...over
	};
}

function values(over: Partial<DestinationFormValues> = {}): DestinationFormValues {
	return { ...emptyFormValues('discord'), name: ' Ops ', ...over };
}

describe('providers', () => {
	it('never offers generic', () => {
		expect([...PROVIDERS]).toEqual(['discord', 'slack', 'pushover']);
		expect(isSupportedProvider('generic')).toBe(false);
		expect(isSupportedProvider('slack')).toBe(true);
	});
});

describe('buildCreatePayload', () => {
	it('builds discord and omits an empty thread id', () => {
		const p = buildCreatePayload(values({ discordUrl: ' https://d/x ' }));
		expect(p.credentials).toEqual({ provider: 'discord', url: 'https://d/x' });
		expect(p.name).toBe('Ops');
	});

	it('includes the discord thread id when set', () => {
		const p = buildCreatePayload(values({ discordUrl: 'https://d/x', discordThreadId: '123' }));
		expect(p.credentials).toEqual({ provider: 'discord', url: 'https://d/x', thread_id: '123' });
	});

	it('builds slack', () => {
		const p = buildCreatePayload(values({ provider: 'slack', slackUrl: 'https://s/x' }));
		expect(p.credentials).toEqual({ provider: 'slack', url: 'https://s/x' });
	});

	it('builds pushover with priority', () => {
		const p = buildCreatePayload(
			values({
				provider: 'pushover',
				pushoverAppToken: 'tok',
				pushoverUserKey: 'key',
				pushoverPriority: -1
			})
		);
		expect(p.credentials).toEqual({
			provider: 'pushover',
			app_token: 'tok',
			user_key: 'key',
			priority: -1
		});
	});

	it('omits timezone when it is the organization default', () => {
		expect('timezone' in buildCreatePayload(values({ timezone: null }))).toBe(false);
		expect(buildCreatePayload(values({ timezone: 'Europe/Rome' })).timezone).toBe('Europe/Rome');
	});

	it('echoes the terms version only when names are on', () => {
		const on = buildCreatePayload(values({ includeAttendeeNames: true, acceptTermsVersion: 'v2' }));
		expect(on.accept_attendee_names_terms_version).toBe('v2');
		const off = buildCreatePayload(
			values({ includeAttendeeNames: false, acceptTermsVersion: 'v2' })
		);
		expect('accept_attendee_names_terms_version' in off).toBe(false);
	});
});

describe('buildUpdatePayload keep-on-empty', () => {
	const original = dest();

	it('sends no credentials key when every credential input is empty', () => {
		const p = buildUpdatePayload(
			values({ discordUrl: '  ', discordThreadId: '', pushoverPriority: null }),
			original
		);
		expect('credentials' in p).toBe(false);
	});

	it('sends only the non-empty keys, with the provider', () => {
		const p = buildUpdatePayload(
			values({ provider: 'pushover', pushoverUserKey: 'newkey', pushoverPriority: null }),
			original
		);
		expect(p.credentials).toEqual({ provider: 'pushover', user_key: 'newkey' });
		expect(JSON.stringify(p.credentials)).not.toContain('app_token');
	});

	it('sends a new discord url without the empty thread id', () => {
		const p = buildUpdatePayload(values({ discordUrl: 'https://d/new' }), original);
		expect(p.credentials).toEqual({ provider: 'discord', url: 'https://d/new' });
	});

	it('sends the slack url only when set', () => {
		expect('credentials' in buildUpdatePayload(values({ provider: 'slack' }), original)).toBe(
			false
		);
		const p = buildUpdatePayload(values({ provider: 'slack', slackUrl: 'https://s/n' }), original);
		expect(p.credentials).toEqual({ provider: 'slack', url: 'https://s/n' });
	});

	it('a chosen pushover priority alone is a credentials change', () => {
		const p = buildUpdatePayload(values({ provider: 'pushover', pushoverPriority: 1 }), original);
		expect(p.credentials).toEqual({ provider: 'pushover', priority: 1 });
	});

	it('sends the other fields as set', () => {
		const p = buildUpdatePayload(
			values({ eventTypes: ['ticket.sold'], summaryCadence: 'daily', summaryHour: 9 }),
			original
		);
		expect(p).toMatchObject({
			name: 'Ops',
			event_types: ['ticket.sold'],
			summary_cadence: 'daily',
			summary_hour: 9,
			include_attendee_names: false
		});
	});

	it('echoes the terms only when names are turned on or re-accepted', () => {
		const turnOn = buildUpdatePayload(
			values({ includeAttendeeNames: true, acceptTermsVersion: 'v2' }),
			original
		);
		expect(turnOn.accept_attendee_names_terms_version).toBe('v2');

		const alreadyCurrent = buildUpdatePayload(
			values({ includeAttendeeNames: true, acceptTermsVersion: 'v2' }),
			dest({ include_attendee_names: true, attendee_names_terms_current: true })
		);
		expect('accept_attendee_names_terms_version' in alreadyCurrent).toBe(false);

		const reaccept = buildUpdatePayload(
			values({ includeAttendeeNames: true, acceptTermsVersion: 'v3' }),
			dest({ include_attendee_names: true, attendee_names_terms_current: false })
		);
		expect(reaccept.accept_attendee_names_terms_version).toBe('v3');
	});
});

describe('formValuesFromDestination', () => {
	it('starts with empty credential inputs and keeps the stored settings', () => {
		const v = formValuesFromDestination(
			dest({
				provider: 'pushover',
				event_types: ['ticket.sold'],
				summary_cadence: 'weekly',
				summary_hour: 7,
				timezone: 'Europe/Rome',
				include_attendee_names: true
			})
		);
		expect(v).toMatchObject({
			provider: 'pushover',
			discordUrl: '',
			slackUrl: '',
			pushoverAppToken: '',
			pushoverUserKey: '',
			pushoverPriority: null,
			eventTypes: ['ticket.sold'],
			summaryCadence: 'weekly',
			summaryHour: 7,
			timezone: 'Europe/Rome',
			includeAttendeeNames: true,
			acceptTermsVersion: null
		});
	});
});

describe('groupEventTypes', () => {
	it('orders groups and drops empty ones', () => {
		const groups = groupEventTypes(['rsvp.updated', 'ticket.sold', 'payment.disputed']);
		expect(groups).toEqual([
			{ id: 'sales', types: ['ticket.sold', 'payment.disputed'] },
			{ id: 'attendance', types: ['rsvp.updated'] }
		]);
	});

	it('puts unknown types in other', () => {
		const groups = groupEventTypes(['contact_message.received', 'brand.new']);
		expect(groups).toEqual([
			{ id: 'community', types: ['contact_message.received'] },
			{ id: 'other', types: ['brand.new'] }
		]);
		expect(groupEventTypes([])).toEqual([]);
	});
});

describe('destinationHealth', () => {
	it('active', () => expect(destinationHealth(dest(), NOW)).toBe('active'));
	it('failing', () =>
		expect(destinationHealth(dest({ consecutive_failures: 2 }), NOW)).toBe('failing'));
	it('paused wins over failing', () =>
		expect(
			destinationHealth(
				dest({ consecutive_failures: 2, paused_until: '2026-12-05T13:00:00Z' }),
				NOW
			)
		).toBe('paused'));
	it('a past pause is ignored', () =>
		expect(destinationHealth(dest({ paused_until: '2026-12-05T11:00:00Z' }), NOW)).toBe('active'));
	it('disabled by you', () =>
		expect(
			destinationHealth(dest({ enabled: false, disabled_reason: DISABLED_BY_ORG_REASON }), NOW)
		).toBe('disabled_by_you'));
	it('disabled by Revel', () => {
		const d = dest({ enabled: false, disabled_reason: DISABLED_BY_ADMIN_REASON });
		expect(destinationHealth(d, NOW)).toBe('disabled_by_revel');
		expect(isLockedByRevel(d)).toBe(true);
		expect(isLockedByRevel(dest({ enabled: false, disabled_reason: 'gone' }))).toBe(false);
	});
	it('auto-disabled for any other reason', () => {
		expect(
			destinationHealth(
				dest({ enabled: false, disabled_reason: 'failing: 15 consecutive failures over 24 h' }),
				NOW
			)
		).toBe('auto_disabled');
		expect(destinationHealth(dest({ enabled: false, disabled_reason: null }), NOW)).toBe(
			'auto_disabled'
		);
	});
});

describe('mapWebhookError', () => {
	const err = (status: number, body: unknown) => new WebhookApiError(status, body);

	it('maps 422 loc paths to form fields', () => {
		const m = mapWebhookError(
			err(422, {
				detail: [
					{ type: 'x', loc: ['body', 'payload', 'name'], msg: 'Field required' },
					{ type: 'x', loc: ['body', 'payload', 'summary_hour'], msg: 'Must be <= 23' }
				]
			})
		);
		expect(m.fieldErrors.name).toEqual([{ key: 'validation' }]);
		expect(m.fieldErrors.summary_hour).toEqual([{ key: 'validation' }]);
		// The server's English text is never copied.
		expect(JSON.stringify(m)).not.toContain('Field required');
		expect(m.formError).toBeNull();
	});

	it('maps credential 422 paths (with the provider tag) and never copies the text', () => {
		const m = mapWebhookError(
			err(422, {
				detail: [
					{
						type: 'x',
						loc: ['body', 'payload', 'credentials', 'discord', 'url'],
						msg: 'bad https://secret.example/token'
					}
				]
			})
		);
		expect(m.fieldErrors.discord_url).toEqual([{ key: 'validation' }]);
		expect(JSON.stringify(m)).not.toContain('secret');
	});

	it('puts a Slack URL 422 on the Slack field, from the tag or from the form provider', () => {
		const tagged = mapWebhookError(
			err(422, {
				detail: [{ type: 'x', loc: ['body', 'payload', 'credentials', 'slack', 'url'], msg: 'm' }]
			})
		);
		expect(Object.keys(tagged.fieldErrors)).toEqual(['slack_url']);
		const untagged = mapWebhookError(
			err(422, {
				detail: [{ type: 'x', loc: ['body', 'payload', 'credentials', 'url'], msg: 'm' }]
			}),
			{ provider: 'slack' }
		);
		expect(Object.keys(untagged.fieldErrors)).toEqual(['slack_url']);
	});

	it('falls back to a generic credentials field for unknown credential paths', () => {
		const m = mapWebhookError(
			err(422, { detail: [{ type: 'x', loc: ['body', 'credentials'], msg: 'm' }] })
		);
		expect(m.fieldErrors.credentials).toHaveLength(1);
	});

	it('an unmappable 422 becomes an unknown form error', () => {
		const m = mapWebhookError(
			err(422, { detail: [{ type: 'x', loc: ['query', 'zzz'], msg: 'm' }] })
		);
		expect(m.formError).toEqual({ kind: 'unknown' });
	});

	it('invalid_credentials marks the provider credential fields', () => {
		const body = { code: 'invalid_credentials', detail: 'Rejected' };
		expect(
			Object.keys(mapWebhookError(err(400, body), { provider: 'pushover' }).fieldErrors)
		).toEqual(['pushover_app_token', 'pushover_user_key']);
		expect(Object.keys(mapWebhookError(err(400, body), { provider: 'slack' }).fieldErrors)).toEqual(
			['slack_url']
		);
		expect(
			Object.keys(mapWebhookError(err(400, body), { provider: 'discord' }).fieldErrors)
		).toEqual(['discord_url', 'discord_thread_id']);
		expect(Object.keys(mapWebhookError(err(400, body)).fieldErrors)).toEqual(['credentials']);
	});

	it('invalid_event_types marks the checklist', () => {
		const m = mapWebhookError(err(400, { code: 'invalid_event_types', detail: 'x' }));
		expect(m.fieldErrors.event_types).toEqual([{ key: 'invalid_event_types' }]);
	});

	it.each(['attendee_names_terms_required', 'attendee_names_unavailable'] as const)(
		'%s marks the names field',
		(code) => {
			const m = mapWebhookError(err(400, { code, detail: 'x' }));
			expect(m.fieldErrors.include_attendee_names).toEqual([{ key: code }]);
		}
	);

	it.each([
		['destination_limit_reached', 'limit', 400],
		['provider_mismatch', 'mismatch', 400],
		['disabled_by_operator', 'operator', 400]
	] as const)('%s is a form error without the raw backend text', (code, kind, status) => {
		const m = mapWebhookError(err(status, { code, detail: 'API text' }));
		expect(m.formError).toEqual({ kind });
	});

	it('maps changed, unavailable, forbidden, disabled feature, not found', () => {
		expect(
			mapWebhookError(err(409, { code: 'destination_changed', detail: 'x' })).formError
		).toEqual({ kind: 'changed' });
		expect(
			mapWebhookError(err(503, { code: 'credentials_check_unavailable', detail: 'x' })).formError
		).toEqual({ kind: 'unavailable' });
		expect(mapWebhookError(err(503, { detail: 'x' })).formError).toEqual({ kind: 'unavailable' });
		expect(mapWebhookError(err(403, { detail: 'no' })).formError).toEqual({ kind: 'forbidden' });
		expect(mapWebhookError(err(429, { detail: 'Too many requests' })).formError).toEqual({
			kind: 'throttled'
		});
		expect(
			mapWebhookError(err(403, { code: 'impersonated_session', detail: 'no' })).formError
		).toEqual({ kind: 'forbidden' });
		expect(
			mapWebhookError(err(404, { code: 'org_webhooks_disabled', detail: 'x' })).formError
		).toEqual({ kind: 'disabled_feature' });
		expect(mapWebhookError(err(404, { detail: 'Not found' })).formError).toEqual({
			kind: 'not_found'
		});
	});

	it('anything else is unknown, including non-objects', () => {
		expect(mapWebhookError(err(500, {})).formError).toEqual({ kind: 'unknown' });
		expect(mapWebhookError(new Error('boom')).formError).toEqual({ kind: 'unknown' });
		expect(mapWebhookError(null).formError).toEqual({ kind: 'unknown' });
	});
});

describe('testResultKind', () => {
	it.each([
		[{ ok: true, error_class: '' }, 'ok'],
		[{ ok: false, error_class: 'http_401', status: 401 }, 'gone'],
		[{ ok: false, error_class: 'http_403' }, 'gone'],
		[{ ok: false, error_class: 'http_404' }, 'gone'],
		[{ ok: false, error_class: 'http_410' }, 'gone'],
		[{ ok: false, error_class: 'http_429' }, 'rate_limited'],
		[{ ok: false, error_class: 'ReadTimeout' }, 'unreachable'],
		[{ ok: false, error_class: 'ConnectError' }, 'unreachable'],
		[{ ok: false, error_class: 'BlockedAddress' }, 'unreachable'],
		[{ ok: false, error_class: 'http_500' }, 'other']
	] as const)('%j -> %s', (r, kind) => {
		expect(testResultKind(r)).toBe(kind);
	});
});

describe('owner review state', () => {
	const marked = dest({ enabled: false, owner_review_required: true });

	it('flags a marked destination, never a plain disabled one', () => {
		expect(isAwaitingOwnerReview(marked)).toBe(true);
		expect(isAwaitingOwnerReview(dest({ enabled: false, disabled_reason: 'x' }))).toBe(false);
		expect(isAwaitingOwnerReview(dest({ owner_review_required: false }))).toBe(false);
	});

	it('lets the Revel lock win over the review state', () => {
		const locked = dest({
			enabled: false,
			owner_review_required: true,
			disabled_reason: DISABLED_BY_ADMIN_REASON
		});
		expect(isAwaitingOwnerReview(locked)).toBe(false);
		expect(isBlockedForStaff(locked, false)).toBe(false);
	});

	it('blocks staff but not the owner', () => {
		expect(isBlockedForStaff(marked, false)).toBe(true);
		expect(isBlockedForStaff(marked, true)).toBe(false);
		expect(isBlockedForStaff(dest({ enabled: false }), false)).toBe(false);
	});

	it('maps the 403 owner_review_required code, and keeps the operator code distinct', () => {
		expect(
			mapWebhookError(new WebhookApiError(403, { code: 'owner_review_required' })).formError
		).toEqual({ kind: 'owner_review' });
		expect(
			mapWebhookError(new WebhookApiError(400, { code: 'disabled_by_operator' })).formError
		).toEqual({ kind: 'operator' });
	});
});
