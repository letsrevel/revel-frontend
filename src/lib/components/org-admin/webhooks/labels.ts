import * as m from '$lib/paraglide/messages.js';
import type { TestSendResultSchema } from '$lib/api/generated/types.gen';
import type { Tone } from '$lib/components/common/tones';
import {
	testResultKind,
	type DestinationHealth,
	type EventTypeGroupId,
	type FieldIssue,
	type FormErrorKind,
	type WebhookProvider
} from '$lib/utils/webhooks';

/** Translated labels for the webhook UI. Unknown values fall back to the raw string. */

const EVENT_TYPE_LABELS: Record<string, () => string> = {
	'ticket.sold': () => m['orgAdminWebhooks.eventType_ticket_sold'](),
	'ticket.cancelled': () => m['orgAdminWebhooks.eventType_ticket_cancelled'](),
	'ticket.refunded': () => m['orgAdminWebhooks.eventType_ticket_refunded'](),
	'payment.disputed': () => m['orgAdminWebhooks.eventType_payment_disputed'](),
	'series_pass.sold': () => m['orgAdminWebhooks.eventType_series_pass_sold'](),
	'rsvp.updated': () => m['orgAdminWebhooks.eventType_rsvp_updated'](),
	'membership.request_created': () => m['orgAdminWebhooks.eventType_membership_request_created'](),
	'contact_message.received': () => m['orgAdminWebhooks.eventType_contact_message_received']()
};

export function eventTypeLabel(type: string): string {
	return EVENT_TYPE_LABELS[type]?.() ?? type;
}

export function groupLabel(id: EventTypeGroupId): string {
	switch (id) {
		case 'sales':
			return m['orgAdminWebhooks.group_sales']();
		case 'attendance':
			return m['orgAdminWebhooks.group_attendance']();
		case 'community':
			return m['orgAdminWebhooks.group_community']();
		default:
			return m['orgAdminWebhooks.group_other']();
	}
}

export function providerLabel(provider: string): string {
	switch (provider) {
		case 'discord':
			return m['orgAdminWebhooks.provider_discord']();
		case 'slack':
			return m['orgAdminWebhooks.provider_slack']();
		case 'pushover':
			return m['orgAdminWebhooks.provider_pushover']();
		default:
			return provider;
	}
}

export function providerHelp(provider: WebhookProvider): string {
	switch (provider) {
		case 'discord':
			return m['orgAdminWebhooks.provider_discord_help']();
		case 'slack':
			return m['orgAdminWebhooks.provider_slack_help']();
		default:
			return m['orgAdminWebhooks.provider_pushover_help']();
	}
}

export function healthLabel(health: DestinationHealth): string {
	switch (health) {
		case 'active':
			return m['orgAdminWebhooks.health_active']();
		case 'failing':
			return m['orgAdminWebhooks.health_failing']();
		case 'paused':
			return m['orgAdminWebhooks.health_paused']();
		case 'disabled_by_you':
			return m['orgAdminWebhooks.health_disabled_by_you']();
		case 'disabled_by_revel':
			return m['orgAdminWebhooks.health_disabled_by_revel']();
		default:
			return m['orgAdminWebhooks.health_auto_disabled']();
	}
}

export function healthTone(health: DestinationHealth): Tone {
	switch (health) {
		case 'active':
			return 'success';
		case 'failing':
			return 'warning';
		case 'paused':
			return 'info';
		case 'disabled_by_you':
			return 'neutral';
		default:
			return 'danger';
	}
}

export function pushoverPriorityLabel(priority: number): string {
	switch (priority) {
		case -2:
			return m['orgAdminWebhooks.priority_lowest']();
		case -1:
			return m['orgAdminWebhooks.priority_low']();
		case 1:
			return m['orgAdminWebhooks.priority_high']();
		default:
			return m['orgAdminWebhooks.priority_normal']();
	}
}

/** Per-field issue text. Never uses server text for credential fields (see mapWebhookError). */
export function issueMessage(issue: FieldIssue): string {
	switch (issue.key) {
		case 'invalid_credentials':
			return m['orgAdminWebhooks.error_invalid_credentials']();
		case 'invalid_event_types':
			return m['orgAdminWebhooks.error_invalid_event_types']();
		case 'attendee_names_terms_required':
			return m['orgAdminWebhooks.error_names_terms_required']();
		case 'attendee_names_unavailable':
			return m['orgAdminWebhooks.error_names_unavailable']();
		default:
			return m['orgAdminWebhooks.error_field_invalid']();
	}
}

export function formErrorMessage(kind: FormErrorKind): string {
	switch (kind) {
		case 'limit':
			return m['orgAdminWebhooks.error_limit']();
		case 'mismatch':
			return m['orgAdminWebhooks.error_mismatch']();
		case 'operator':
			return m['orgAdminWebhooks.error_operator']();
		case 'owner_review':
			return m['orgAdminWebhooks.error_owner_review']();
		case 'changed':
			return m['orgAdminWebhooks.error_changed']();
		case 'unavailable':
			return m['orgAdminWebhooks.error_unavailable']();
		case 'forbidden':
			return m['orgAdminWebhooks.error_forbidden']();
		case 'disabled_feature':
			return m['orgAdminWebhooks.error_disabled_feature']();
		case 'not_found':
			return m['orgAdminWebhooks.error_not_found']();
		case 'throttled':
			return m['orgAdminWebhooks.error_throttled']();
		default:
			return m['orgAdminWebhooks.error_unknown']();
	}
}

export function testResultMessage(result: TestSendResultSchema): string {
	switch (testResultKind(result)) {
		case 'ok':
			return m['orgAdminWebhooks.test_ok']();
		case 'gone':
			return m['orgAdminWebhooks.test_gone']({ code: result.error_class });
		case 'rate_limited':
			return m['orgAdminWebhooks.test_rate_limited']({ code: result.error_class });
		case 'unreachable':
			return m['orgAdminWebhooks.test_unreachable']({ code: result.error_class });
		default:
			return m['orgAdminWebhooks.test_other']({ code: result.error_class });
	}
}
