/**
 * When Revel stops the sale of a live listing on an outside platform (#1597).
 * Mirrors the backend: `_access_block` and `sale_block` in integrations `mapper.py`.
 */

export interface QuestionnaireLink {
	questionnaire_type?: string | null;
	questionnaire?: { status?: string | null } | null;
}

/** Only a published admission questionnaire screens an event (`screening()` in the backend). */
export function isAdmissionQuestionnaire(q: QuestionnaireLink): boolean {
	return q.questionnaire_type === 'admission' && q.questionnaire?.status === 'published';
}

/** Pass the event's own questionnaires and those of its series. */
export function hasAdmissionQuestionnaire(list: readonly QuestionnaireLink[]): boolean {
	return list.some(isAdmissionQuestionnaire);
}

/** A required box of the event can be answered only on Revel (#1610). */
export function hasRequiredCheckbox(
	boxes: readonly { required?: boolean }[] | null | undefined
): boolean {
	return (boxes ?? []).some((box) => box.required ?? true);
}

export interface AccessState {
	status?: string | null;
	event_type?: string | null;
	visibility?: string | null;
	hasAdmissionQuestionnaire?: boolean;
	/** A required checkbox of the event itself, not of a ticket type. */
	hasRequiredCheckbox?: boolean;
}

export type SaleBlock =
	| 'event_cancelled'
	| 'event_private'
	| 'event_closed'
	| 'event_hidden'
	| 'event_questionnaire'
	| 'event_required_checkbox';

/** Every rule that says "not open to everybody" (`_access_block`), in the backend's order. */
export function accessBlocks(state: AccessState): Exclude<SaleBlock, 'event_cancelled'>[] {
	const blocks: Exclude<SaleBlock, 'event_cancelled'>[] = [];
	if (state.event_type !== 'public') blocks.push('event_private');
	if (state.status === 'closed') blocks.push('event_closed');
	if (state.visibility !== 'public' && state.visibility !== 'unlisted') blocks.push('event_hidden');
	if (state.hasAdmissionQuestionnaire) blocks.push('event_questionnaire');
	if (state.hasRequiredCheckbox) blocks.push('event_required_checkbox');
	return blocks;
}

/** Why this event must not be on sale outside, or `null`. A draft never stops a sale. */
export function saleBlock(state: AccessState): SaleBlock | null {
	if (state.status === 'draft') return null;
	if (state.status === 'cancelled') return 'event_cancelled';
	return accessBlocks(state)[0] ?? null;
}

/** True only when the saved event does not block yet and the changed one does. */
export function stopsSale(saved: AccessState, next: AccessState): boolean {
	return saleBlock(saved) === null && saleBlock(next) !== null;
}
