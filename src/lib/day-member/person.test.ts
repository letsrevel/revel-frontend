import { describe, it, expect } from 'vitest';
import * as m from '$lib/paraglide/messages.js';
import {
	apiErrorText,
	apiPersonErrors,
	checkPerson,
	checkPersonList,
	isSamePerson,
	normalizePerson
} from './person';

const ok = { fullName: 'Ada Lovelace', email: 'ada@example.com' };

describe('checkPerson', () => {
	it.each([
		'Zoë Ångström',
		'José María Núñez-O’Brien',
		"D'Angelo Jr.",
		'J.R. Smith',
		'Zoe\u0308',
		'山田 太郎',
		'a'.repeat(100)
	])('accepts the name %s', (fullName) => {
		expect(checkPerson({ ...ok, fullName })).toEqual({});
	});

	it.each([
		'R2 D2',
		'http://example.com',
		'www.example.com',
		'x.com',
		'J.Smith',
		'.-',
		'Ada <b>',
		'a'.repeat(101)
	])('refuses the name %s', (fullName) => {
		expect(checkPerson({ ...ok, fullName })).toEqual({ fullName: 'name_invalid' });
	});

	it('requires both fields', () => {
		expect(checkPerson({ fullName: '  ', email: ' ' })).toEqual({
			fullName: 'name_required',
			email: 'email_required'
		});
	});

	it.each(['ada', 'ada@', 'ada@example', 'a da@example.com'])('refuses the email %s', (email) => {
		expect(checkPerson({ ...ok, email })).toEqual({ email: 'email_invalid' });
	});

	it('normalizes the typographic apostrophe and the outer spaces', () => {
		expect(normalizePerson({ fullName: ' O’Brien ', email: ' a@b.co ' })).toEqual({
			fullName: "O'Brien",
			email: 'a@b.co'
		});
	});
});

describe('isSamePerson', () => {
	it('ignores outer spaces, the apostrophe shape and the case of the email', () => {
		expect(
			isSamePerson(
				{ fullName: ' O’Brien ', email: ' A@B.co ' },
				{ fullName: "O'Brien", email: 'a@b.co' }
			)
		).toBe(true);
	});

	it.each([
		{ fullName: 'ada Lovelace', email: 'ada@example.com' },
		{ fullName: 'Ada Lovelace', email: 'eda@example.com' }
	])('sees a change in %o', (person) => {
		expect(isSamePerson(person, ok)).toBe(false);
	});

	it('is false for a ticket without a person', () => {
		expect(isSamePerson({ fullName: '', email: '' }, { fullName: null, email: null })).toBe(false);
	});
});

describe('checkPersonList', () => {
	const person = (email: string) => ({ fullName: 'A', email });

	it('refuses the second use of an email, ignoring case and spaces', () => {
		expect(
			checkPersonList([person('a@x.co'), person('b@x.co'), person(' A@X.CO ')], 'me@x.co')
		).toEqual({ index: 2, error: 'duplicate' });
	});

	it("refuses the buyer's own email, ignoring case and spaces", () => {
		expect(checkPersonList([person('a@x.co'), person('  Me@X.co ')], ' me@x.CO')).toEqual({
			index: 1,
			error: 'is_buyer'
		});
	});

	it('accepts different emails and ignores empty ones', () => {
		expect(checkPersonList([person(''), person(''), person('a@x.co')], null)).toBeNull();
	});
});

describe('API codes', () => {
	it.each([
		['day_member_required', 'fullName', () => m['dayMember.errorNameRequired']()],
		['day_member_not_allowed', 'form', () => m['dayMember.errorNotAllowed']()],
		['day_member_duplicate', 'email', () => m['dayMember.errorDuplicate']()],
		['day_member_is_buyer', 'email', () => m['dayMember.errorIsBuyer']()],
		['day_member_declined', 'email', () => m['dayMember.errorDeclined']()],
		['day_member_limit', 'form', () => m['dayMember.errorLimit']()]
	])('maps %s', (code, field, text) => {
		expect(Object.keys(apiPersonErrors(code) ?? {})).toEqual([field]);
		expect(apiErrorText(code)).toBe(text());
	});

	it.each(['brand_new', 'toString', undefined])('gives null for %s', (code) => {
		expect(apiPersonErrors(code)).toBeNull();
		expect(apiErrorText(code)).toBeNull();
	});
});
