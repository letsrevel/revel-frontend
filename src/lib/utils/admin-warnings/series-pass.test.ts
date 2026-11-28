import { describe, it, expect } from 'vitest';
import {
	passVisibleInRestrictedOrg,
	passSalesEndBeforeStart,
	passSalesStartTooLate,
	passFewUpcomingEvents,
	passOnlineWithoutStripe,
	passDiscountCoversPrice,
	passPriceAboveTiersSum,
	passCoveredEventNotOpen,
	passCoversHiddenEvent,
	passLinkSkipsAccessChecks
} from './series-pass';

const ev = (starts: Array<string | Date>) => starts.map((start) => ({ start }));
const NOW = new Date('2026-06-01T12:00:00Z');
const past = '2026-05-01T10:00:00Z';
const d1 = '2026-07-01T10:00:00Z';
const d2 = '2026-08-01T10:00:00Z';
const d3 = '2026-09-01T10:00:00Z';
const base = { now: NOW, coveredEvents: ev([d1, d2, d3]) };

describe('A3 passVisibleInRestrictedOrg', () => {
	const input = { ...base, organizationVisibility: 'members-only', visibility: 'public' };
	it('warns for a public pass in a restricted org', () => {
		const w = passVisibleInRestrictedOrg(input);
		expect(w?.id).toBe('A3');
		expect(w?.level).toBe('warn');
		expect(w?.title()).toBe('Pass that most people cannot see');
	});
	it('warns for unlisted and for private/staff-only orgs', () => {
		expect(passVisibleInRestrictedOrg({ ...input, visibility: 'unlisted' })).not.toBeNull();
		expect(
			passVisibleInRestrictedOrg({ ...input, organizationVisibility: 'staff-only' })
		).not.toBeNull();
		expect(
			passVisibleInRestrictedOrg({ ...input, organizationVisibility: 'private' })
		).not.toBeNull();
	});
	it('is silent for a public or unlisted org', () => {
		expect(passVisibleInRestrictedOrg({ ...input, organizationVisibility: 'public' })).toBeNull();
		expect(passVisibleInRestrictedOrg({ ...input, organizationVisibility: 'unlisted' })).toBeNull();
	});
	it('is silent for a restricted pass', () => {
		expect(passVisibleInRestrictedOrg({ ...input, visibility: 'members-only' })).toBeNull();
	});
	it('is silent for an inactive pass and when all events are past', () => {
		expect(passVisibleInRestrictedOrg({ ...input, is_active: false })).toBeNull();
		expect(passVisibleInRestrictedOrg({ ...input, coveredEvents: ev([past]) })).toBeNull();
	});
	it('treats a missing is_active as active', () => {
		expect(passVisibleInRestrictedOrg({ ...input, is_active: undefined })).not.toBeNull();
	});
});

describe('E1a passSalesEndBeforeStart', () => {
	it('warns when end is before or equal to start', () => {
		const w = passSalesEndBeforeStart({
			...base,
			sales_start_at: '2026-06-10T10:00:00Z',
			sales_end_at: '2026-06-09T10:00:00Z'
		});
		expect(w?.id).toBe('E1-order');
		expect(w?.level).toBe('warn');
		expect(
			passSalesEndBeforeStart({
				...base,
				sales_start_at: '2026-06-10T10:00:00Z',
				sales_end_at: '2026-06-10T10:00:00Z'
			})
		).not.toBeNull();
	});
	it('is silent when end is after start, or a date is unset or invalid', () => {
		expect(
			passSalesEndBeforeStart({
				...base,
				sales_start_at: '2026-06-10T10:00:00Z',
				sales_end_at: '2026-06-11T10:00:00Z'
			})
		).toBeNull();
		expect(passSalesEndBeforeStart({ ...base, sales_start_at: '', sales_end_at: d1 })).toBeNull();
		expect(passSalesEndBeforeStart({ ...base, sales_start_at: d1, sales_end_at: null })).toBeNull();
		expect(passSalesEndBeforeStart({ ...base, sales_start_at: 'x', sales_end_at: d1 })).toBeNull();
	});
	it('is silent for an inactive pass and when all events are past', () => {
		const dates = { sales_start_at: d2, sales_end_at: d1 };
		expect(passSalesEndBeforeStart({ ...base, ...dates, is_active: false })).toBeNull();
		expect(passSalesEndBeforeStart({ ...base, ...dates, coveredEvents: ev([past]) })).toBeNull();
	});
});

describe('E1b passSalesStartTooLate', () => {
	it('warns when sales start after the second-to-last upcoming event starts', () => {
		const w = passSalesStartTooLate({ ...base, sales_start_at: '2026-08-15T10:00:00Z' });
		expect(w?.id).toBe('E1-late');
		expect(w?.level).toBe('warn');
	});
	it('is silent when sales start before or at that event', () => {
		expect(passSalesStartTooLate({ ...base, sales_start_at: '2026-07-15T10:00:00Z' })).toBeNull();
		expect(passSalesStartTooLate({ ...base, sales_start_at: d2 })).toBeNull();
	});
	it('ignores past events and unsorted input', () => {
		const input = { ...base, coveredEvents: ev([d3, past, d1, d2]) };
		expect(
			passSalesStartTooLate({ ...input, sales_start_at: '2026-08-15T10:00:00Z' })
		).not.toBeNull();
		expect(passSalesStartTooLate({ ...input, sales_start_at: '2026-07-15T10:00:00Z' })).toBeNull();
	});
	it('is silent with fewer than two upcoming events (E2 covers that)', () => {
		const input = {
			...base,
			coveredEvents: ev([past, d3]),
			sales_start_at: '2026-12-01T00:00:00Z'
		};
		expect(passSalesStartTooLate(input)).toBeNull();
	});
	it('is silent without a sales start, for an inactive pass and when all events are past', () => {
		expect(passSalesStartTooLate({ ...base, sales_start_at: null })).toBeNull();
		expect(
			passSalesStartTooLate({ ...base, sales_start_at: '2026-12-01T00:00:00Z', is_active: false })
		).toBeNull();
		expect(
			passSalesStartTooLate({
				...base,
				coveredEvents: ev([past]),
				sales_start_at: '2026-12-01T00:00:00Z'
			})
		).toBeNull();
	});
});

describe('E2 passFewUpcomingEvents', () => {
	it('warns with one upcoming event, also when others are past', () => {
		const w = passFewUpcomingEvents({ ...base, coveredEvents: ev([past, d1]) });
		expect(w?.id).toBe('E2');
		expect(w?.level).toBe('warn');
		expect(passFewUpcomingEvents({ ...base, coveredEvents: ev([d1]) })).not.toBeNull();
	});
	it('warns for an active pass with no covered event (0 links)', () => {
		expect(passFewUpcomingEvents({ ...base, coveredEvents: ev([]) })).not.toBeNull();
	});
	it('is silent with two upcoming events', () => {
		expect(passFewUpcomingEvents({ ...base, coveredEvents: ev([d1, d2]) })).toBeNull();
	});
	it('is silent for an inactive pass and when all events are past', () => {
		expect(
			passFewUpcomingEvents({ ...base, coveredEvents: ev([d1]), is_active: false })
		).toBeNull();
		expect(passFewUpcomingEvents({ ...base, coveredEvents: ev([past, past]) })).toBeNull();
	});
	it('counts an event that starts exactly now as past', () => {
		expect(passFewUpcomingEvents({ ...base, coveredEvents: ev([NOW, d1]) })).not.toBeNull();
	});
});

describe('E3 passOnlineWithoutStripe', () => {
	const input = { ...base, payment_method: 'online', organizationStripeConnected: false };
	it('warns for online payment without Stripe', () => {
		const w = passOnlineWithoutStripe(input);
		expect(w?.id).toBe('E3');
		expect(w?.level).toBe('warn');
	});
	it('is silent with Stripe, or another payment method', () => {
		expect(passOnlineWithoutStripe({ ...input, organizationStripeConnected: true })).toBeNull();
		expect(passOnlineWithoutStripe({ ...input, payment_method: 'offline' })).toBeNull();
	});
	it('is silent for an inactive pass and when all events are past', () => {
		expect(passOnlineWithoutStripe({ ...input, is_active: false })).toBeNull();
		expect(passOnlineWithoutStripe({ ...input, coveredEvents: ev([past]) })).toBeNull();
	});
});

describe('E4a passDiscountCoversPrice', () => {
	const input = { ...base, price: '30.00', pro_rata_discount: '30' };
	it('is info and fires when discount x (covered - 2) reaches the price', () => {
		const w = passDiscountCoversPrice(input);
		expect(w?.id).toBe('E4a');
		expect(w?.level).toBe('info');
		expect(
			passDiscountCoversPrice({
				...input,
				pro_rata_discount: '10',
				coveredEvents: ev([d1, d2, d3, d3, d3])
			})
		).not.toBeNull();
	});
	it('is silent below the price', () => {
		expect(passDiscountCoversPrice({ ...input, pro_rata_discount: '29.99' })).toBeNull();
	});
	it('is silent with exactly 2 covered events', () => {
		expect(passDiscountCoversPrice({ ...input, coveredEvents: ev([d1, d2]) })).toBeNull();
	});
	it('is silent for a free pass or a zero discount', () => {
		expect(passDiscountCoversPrice({ ...input, price: '0' })).toBeNull();
		expect(passDiscountCoversPrice({ ...input, pro_rata_discount: '0' })).toBeNull();
		expect(passDiscountCoversPrice({ ...input, pro_rata_discount: '' })).toBeNull();
	});
	it('parses form strings with a comma, and numbers', () => {
		expect(
			passDiscountCoversPrice({ ...input, price: '30,00', pro_rata_discount: '30,5' })
		).not.toBeNull();
		expect(passDiscountCoversPrice({ ...input, price: 30, pro_rata_discount: 30 })).not.toBeNull();
		expect(passDiscountCoversPrice({ ...input, price: 'abc' })).toBeNull();
	});
	it('is silent for an inactive pass and when all events are past', () => {
		expect(passDiscountCoversPrice({ ...input, is_active: false })).toBeNull();
		expect(passDiscountCoversPrice({ ...input, coveredEvents: ev([past, past, past]) })).toBeNull();
	});
});

describe('E4b passPriceAboveTiersSum', () => {
	const tier = (price: string, currency = 'EUR') => ({ price, currency });
	const input = {
		...base,
		price: '50',
		currency: 'EUR',
		selectedTiers: [tier('10'), tier('15'), tier('20')]
	};
	it('is info and fires when the price is above the sum', () => {
		const w = passPriceAboveTiersSum(input);
		expect(w?.id).toBe('E4b');
		expect(w?.level).toBe('info');
	});
	it('is silent when the price equals or is below the sum', () => {
		expect(passPriceAboveTiersSum({ ...input, price: '45' })).toBeNull();
		expect(passPriceAboveTiersSum({ ...input, price: '44' })).toBeNull();
	});
	it('is silent with fewer than two selections', () => {
		expect(passPriceAboveTiersSum({ ...input, selectedTiers: [tier('10')] })).toBeNull();
		expect(passPriceAboveTiersSum({ ...input, selectedTiers: [] })).toBeNull();
	});
	it('is silent when a tier is not loaded', () => {
		expect(passPriceAboveTiersSum({ ...input, selectedTiers: [tier('1'), null] })).toBeNull();
		expect(passPriceAboveTiersSum({ ...input, selectedTiers: [tier('1'), undefined] })).toBeNull();
	});
	it('is silent with mixed currency, compared case-insensitively', () => {
		expect(
			passPriceAboveTiersSum({ ...input, selectedTiers: [tier('1'), tier('1', 'USD')] })
		).toBeNull();
		expect(passPriceAboveTiersSum({ ...input, currency: 'eur' })).not.toBeNull();
		expect(passPriceAboveTiersSum({ ...input, currency: 'USD' })).toBeNull();
	});
	it('is silent for an inactive pass and when all events are past', () => {
		expect(passPriceAboveTiersSum({ ...input, is_active: false })).toBeNull();
		expect(passPriceAboveTiersSum({ ...input, coveredEvents: ev([past, past]) })).toBeNull();
	});
});

describe('E4 money comparisons in cents (CodeRabbit #1341)', () => {
	it('E4b: a pass price equal to the tier sum does not fire (0.10 + 0.70 = 0.80)', () => {
		const input = {
			...base,
			price: '0.80',
			currency: 'EUR',
			selectedTiers: [
				{ price: '0.10', currency: 'EUR' },
				{ price: '0.70', currency: 'EUR' }
			]
		};
		expect(passPriceAboveTiersSum(input)).toBeNull();
		expect(passPriceAboveTiersSum({ ...input, price: '0.81' })?.id).toBe('E4b');
	});

	it('E4a: a discount that exactly reaches the price fires (0.30 × 3 vs 0.90)', () => {
		// In floats 0.3 * 3 is 0.8999999999999999 < 0.9, which would miss the warning.
		const five = [d1, d2, d3, new Date('2026-12-01T18:00:00Z'), new Date('2026-12-02T18:00:00Z')];
		const input = { ...base, coveredEvents: ev(five), price: '0.90', pro_rata_discount: '0.30' };
		expect(passDiscountCoversPrice(input)?.id).toBe('E4a');
		expect(passDiscountCoversPrice({ ...input, pro_rata_discount: '0.29' })).toBeNull();
	});
});

describe('cancelled links (finding 3)', () => {
	const cancelledUpcoming = [
		{ start: d1, status: 'cancelled' },
		{ start: d2, status: 'open' },
		{ start: past, status: 'open' }
	];
	it('E2 fires when a cancelled upcoming link leaves fewer than two remaining', () => {
		expect(passFewUpcomingEvents({ now: NOW, coveredEvents: cancelledUpcoming })?.id).toBe('E2');
		// Without the cancelled flag d1 and d2 are two upcoming events.
		const open = cancelledUpcoming.map((e) => ({ ...e, status: 'open' }));
		expect(passFewUpcomingEvents({ now: NOW, coveredEvents: open })).toBeNull();
	});
	it('E1-late skips a cancelled link when it finds the second-to-last event', () => {
		const events = [
			{ start: d1, status: 'open' },
			{ start: d2, status: 'cancelled' },
			{ start: d3, status: 'open' }
		];
		// Remaining starts: d3, d1. Sales start between d1 and d2 are late only without the cancelled link.
		expect(
			passSalesStartTooLate({
				now: NOW,
				coveredEvents: events,
				sales_start_at: '2026-07-15T10:00:00Z'
			})
		).not.toBeNull();
		expect(
			passSalesStartTooLate({
				now: NOW,
				coveredEvents: events.map((e) => ({ ...e, status: 'open' })),
				sales_start_at: '2026-07-15T10:00:00Z'
			})
		).toBeNull();
	});
	it('E4a keeps the full link count when a link is cancelled', () => {
		const events = [
			{ start: d1, status: 'open' },
			{ start: d2, status: 'open' },
			{ start: d3, status: 'cancelled' }
		];
		const input = { now: NOW, price: '10', pro_rata_discount: '10' };
		expect(passDiscountCoversPrice({ ...input, coveredEvents: events })?.id).toBe('E4a');
		expect(
			passDiscountCoversPrice({
				...input,
				coveredEvents: events.map((e) => ({ ...e, status: 'open' }))
			})?.id
		).toBe('E4a');
	});
	it('a cancelled upcoming link does not stop the all-past check', () => {
		const events = [
			{ start: past, status: 'open' },
			{ start: d1, status: 'cancelled' }
		];
		// d1 is upcoming, so the pass is in scope (all links count): E2 fires.
		expect(passFewUpcomingEvents({ now: NOW, coveredEvents: events })?.id).toBe('E2');
	});
});

describe('E5 passCoveredEventNotOpen', () => {
	const open = (start: string, status = 'open') => ({ start, status });
	it('fires with two remaining events when one is not open', () => {
		const w = passCoveredEventNotOpen({ now: NOW, coveredEvents: [open(d1), open(d2, 'draft')] });
		expect(w?.id).toBe('E5');
		expect(w?.level).toBe('warn');
		expect(
			passCoveredEventNotOpen({ now: NOW, coveredEvents: [open(d1), open(d2, 'closed')] })
		).not.toBeNull();
	});
	it('is silent when every remaining event is open', () => {
		expect(passCoveredEventNotOpen({ now: NOW, coveredEvents: [open(d1), open(d2)] })).toBeNull();
	});
	it('is silent with fewer than two remaining events (E2 explains it)', () => {
		expect(passCoveredEventNotOpen({ now: NOW, coveredEvents: [open(d1, 'draft')] })).toBeNull();
		expect(
			passCoveredEventNotOpen({
				now: NOW,
				coveredEvents: [open(d1, 'draft'), open(d3, 'cancelled')]
			})
		).toBeNull();
	});
	it('ignores cancelled and past events and an unknown status', () => {
		expect(
			passCoveredEventNotOpen({
				now: NOW,
				coveredEvents: [open(d1), open(d2), open(d3, 'cancelled'), open(past, 'draft')]
			})
		).toBeNull();
		expect(
			passCoveredEventNotOpen({ now: NOW, coveredEvents: [{ start: d1 }, { start: d2 }] })
		).toBeNull();
	});
	it('is silent for an inactive pass', () => {
		expect(
			passCoveredEventNotOpen({
				now: NOW,
				is_active: false,
				coveredEvents: [open(d1), open(d2, 'draft')]
			})
		).toBeNull();
	});
});

describe('E6 passCoversHiddenEvent', () => {
	const link = (event_id: string, visibility: string, start = d1) => ({
		start,
		event_id,
		visibility,
		status: 'open'
	});
	const run = (purchasable_by: string, events: ReturnType<typeof link>[]) =>
		passCoversHiddenEvent({ now: NOW, purchasable_by, coveredEvents: events });

	it('fires for a private or staff-only event for every purchasable_by', () => {
		for (const by of ['public', 'members', 'non_members', 'invited', 'invited_and_members']) {
			expect(run(by, [link('a', 'private')])?.level).toBe('info');
			expect(run(by, [link('a', 'staff-only')])).not.toBeNull();
		}
	});
	it('fires for a members-only event only when non-members can buy', () => {
		expect(run('public', [link('a', 'members-only')])).not.toBeNull();
		expect(run('non_members', [link('a', 'members-only')])).not.toBeNull();
		expect(run('members', [link('a', 'members-only')])).toBeNull();
		expect(run('invited', [link('a', 'members-only')])).toBeNull();
	});
	it('is silent for public and unlisted events', () => {
		expect(run('public', [link('a', 'public'), link('b', 'unlisted', d2)])).toBeNull();
	});
	it('puts the sorted hidden event ids in the id', () => {
		const w = run('public', [
			link('zz', 'private'),
			link('aa', 'private', d2),
			link('mm', 'public', d3)
		]);
		expect(w?.id).toBe('E6-aa-zz');
		expect(run('public', [link('aa', 'private'), link('qq', 'private', d2)])?.id).not.toBe(w?.id);
	});
	it('ignores past and cancelled hidden events', () => {
		expect(run('public', [link('a', 'private', past)])).toBeNull();
		expect(
			run('public', [{ ...link('a', 'private'), status: 'cancelled' }, link('b', 'public', d2)])
		).toBeNull();
	});
});

describe('E7 passLinkSkipsAccessChecks', () => {
	const link = (event_type: string, tier_purchasable_by = 'public') => ({
		start: d1,
		event_type,
		tier_purchasable_by
	});
	const run = (purchasable_by: string, events: ReturnType<typeof link>[]) =>
		passLinkSkipsAccessChecks({ now: NOW, purchasable_by, coveredEvents: events });

	it('fires for a legacy link to a private or members-only event', () => {
		expect(run('public', [link('private')])?.id).toBe('E7');
		expect(run('public', [link('private')])?.level).toBe('info');
		expect(run('public', [link('members-only')])).not.toBeNull();
	});
	it('fires for a tier that is stricter than the pass', () => {
		expect(run('public', [link('public', 'members')])).not.toBeNull();
		expect(run('non_members', [link('public', 'invited')])).not.toBeNull();
	});
	it('is silent for a public event with a public tier, or a tier the pass covers', () => {
		expect(run('public', [link('public', 'public')])).toBeNull();
		expect(run('members', [link('public', 'members')])).toBeNull();
	});
	it('is silent when the link data is not loaded or the pass is inactive', () => {
		expect(run('public', [{ start: d1 } as ReturnType<typeof link>])).toBeNull();
		expect(
			passLinkSkipsAccessChecks({
				now: NOW,
				is_active: false,
				purchasable_by: 'public',
				coveredEvents: [link('private')]
			})
		).toBeNull();
	});
});

describe('E7 scans remaining events only', () => {
	const legacy = (start: string, status = 'open') => ({
		start,
		status,
		event_type: 'private',
		tier_purchasable_by: 'public'
	});
	const run = (events: ReturnType<typeof legacy>[]) =>
		passLinkSkipsAccessChecks({ now: NOW, purchasable_by: 'public', coveredEvents: events });
	it('is silent for a legacy link on a past event or a cancelled event', () => {
		expect(run([legacy(past), { ...legacy(d2), event_type: 'public' }])).toBeNull();
		expect(run([legacy(d1, 'cancelled'), { ...legacy(d2), event_type: 'public' }])).toBeNull();
	});
	it('fires for a legacy link on an upcoming event', () => {
		expect(run([legacy(d1)])?.id).toBe('E7');
	});
});

describe('old API shape: new link fields absent (deploy-order safety)', () => {
	// Production backends before BE #1603 do not return these fields: they are undefined at runtime.
	const oldLinks = [{ start: d1 }, { start: d2 }, { start: d3 }] as unknown as Parameters<
		typeof passCoveredEventNotOpen
	>[0]['coveredEvents'];
	const input = { now: NOW, coveredEvents: oldLinks };
	it('E5, E6 and E7 do not fire', () => {
		expect(passCoveredEventNotOpen(input)).toBeNull();
		expect(passCoversHiddenEvent({ ...input, purchasable_by: 'public' })).toBeNull();
		expect(passLinkSkipsAccessChecks({ ...input, purchasable_by: 'public' })).toBeNull();
	});
	it('E2 and E4a match the result for links with no new fields (PR2 behaviour)', () => {
		const few = [{ start: d1 }, { start: past }] as unknown as typeof oldLinks;
		expect(passFewUpcomingEvents({ now: NOW, coveredEvents: few })?.id).toBe('E2');
		expect(passFewUpcomingEvents(input)).toBeNull();
		const disc = { ...input, price: '30', pro_rata_discount: '30' };
		expect(passDiscountCoversPrice(disc)?.id).toBe('E4a');
		expect(passDiscountCoversPrice({ ...disc, pro_rata_discount: '1' })).toBeNull();
	});
});
