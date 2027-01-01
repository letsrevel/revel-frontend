import { describe, it, expect } from 'vitest';
import type { TierRemainingTicketsSchema, VenueChartSchema } from '$lib/api/generated/types.gen';
import type { TierSchemaWithId } from '$lib/types/tickets';
import {
	buildSectorOverview,
	eventHasSeatingMap,
	isTierPurchasable,
	parseStageMetadata,
	seatSellingTier,
	sectorTargetFrom,
	switchTargetsFor,
	tierMaxSelectable,
	tierPriceLabel
} from './venue-overview';
import { formatMoney, formatMoneyRange } from '$lib/utils/format';

import { viewerTiers } from '$lib/components/tickets/viewer-tiers';

const eur = (amount: number): string => formatMoney(amount, 'EUR');
const eurRange = (min: number, max: number): string => formatMoneyRange(min, max, 'EUR');

// Pure logic behind the map-first overview (#679): sector→tier mapping (1:N
// and no-tier cases), purchasability gates and defensive stage parsing.

const NOW = new Date('2026-07-21T12:00:00Z');

function tier(overrides: Partial<TierSchemaWithId> = {}): TierSchemaWithId {
	return {
		id: 'tier-1',
		event_id: 'event-1',
		name: 'Tier',
		price: '20.00',
		currency: 'EUR',
		total_available: null,
		seat_assignment_mode: 'user_choice',
		payment_method: 'offline',
		can_purchase: true,
		...overrides
	} as TierSchemaWithId;
}

function sectorTier(sectorId: string, overrides: Partial<TierSchemaWithId> = {}): TierSchemaWithId {
	return tier({
		sector: { id: sectorId, name: `Sector ${sectorId}` },
		...overrides
	});
}

function chart(overrides: Partial<VenueChartSchema> = {}): VenueChartSchema {
	return {
		venue_id: 'venue-1',
		venue_name: 'Teatro',
		updated_at: '2026-07-18T00:00:00Z',
		sectors: [
			{ id: 'platea', name: 'Platea', kind: 'seated' },
			{ id: 'galleria', name: 'Galleria', kind: 'seated' },
			{ id: 'palco-2', name: 'Palco 2', kind: 'seated' },
			{ id: 'pit', name: 'Pit', kind: 'standing', capacity: 100 }
		],
		...overrides
	};
}

describe('isTierPurchasable', () => {
	it('accepts a plain on-sale tier', () => {
		expect(isTierPurchasable(tier(), undefined, NOW)).toBe(true);
	});

	it.each([
		['hidden payment method', { payment_method: 'hidden' }],
		['backend can_purchase false', { can_purchase: false }],
		['sold out inventory', { total_available: 0 }],
		['sales not started', { sales_start_at: '2026-08-01T00:00:00Z' }],
		['sales ended', { sales_end_at: '2026-07-01T00:00:00Z' }]
	] as Array<[string, Partial<TierSchemaWithId>]>)('rejects %s', (_label, overrides) => {
		expect(isTierPurchasable(tier(overrides), undefined, NOW)).toBe(false);
	});

	it('respects the per-user remaining info when present', () => {
		const soldOut: TierRemainingTicketsSchema = {
			tier_id: 'tier-1',
			sold_out: true,
			remaining: 3
		};
		const quotaHit: TierRemainingTicketsSchema = {
			tier_id: 'tier-1',
			sold_out: false,
			remaining: 0
		};
		const fine: TierRemainingTicketsSchema = {
			tier_id: 'tier-1',
			sold_out: false,
			remaining: 2
		};
		expect(isTierPurchasable(tier(), soldOut, NOW)).toBe(false);
		expect(isTierPurchasable(tier(), quotaHit, NOW)).toBe(false);
		expect(isTierPurchasable(tier(), fine, NOW)).toBe(true);
	});

	it('accepts an open sales window that has started', () => {
		expect(
			isTierPurchasable(
				tier({ sales_start_at: '2026-07-01T00:00:00Z', sales_end_at: '2026-08-01T00:00:00Z' }),
				undefined,
				NOW
			)
		).toBe(true);
	});
});

describe('buildSectorOverview', () => {
	it('maps a 1:N sector, a 1:1 sector, and leaves unsold sectors empty', () => {
		// The seeded Traviata shape: Platea is sold by a flat user_choice tier
		// AND a category-priced best-available tier; Galleria by one tier;
		// Palco 2 by none.
		const plateaFlat = sectorTier('platea', { id: 't-platea', name: 'Platea', price: '45.00' });
		const plateaBest = sectorTier('platea', {
			id: 't-platea-ba',
			name: 'Platea — Best Available',
			seat_assignment_mode: 'best_available',
			price: '45.00',
			seat_pricing: {
				categories: [
					{ id: 'prem', name: 'Platea Premium', color: '#dc2626', price: '80', available: true },
					{ id: 'std', name: 'Platea', color: '#f59e0b', price: '45', available: true }
				],
				unpainted: null
			}
		});
		const galleria = sectorTier('galleria', {
			id: 't-galleria',
			name: 'Galleria',
			seat_assignment_mode: 'best_available',
			price: '25.00'
		});

		const entries = buildSectorOverview(chart(), [plateaFlat, plateaBest, galleria], { now: NOW });
		const byId = new Map(entries.map((entry) => [entry.sectorId, entry]));

		expect(entries).toHaveLength(4);
		const platea = byId.get('platea');
		expect(platea?.options.map((o) => o.tier.id)).toEqual(['t-platea', 't-platea-ba']);
		expect(platea?.options[0].priceDisplay).toBe(eur(45));
		expect(platea?.options[0].mode).toBe('user_choice');
		// Honest range for the category-priced tier, straight from seat_pricing.
		expect(platea?.options[1].priceDisplay).toBe(eurRange(45, 80));
		expect(platea?.options[1].mode).toBe('best_available');

		expect(byId.get('galleria')?.options.map((o) => o.tier.id)).toEqual(['t-galleria']);
		expect(byId.get('palco-2')?.options).toEqual([]);
	});

	it('excludes unpurchasable tiers so a fully unsold sector reads as not for sale', () => {
		const hidden = sectorTier('platea', { id: 't-hidden', payment_method: 'hidden' });
		const soldOut = sectorTier('platea', { id: 't-soldout', total_available: 0 });
		const notYet = sectorTier('platea', {
			id: 't-later',
			sales_start_at: '2026-08-01T00:00:00Z'
		});
		const entries = buildSectorOverview(chart(), [hidden, soldOut, notYet], { now: NOW });
		expect(entries.find((entry) => entry.sectorId === 'platea')?.options).toEqual([]);
	});

	it('applies per-user remaining info from opts.remaining', () => {
		const sold = sectorTier('galleria', { id: 't-galleria' });
		const remaining = [{ tier_id: 't-galleria', sold_out: true, remaining: 1 }];
		const entries = buildSectorOverview(chart(), [sold], { now: NOW, remaining });
		expect(entries.find((entry) => entry.sectorId === 'galleria')?.options).toEqual([]);
	});

	it('ignores tiers with no linked sector', () => {
		const unlinked = tier({ id: 't-none', sector: null });
		const entries = buildSectorOverview(chart(), [unlinked], { now: NOW });
		expect(entries.every((entry) => entry.options.length === 0)).toBe(true);
	});

	it('includes GA tiers linked to a standing sector, with the general mode hint', () => {
		const ga = sectorTier('pit', {
			id: 't-pit',
			name: 'Pit GA',
			seat_assignment_mode: 'none',
			price: '15.00'
		});
		const entries = buildSectorOverview(chart(), [ga], { now: NOW });
		const pit = entries.find((entry) => entry.sectorId === 'pit');
		expect(pit?.options.map((o) => o.tier.id)).toEqual(['t-pit']);
		expect(pit?.options[0].mode).toBe('general');
	});
});

describe('seatSellingTier', () => {
	function entryFor(tiers: TierSchemaWithId[], sectorId: string) {
		const entries = buildSectorOverview(chart(), tiers, { now: NOW });
		const entry = entries.find((candidate) => candidate.sectorId === sectorId);
		if (!entry) throw new Error(`missing sector ${sectorId}`);
		return entry;
	}

	it('returns the tier for a sector sold by exactly one purchasable user_choice tier', () => {
		const uc = sectorTier('galleria', { id: 't-uc' });
		expect(seatSellingTier(entryFor([uc], 'galleria'))?.id).toBe('t-uc');
	});

	it('returns null for a single best-available tier (server assigns blocks)', () => {
		const ba = sectorTier('galleria', { id: 't-ba', seat_assignment_mode: 'best_available' });
		expect(seatSellingTier(entryFor([ba], 'galleria'))).toBeNull();
	});

	it('returns null for a multi-tier sector, even when one tier is user_choice', () => {
		// The seeded Platea shape: user_choice + best_available → chooser flow.
		const uc = sectorTier('platea', { id: 't-uc' });
		const ba = sectorTier('platea', { id: 't-ba', seat_assignment_mode: 'best_available' });
		expect(seatSellingTier(entryFor([uc, ba], 'platea'))).toBeNull();
	});

	it('returns null for an unsold sector', () => {
		expect(seatSellingTier(entryFor([], 'palco-2'))).toBeNull();
	});

	it('ignores unpurchasable siblings: a sold-out second tier does not block seat selection', () => {
		const uc = sectorTier('galleria', { id: 't-uc' });
		const soldOut = sectorTier('galleria', { id: 't-out', total_available: 0 });
		expect(seatSellingTier(entryFor([uc, soldOut], 'galleria'))?.id).toBe('t-uc');
	});
});

describe('tierMaxSelectable', () => {
	it('caps at tier inventory', () => {
		expect(tierMaxSelectable(tier({ total_available: 5 }), undefined, null)).toBe(5);
	});

	it('uses the tier-level per-user max over the event-level one', () => {
		expect(tierMaxSelectable(tier({ max_tickets_per_user: 2 }), undefined, 6)).toBe(2);
	});

	it('uses the lower limit when the event limit is below the tier limit (#1413)', () => {
		expect(tierMaxSelectable(tier({ max_tickets_per_user: 5 }), undefined, 2)).toBe(2);
	});

	it('treats a 0 limit on either side as zero tickets, like the backend', () => {
		expect(tierMaxSelectable(tier({ max_tickets_per_user: 0 }), undefined, 4)).toBe(0);
		expect(tierMaxSelectable(tier({ max_tickets_per_user: 3 }), undefined, 0)).toBe(0);
	});

	it('treats null on one side as no limit from that side', () => {
		expect(tierMaxSelectable(tier({ max_tickets_per_user: null }), undefined, 4)).toBe(4);
		expect(tierMaxSelectable(tier({ max_tickets_per_user: 3 }), undefined, undefined)).toBe(3);
	});

	it('falls back to the event-level per-user max', () => {
		expect(tierMaxSelectable(tier(), undefined, 3)).toBe(3);
	});

	it('applies the personal remaining quota when supplied', () => {
		const remaining: TierRemainingTicketsSchema = {
			tier_id: 'tier-1',
			sold_out: false,
			remaining: 1
		};
		expect(tierMaxSelectable(tier({ max_tickets_per_user: 4 }), remaining, null)).toBe(1);
	});

	it('takes the tightest of all limits', () => {
		const remaining: TierRemainingTicketsSchema = {
			tier_id: 'tier-1',
			sold_out: false,
			remaining: 3
		};
		expect(
			tierMaxSelectable(tier({ total_available: 10, max_tickets_per_user: 2 }), remaining, 5)
		).toBe(2);
	});

	it('defaults to 100 without limits and never drops below 1', () => {
		expect(tierMaxSelectable(tier(), undefined, null)).toBe(100);
		// Zero inventory is not a ceiling here; the overview only offers purchasable tiers.
		expect(tierMaxSelectable(tier({ total_available: 0 }), undefined, null)).toBe(100);
		expect(tierMaxSelectable(tier(), { tier_id: 't', remaining: 0 } as never, null)).toBe(100);
	});
});

describe('tierPriceLabel', () => {
	it('renders free, PWYC bounds, and flat prices', () => {
		expect(tierPriceLabel(tier({ payment_method: 'free' }))).toBe('Free');
		expect(tierPriceLabel(tier({ price_type: 'pwyc', pwyc_min: '5.00', pwyc_max: '15.00' }))).toBe(
			eurRange(5, 15)
		);
		expect(tierPriceLabel(tier())).toBe(eur(20));
	});
});

describe('eventHasSeatingMap', () => {
	it('is false while the event refuses the viewer (#1574)', () => {
		const tiers = [sectorTier('platea')];
		const refused = { allowed: false, event_id: 'event-1' };
		expect(eventHasSeatingMap(tiers, undefined, refused, NOW)).toBe(false);
		expect(eventHasSeatingMap(tiers, undefined, { ...refused, allowed: true }, NOW)).toBe(true);
	});

	it('is true only when a purchasable tier sells a sector', () => {
		expect(eventHasSeatingMap([sectorTier('platea')], undefined, null, NOW)).toBe(true);
		expect(eventHasSeatingMap([tier({ sector: null })], undefined, null, NOW)).toBe(false);
		expect(
			eventHasSeatingMap([sectorTier('platea', { can_purchase: false })], undefined, null, NOW)
		).toBe(false);
		expect(
			eventHasSeatingMap(
				[sectorTier('platea', { id: 't-1' })],
				[{ tier_id: 't-1', sold_out: true, remaining: 1 }],
				null,
				NOW
			)
		).toBe(false);
	});
});

describe('parseStageMetadata', () => {
	it('parses a well-formed stage position', () => {
		expect(
			parseStageMetadata({ stage: { position: { x: 4.5, y: -2 }, shape: null, label: 'Main' } })
		).toEqual({ x: 4.5, y: -2 });
	});

	it.each([
		['missing metadata', null],
		['metadata without stage', {}],
		['stage not an object', { stage: 'front' }],
		['stage without position', { stage: { shape: null } }],
		['position not an object', { stage: { position: 'center' } }],
		['non-numeric x', { stage: { position: { x: '4', y: 2 } } }],
		['non-finite y', { stage: { position: { x: 4, y: Number.NaN } } }]
	] as Array<[string, { [key: string]: unknown } | null]>)(
		'returns null for %s',
		(_label, meta) => {
			expect(parseStageMetadata(meta)).toBeNull();
		}
	);
});

describe('switchTargetsFor', () => {
	it('turns every OTHER sold sector into a labelled target, skipping the active and unsold ones', () => {
		const entries = buildSectorOverview(
			chart(),
			[
				sectorTier('platea', { id: 't-platea', name: 'Platea' }),
				sectorTier('galleria', {
					id: 't-galleria',
					name: 'Galleria',
					seat_assignment_mode: 'best_available'
				})
				// palco-2 sold by nothing → never a target
			],
			{ now: NOW }
		);
		const targets = switchTargetsFor(entries, 'platea');
		expect(targets.map((t) => t.sectorId)).toEqual(['galleria']);
		expect(targets[0].label).toContain('Galleria');
		expect(targets[0].lines[0]).toContain(eur(20));
	});

	it('sectorTargetFrom carries tier names and prices in name AND overlay lines', () => {
		const entries = buildSectorOverview(
			chart(),
			[
				sectorTier('platea', { id: 't-a', name: 'Platea', price: '45.00' }),
				sectorTier('platea', {
					id: 't-b',
					name: 'Platea BA',
					price: '45.00',
					seat_assignment_mode: 'best_available'
				})
			],
			{ now: NOW }
		);
		const platea = entries.find((e) => e.sectorId === 'platea');
		if (!platea) throw new Error('platea entry missing');
		const target = sectorTargetFrom(platea);
		expect(target.label).toContain(`Platea, ${eur(45)}`);
		expect(target.label).toContain('Platea BA');
		expect(target.lines).toHaveLength(2);
	});
});

// #1597: the map caps a waived seated tier at one seat.
describe('a waived, sold-out seated tier on the map', () => {
	const [waived] = viewerTiers([sectorTier('s1', { total_available: 0, capacity_waived: true })]);

	it('is on offer and takes exactly one seat', () => {
		expect(eventHasSeatingMap([waived], undefined, null, NOW)).toBe(true);
		expect(tierMaxSelectable(waived, undefined, 10)).toBe(1);
	});
});
