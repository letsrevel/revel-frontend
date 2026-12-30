import type {
	PurchasableBy,
	RefundPolicy,
	SeatAssignmentMode,
	TicketTierCreateSchema,
	TicketTierDetailSchema
} from '$lib/api/generated/types.gen';
import { toMinutesPolicy } from '$lib/utils/refund-minutes';
import { checkboxesChanged, checkboxesPayload, type CheckboxRow } from './checkbox-draft';
import { checkInOffsetsPayload } from './check-in-offset';
import { grantsPayload } from './tier-grants';
import { membershipLinksPayload } from './tier-membership-links';
import { buildTierSeatingFields } from './tier-seating-payload';
import {
	normalizeDecimalInput,
	tierMaxTicketsPayload,
	toTimezoneAwareISO
} from './tier-form-helpers';
import { omitUnchangedZeroRuleFields, payloadPrice } from './tier-vat';

type ZeroRuleInputs = Parameters<typeof omitUnchangedZeroRuleFields>[2];

/** Everything the tier form hands to the payload builder (raw form state). */
export interface TierPayloadInput {
	tier: TicketTierDetailSchema | null;
	name: string;
	description: string;
	paymentMethod: NonNullable<TicketTierCreateSchema['payment_method']>;
	priceType: NonNullable<TicketTierCreateSchema['price_type']>;
	price: string;
	pwycMin: string;
	pwycMax: string;
	currency: string;
	manualPaymentInstructions: string;
	totalQuantity: string;
	salesStartAt: string;
	salesEndAt: string;
	salesPaused: boolean;
	eventStart: string;
	checkInPicks: { opensAt: string; closesAt: string };
	visibility: TicketTierCreateSchema['visibility'];
	purchasableBy: PurchasableBy;
	restrictedToMembershipTiersIds: string[];
	excludedMembershipTiersIds: string[];
	restrictVisibilityToLinkedInvitations: boolean;
	restrictPurchaseToLinkedInvitations: boolean;
	vatRateOverride: string;
	zeroRuleInputs: ZeroRuleInputs & { vatExemptionReason: string | null };
	seatAssignmentMode: SeatAssignmentMode;
	maxTicketsPerUser: string | number | null | undefined;
	grantsMembershipTierId: string;
	/** The notice version the organizer ticked, when this save needs one (#1611). */
	dayMemberNoticeVersion?: string;
	venueId: string | null;
	sectorId: string | null;
	allowUserCancellation: boolean;
	cancellationDeadlineMinutes: number | null;
	refundPolicy: RefundPolicy | null;
	/** Category prices payload; undefined = not dirty, omit the key. */
	categoryPricesPayload: Record<string, string> | undefined;
	peoplePerTicket: number;
	requireGuestNames: boolean;
	/** Checkbox rows; sent only when they differ from the stored list. */
	checkboxes?: CheckboxRow[];
}

/** Build the create/update body from the form state (pure; no side effects). */
export function buildTierPayload(i: TierPayloadInput): TicketTierCreateSchema {
	const finalPrice = payloadPrice(i.paymentMethod, i.priceType, i.price, i.pwycMin);

	const baseData: TicketTierCreateSchema = {
		name: i.name.trim(),
		description: i.description.trim() || null,
		payment_method: i.paymentMethod,
		price_type: i.priceType,
		price: finalPrice,
		currency: i.currency as TicketTierCreateSchema['currency'],
		manual_payment_instructions: i.manualPaymentInstructions.trim() || null,
		total_quantity: i.totalQuantity ? parseInt(i.totalQuantity) : null,
		sales_start_at: i.salesStartAt ? toTimezoneAwareISO(i.salesStartAt) : null,
		sales_end_at: i.salesEndAt ? toTimezoneAwareISO(i.salesEndAt) : null,
		sales_paused: i.salesPaused,
		...checkInOffsetsPayload(i.eventStart, i.checkInPicks, i.tier),
		visibility: i.visibility,
		purchasable_by: i.purchasableBy,
		...membershipLinksPayload(
			i.purchasableBy,
			i.restrictedToMembershipTiersIds,
			!!i.tier,
			i.excludedMembershipTiersIds
		),
		restrict_visibility_to_linked_invitations:
			i.visibility === 'private' ? i.restrictVisibilityToLinkedInvitations : false,
		restrict_purchase_to_linked_invitations:
			i.purchasableBy === 'invited' || i.purchasableBy === 'invited_and_members'
				? i.restrictPurchaseToLinkedInvitations
				: false,
		// VAT rate override (optional, cleared for free tiers)
		vat_rate:
			i.paymentMethod === 'free'
				? null
				: i.vatRateOverride !== ''
					? parseFloat(normalizeDecimalInput(i.vatRateOverride))
					: null,
		vat_exemption_reason: i.zeroRuleInputs.vatExemptionReason,
		// Venue and seating configuration
		seat_assignment_mode: i.seatAssignmentMode,
		max_tickets_per_user: tierMaxTicketsPayload(i.maxTicketsPerUser),
		...grantsPayload(i.grantsMembershipTierId, !!i.tier),
		// Per-mode venue/sector nulling mirrors server validation
		// (see tier-seating-payload.ts).
		...buildTierSeatingFields(i.seatAssignmentMode, i.venueId, i.sectorId),
		// Cancellation applies to every payment method; the refund policy is
		// meaningless for free tiers, so it is only sent for paid ones.
		allow_user_cancellation: i.allowUserCancellation,
		cancellation_deadline_minutes:
			i.allowUserCancellation && i.cancellationDeadlineMinutes !== null
				? i.cancellationDeadlineMinutes
				: null,
		refund_policy:
			i.paymentMethod !== 'free' && i.allowUserCancellation && i.refundPolicy
				? toMinutesPolicy(i.refundPolicy)
				: null,
		// Group tickets: names are only ever asked for groups of 2 or more.
		people_per_ticket: i.peoplePerTicket,
		require_guest_names: i.peoplePerTicket > 1 ? i.requireGuestNames : false
	};

	// Sent ONLY when dirty (omit = leave the stored map untouched, {} =
	// clear, non-empty = replace) — see buildCategoryPricesPayload.
	if (i.categoryPricesPayload !== undefined) {
		baseData.category_prices = i.categoryPricesPayload;
	}

	if (i.dayMemberNoticeVersion) baseData.day_member_notice_version = i.dayMemberNoticeVersion;

	// Omit = keep the stored list, [] = clear.
	if (i.checkboxes && checkboxesChanged(i.checkboxes, i.tier?.checkboxes)) {
		baseData.checkboxes = checkboxesPayload(i.checkboxes);
	}

	// Only include pwyc fields if price_type is 'pwyc' and they have values
	if (i.priceType === 'pwyc') {
		if (i.pwycMin) baseData.pwyc_min = normalizeDecimalInput(i.pwycMin);
		if (i.pwycMax) baseData.pwyc_max = normalizeDecimalInput(i.pwycMax);
	}

	if (i.tier) {
		// The backend enforces the zero-rate rule whenever any rule key is PRESENT, so
		// send only the ones that changed: renaming a legacy 0% tier must still save.
		omitUnchangedZeroRuleFields(i.tier, baseData, i.zeroRuleInputs);
	}
	return baseData;
}
