import { describe, expect, it, vi } from 'vitest';

// Configurable locale mock (the module under test reads getLocale()).
const { getLocale } = vi.hoisted(() => ({ getLocale: vi.fn(() => 'en') }));
vi.mock('$lib/paraglide/runtime.js', () => ({ getLocale }));

import { getDateLocale, getNumberLocale } from './date';
import { formatMoney, formatPrice } from './format';

describe('getDateLocale', () => {
	it('maps fr → fr-FR (regression: French previously fell back to en-US)', () => {
		getLocale.mockReturnValue('fr');
		expect(getDateLocale()).toBe('fr-FR');
	});
	it('maps it → it-IT', () => {
		getLocale.mockReturnValue('it');
		expect(getDateLocale()).toBe('it-IT');
	});
	it('maps de → de-DE', () => {
		getLocale.mockReturnValue('de');
		expect(getDateLocale()).toBe('de-DE');
	});
	it('maps en → en-GB (#1628)', () => {
		getLocale.mockReturnValue('en');
		expect(getDateLocale()).toBe('en-GB');
	});
	it('falls back to en-GB for an unknown locale', () => {
		getLocale.mockReturnValue('xx');
		expect(getDateLocale()).toBe('en-GB');
	});
});

describe('getNumberLocale', () => {
	it.each([
		['en', 'en-US'],
		['xx', 'en-US'],
		['de', 'de-DE'],
		['it', 'it-IT'],
		['fr', 'fr-FR'],
		['es', 'es-ES'],
		['pt', 'pt-BR']
	])('maps %s → %s', (language, locale) => {
		getLocale.mockReturnValue(language);
		expect(getNumberLocale()).toBe(locale);
	});
});

describe('English money keeps en-US while dates are en-GB (#1628)', () => {
	it.each([
		['EUR', '€1.50'],
		['USD', '$1.50'],
		['GBP', '£1.50'],
		['CHF', 'CHF 1.50']
	])('writes %s as %s', (currency, expected) => {
		getLocale.mockReturnValue('en');
		// Intl puts a no-break space after "CHF".
		expect(formatMoney(1.5, currency).replace(/\u00a0/g, ' ')).toBe(expected);
		expect(formatPrice(1.5, currency).replace(/\u00a0/g, ' ')).toBe(expected);
	});
});
