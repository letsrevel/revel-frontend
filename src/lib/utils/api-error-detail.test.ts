import { describe, it, expect } from 'vitest';
import {
	backendMessage,
	extractApiErrorDetail,
	extractValidationErrors,
	isErrorDetail,
	isGuestActionError,
	isGuestQuestionnaireError,
	isCheckInWindowError,
	emailChangeErrorCode,
	linkTokenErrorCode,
	linkTokenRejection,
	linkTokenRejectionFor,
	isRequestValidationError,
	isResponseMessage,
	isValidationErrorResponse
} from './api-error-detail';

// django-ninja's request-validation 422: `detail` is a LIST of objects, not a
// string. Typing it as ErrorDetail would be actively wrong (backend #826).
const REQUEST_VALIDATION_422 = {
	detail: [
		{ type: 'greater_than_equal', loc: ['body', 'payload', 'amount'], msg: 'Input should be >= 0' },
		{ type: 'missing', loc: ['body', 'payload', 'currency'], msg: 'Field required' }
	]
};

describe('isErrorDetail', () => {
	it('accepts the { detail: string } domain-refusal body', () => {
		expect(isErrorDetail({ detail: 'Ticket tiers not found: abc, def' })).toBe(true);
	});

	it('rejects the 422 list shape, which is a different schema sharing the key', () => {
		expect(isErrorDetail(REQUEST_VALIDATION_422)).toBe(false);
	});

	it('rejects blank details, other shapes, and non-objects', () => {
		expect(isErrorDetail({ detail: '   ' })).toBe(false);
		expect(isErrorDetail({ errors: { name: ['required'] } })).toBe(false);
		expect(isErrorDetail({ message: 'nope' })).toBe(false);
		expect(isErrorDetail('a string')).toBe(false);
		expect(isErrorDetail(null)).toBe(false);
		expect(isErrorDetail(undefined)).toBe(false);
		expect(isErrorDetail([{ detail: 'x' }])).toBe(false);
	});
});

describe('isRequestValidationError', () => {
	it('accepts a 422 whose detail is a list of { msg } entries', () => {
		expect(isRequestValidationError(REQUEST_VALIDATION_422)).toBe(true);
	});

	it('rejects a string detail and a list with no readable msg', () => {
		expect(isRequestValidationError({ detail: 'plain string' })).toBe(false);
		expect(isRequestValidationError({ detail: [] })).toBe(false);
		expect(isRequestValidationError({ detail: ['just-a-string'] })).toBe(false);
		expect(isRequestValidationError(null)).toBe(false);
	});

	it('rejects a MIXED list — the predicate promises every entry is readable', () => {
		expect(isRequestValidationError({ detail: [{ msg: 'Field required' }, 'not-an-object'] })).toBe(
			false
		);
		expect(isRequestValidationError({ detail: [{ msg: 'Field required' }, { type: 'x' }] })).toBe(
			false
		);
	});
});

describe('isGuestActionError', () => {
	it('accepts the known guest-action codes with a readable detail', () => {
		expect(
			isGuestActionError({
				detail: 'An account with this email already exists. Please log in.',
				code: 'guest_account_exists'
			})
		).toBe(true);
		expect(
			isGuestActionError({
				detail: 'Your cart is too large to confirm by email.',
				code: 'guest_cart_too_large'
			})
		).toBe(true);
		expect(isGuestActionError({ detail: 'Please order again.', code: 'guest_cart_expired' })).toBe(
			true
		);
	});

	it('rejects a code the client does not know (forward-compat: degrade to the verbatim detail)', () => {
		expect(isGuestActionError({ detail: 'Something new.', code: 'guest_new_refusal' })).toBe(false);
	});

	it('rejects a missing or blank detail — the narrowing promises a renderable string', () => {
		expect(isGuestActionError({ code: 'guest_account_exists' })).toBe(false);
		expect(isGuestActionError({ detail: '   ', code: 'guest_account_exists' })).toBe(false);
	});

	it('rejects the sibling 400 shapes and non-objects', () => {
		expect(isGuestActionError({ detail: 'A plain domain refusal.' })).toBe(false);
		expect(isGuestActionError({ detail: 'Join first.', next_step: 'become_member' })).toBe(false);
		expect(isGuestActionError(null)).toBe(false);
		expect(isGuestActionError(undefined)).toBe(false);
		expect(isGuestActionError('guest_account_exists')).toBe(false);
	});
});

describe('isValidationErrorResponse', () => {
	it('accepts array-valued and string-valued field errors', () => {
		expect(isValidationErrorResponse({ errors: { name: ['This field is required.'] } })).toBe(true);
		expect(isValidationErrorResponse({ errors: { name: 'This field is required.' } })).toBe(true);
	});

	it('rejects empty error maps and the other shapes', () => {
		expect(isValidationErrorResponse({ errors: {} })).toBe(false);
		expect(isValidationErrorResponse({ errors: { name: [] } })).toBe(false);
		expect(isValidationErrorResponse({ detail: 'boom' })).toBe(false);
		expect(isValidationErrorResponse(undefined)).toBe(false);
	});

	it('rejects a map with any value outside the declared `string | string[]`', () => {
		expect(isValidationErrorResponse({ errors: { name: ['Too long.'], price: 42 } })).toBe(false);
		expect(isValidationErrorResponse({ errors: { name: ['Too long.'], price: [42] } })).toBe(false);
		expect(isValidationErrorResponse({ errors: { name: ['Too long.'], meta: { a: 1 } } })).toBe(
			false
		);
	});
});

describe('isResponseMessage', () => {
	it('accepts { message: string } — genuine on the two claim-invitation endpoints', () => {
		expect(isResponseMessage({ message: 'This invitation has already been claimed.' })).toBe(true);
	});

	it('rejects blanks, non-strings and the other shapes', () => {
		expect(isResponseMessage({ message: '' })).toBe(false);
		expect(isResponseMessage({ message: 42 })).toBe(false);
		expect(isResponseMessage({ detail: 'boom' })).toBe(false);
		expect(isResponseMessage(null)).toBe(false);
	});
});

describe('extractApiErrorDetail', () => {
	it('reads a plain string detail', () => {
		expect(extractApiErrorDetail({ detail: 'boom' })).toBe('boom');
	});

	it('flattens the 422 detail LIST instead of stringifying it', () => {
		expect(extractApiErrorDetail(REQUEST_VALIDATION_422)).toBe(
			'Input should be >= 0, Field required'
		);
	});

	it('returns null when nothing readable is present', () => {
		expect(extractApiErrorDetail({ errors: { name: ['x'] } })).toBeNull();
		expect(extractApiErrorDetail({ detail: '' })).toBeNull();
		expect(extractApiErrorDetail(null)).toBeNull();
	});
});

describe('extractValidationErrors', () => {
	it('flattens array-valued and string-valued field errors', () => {
		expect(
			extractValidationErrors({ errors: { name: ['Too long.'], price: 'Must be positive.' } })
		).toBe('Too long. Must be positive.');
	});

	it('returns null for the other shapes', () => {
		expect(extractValidationErrors({ detail: 'boom' })).toBeNull();
		expect(extractValidationErrors(null)).toBeNull();
	});
});

describe('backendMessage', () => {
	it('prefers detail over message — `message` was the lying declaration (#824)', () => {
		expect(backendMessage({ message: 'from-message', detail: 'from-detail' })).toBe('from-detail');
	});

	it('still reads message when it is the only shape present', () => {
		expect(backendMessage({ message: 'Cannot cancel a completed application.' })).toBe(
			'Cannot cancel a completed application.'
		);
	});

	it('reads a string detail', () => {
		expect(backendMessage({ detail: 'Not found.' })).toBe('Not found.');
	});

	it('reads the 422 detail list rather than falling through to generic copy', () => {
		expect(backendMessage(REQUEST_VALIDATION_422)).toBe('Input should be >= 0, Field required');
	});

	it('reads a ValidationErrorResponse when that is the union branch that arrived', () => {
		expect(backendMessage({ errors: { amount: ['Ensure this value is greater than 0.'] } })).toBe(
			'Ensure this value is greater than 0.'
		);
	});

	it('returns null for empty strings, non-string fields, non-objects, and null', () => {
		expect(backendMessage({ message: '' })).toBeNull();
		expect(backendMessage({ message: 42 })).toBeNull();
		expect(backendMessage({ detail: [] })).toBeNull();
		expect(backendMessage('a string')).toBeNull();
		expect(backendMessage(null)).toBeNull();
		expect(backendMessage(undefined)).toBeNull();
	});
});

describe('linkTokenErrorCode', () => {
	it.each(['invalid_token', 'token_expired'] as const)('returns %s', (code) => {
		expect(linkTokenErrorCode({ detail: 'x', code })).toBe(code);
	});

	it.each([
		['a code-less ErrorDetail', { detail: 'Token has been used.' }],
		['an unknown code', { detail: 'x', code: 'something_new' }],
		['a guest-flow code', { detail: 'x', code: 'guest_account_exists' }],
		['a validation body', { errors: { __all__: ['x'] } }],
		['null', null],
		['a string', 'token_expired'],
		['an array', ['token_expired']],
		['undefined', undefined]
	])('returns undefined for %s', (_label, body) => {
		expect(linkTokenErrorCode(body)).toBeUndefined();
	});
});

describe('linkTokenRejection', () => {
	it('pairs the code with the backend detail', () => {
		expect(linkTokenRejection({ detail: 'Token has expired.', code: 'token_expired' })).toEqual({
			code: 'token_expired',
			detail: 'Token has expired.'
		});
		expect(linkTokenRejection({ detail: 'Nope' })).toEqual({ code: undefined, detail: 'Nope' });
		expect(linkTokenRejection(undefined)).toEqual({ code: undefined, detail: null });
	});
});

describe('legacy "Invalid token:" fallback', () => {
	it.each([
		'Invalid token: x',
		'Ungültiger Token: x',
		'Jeton invalide : x',
		'Token non valido: x',
		'Token no válido: x',
		'Token inválido: x'
	])('maps "%s" to invalid_token without exposing the text', (detail) => {
		expect(linkTokenRejection({ detail })).toEqual({ code: 'invalid_token', detail: null });
	});

	it('lets a real code win over the prefix', () => {
		expect(linkTokenRejection({ detail: 'Invalid token: x', code: 'token_expired' }).code).toBe(
			'token_expired'
		);
	});
});

describe('emailChangeErrorCode', () => {
	it.each(['email_taken', 'email_change_superseded'] as const)('returns %s', (code) => {
		expect(emailChangeErrorCode({ detail: 'x', code })).toBe(code);
	});

	it.each([
		['link-token code', { detail: 'x', code: 'token_expired' }],
		['unknown code', { detail: 'x', code: 'something_new' }],
		['code-less', { detail: 'x' }],
		['null', null],
		['string', 'email_taken'],
		['array', ['email_taken']]
	])('returns undefined for %s', (_label, body) => {
		expect(emailChangeErrorCode(body)).toBeUndefined();
	});
});

describe('linkTokenRejectionFor', () => {
	it('reads the body only for a 400', () => {
		const body = { detail: 'Not Found', code: 'invalid_token' };
		expect(linkTokenRejectionFor(400, body).code).toBe('invalid_token');
		for (const status of [401, 404, 500, undefined]) {
			expect(linkTokenRejectionFor(status, body)).toEqual({ code: undefined, detail: null });
		}
	});
});

describe('isCheckInWindowError', () => {
	const window = {
		opens_at: '2026-12-20T18:00:00Z',
		closes_at: '2026-12-21T02:00:00Z'
	};

	it.each(['check_in_not_open', 'check_in_closed'])('accepts %s', (code) => {
		expect(isCheckInWindowError({ detail: 'x', code, ...window, tier_name: 'GA' })).toBe(true);
	});

	it('rejects an unknown code', () => {
		expect(isCheckInWindowError({ detail: 'x', code: 'check_in_new', ...window })).toBe(false);
	});

	it('rejects a body without the window bounds', () => {
		expect(
			isCheckInWindowError({ detail: 'x', code: 'check_in_closed', closes_at: window.closes_at })
		).toBe(false);
		expect(
			isCheckInWindowError({ detail: 'x', code: 'check_in_closed', opens_at: window.opens_at })
		).toBe(false);
	});

	it('rejects a plain ErrorDetail, the 422 list shape and non-objects', () => {
		expect(isCheckInWindowError({ detail: 'Nope' })).toBe(false);
		expect(isCheckInWindowError({ detail: [{ msg: 'bad', loc: ['body'], type: 'x' }] })).toBe(
			false
		);
		expect(isCheckInWindowError(null)).toBe(false);
		expect(isCheckInWindowError('check_in_closed')).toBe(false);
	});
});

describe('isGuestQuestionnaireError', () => {
	it.each([
		'guest_questionnaires_closed',
		'guest_questionnaires_deadline_passed',
		'guest_questionnaires_expired',
		'guest_questionnaire_refused'
	])('accepts %s', (code) => {
		expect(isGuestQuestionnaireError({ detail: 'No.', code })).toBe(true);
	});

	it.each([
		{ detail: 'No.', code: 'guest_account_exists' },
		{ detail: 'No.', code: 'something_new' },
		{ detail: 'No.' },
		{ code: 'guest_questionnaires_closed' },
		null
	])('rejects %j', (body) => {
		expect(isGuestQuestionnaireError(body)).toBe(false);
	});
});
