/**
 * Extended ticket tier schemas with fixes for backend issues
 */

import type { CheckboxSchema, TicketTierSchema } from '$lib/api/generated/types.gen';

/**
 * TicketTierSchema with id field
 *
 * BACKEND NOTE: TicketTierSchema now properly includes all fields including:
 * - 'id' (required for checkout endpoint)
 * - 'manual_payment_instructions' (for offline/at-the-door payments)
 *
 * This type says that we use tiers with IDs, plus the buyer's checkboxes.
 */
export type TierSchemaWithId = TicketTierSchema & {
	/** Only the tier list of an event sends these (`EventTicketTierSchema`). */
	checkboxes?: CheckboxSchema[];
};

/**
 * Type guard to check if a TicketTierSchema has an id
 */
export function hasTierId(tier: TicketTierSchema): tier is TierSchemaWithId {
	return 'id' in tier && typeof (tier as { id?: unknown }).id === 'string';
}
