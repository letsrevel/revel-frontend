import { describe, it, expect } from 'vitest';
import {
	safeReturnUrl,
	registrationReturnUrl,
	withReturnUrl,
	loginHref,
	loginHrefFor,
	navLoginHref,
	navRegisterHref
} from './safe-redirect';

describe('safeReturnUrl', () => {
	it('accepts genuine relative paths', () => {
		expect(safeReturnUrl('/dashboard')).toBe('/dashboard');
		expect(safeReturnUrl('/org/acme/admin/members')).toBe('/org/acme/admin/members');
		expect(safeReturnUrl('/account/notifications?tab=email')).toBe(
			'/account/notifications?tab=email'
		);
	});

	it('rejects absolute URLs', () => {
		expect(safeReturnUrl('https://evil.com')).toBe('/dashboard');
		expect(safeReturnUrl('http://evil.com/path')).toBe('/dashboard');
	});

	it('rejects protocol-relative and backslash variants', () => {
		expect(safeReturnUrl('//evil.com')).toBe('/dashboard');
		expect(safeReturnUrl('/\\evil.com')).toBe('/dashboard');
	});

	it('rejects whitespace and C0/C1 control characters anywhere', () => {
		// The URL parser strips tab/newline, so `/\t//evil` would resolve to https://evil/.
		expect(safeReturnUrl('/\t//evil')).toBe('/dashboard');
		expect(safeReturnUrl('/\n//evil')).toBe('/dashboard');
		expect(safeReturnUrl('/\u0085//evil')).toBe('/dashboard');
	});

	it('rejects non-path schemes and non-relative values', () => {
		expect(safeReturnUrl('javascript:alert(1)')).toBe('/dashboard');
		expect(safeReturnUrl('dashboard')).toBe('/dashboard');
	});

	it('falls back for empty / nullish input', () => {
		expect(safeReturnUrl(null)).toBe('/dashboard');
		expect(safeReturnUrl(undefined)).toBe('/dashboard');
		expect(safeReturnUrl('')).toBe('/dashboard');
	});

	it('uses a custom fallback when provided', () => {
		expect(safeReturnUrl(null, '/')).toBe('/');
		expect(safeReturnUrl('//evil.com', '/home')).toBe('/home');
	});
});

describe('registrationReturnUrl', () => {
	it('returns a genuine relative path unchanged', () => {
		expect(registrationReturnUrl('/account/memberships')).toBe('/account/memberships');
		expect(
			registrationReturnUrl(
				'/oauth/authorize?client_id=x&resource=a&resource=b&redirect_uri=https%3A%2F%2Fx'
			)
		).toBe('/oauth/authorize?client_id=x&resource=a&resource=b&redirect_uri=https%3A%2F%2Fx');
	});

	it('keeps an already-encoded protocol-relative path (harmless once-decoded)', () => {
		expect(registrationReturnUrl('/%2F%2Fevil')).toBe('/%2F%2Fevil');
	});

	it('rejects everything safeReturnUrl rejects', () => {
		expect(registrationReturnUrl('https://evil.com')).toBeNull();
		expect(registrationReturnUrl('//evil.com')).toBeNull();
		expect(registrationReturnUrl('/\\evil.com')).toBeNull();
		expect(registrationReturnUrl('dashboard')).toBeNull();
		expect(registrationReturnUrl(null)).toBeNull();
		expect(registrationReturnUrl(undefined)).toBeNull();
		expect(registrationReturnUrl('')).toBeNull();
	});

	it('rejects values the backend regex refuses: whitespace, control chars, over-long', () => {
		expect(registrationReturnUrl('/a b')).toBeNull();
		expect(registrationReturnUrl('/a\tb')).toBeNull();
		expect(registrationReturnUrl('/a\nb')).toBeNull();
		expect(registrationReturnUrl('/a\u0000b')).toBeNull();
		expect(registrationReturnUrl('/a\u007fb')).toBeNull();
		expect(registrationReturnUrl('/a\u0085b')).toBeNull();
		expect(registrationReturnUrl('/' + 'x'.repeat(2048))).toBeNull(); // 2049 chars
		expect(registrationReturnUrl('/' + 'x'.repeat(2047))).toBe('/' + 'x'.repeat(2047));
	});
});

describe('withReturnUrl', () => {
	it('appends an encoded returnUrl to a bare href', () => {
		expect(withReturnUrl('/register', '/oauth/authorize?a=1&b=2')).toBe(
			'/register?returnUrl=%2Foauth%2Fauthorize%3Fa%3D1%26b%3D2'
		);
	});

	it('returns the href unchanged for missing or unsafe values', () => {
		expect(withReturnUrl('/register', null)).toBe('/register');
		expect(withReturnUrl('/register', undefined)).toBe('/register');
		expect(withReturnUrl('/register', '')).toBe('/register');
		expect(withReturnUrl('/register', 'https://evil.com')).toBe('/register');
		expect(withReturnUrl('/register', '//evil.com')).toBe('/register');
	});
});

describe('loginHrefFor', () => {
	it('returns to the current path and query', () => {
		expect(loginHrefFor(new URL('https://x.test/events/org/party?tier=a&et=1'))).toBe(
			'/login?returnUrl=%2Fevents%2Forg%2Fparty%3Ftier%3Da%26et%3D1'
		);
	});
});

describe('loginHref', () => {
	it('appends returnUrl and email', () => {
		expect(loginHref('/e/x', { email: ' a+b@c.d ' })).toBe(
			'/login?returnUrl=%2Fe%2Fx&email=a%2Bb%40c.d'
		);
	});
	it('drops an unsafe returnUrl but keeps the email', () => {
		expect(loginHref('//evil.com', { email: 'a@b.c' })).toBe('/login?email=a%40b.c');
	});
	it('is bare /login with nothing to carry', () => {
		expect(loginHref()).toBe('/login');
	});
});

describe('navLoginHref', () => {
	const at = (u: string) => navLoginHref(new URL(u, 'https://x.test'));
	it('returns to the current page', () => {
		expect(at('/events/org/party?tier=a')).toBe(
			'/login?returnUrl=%2Fevents%2Forg%2Fparty%3Ftier%3Da'
		);
	});
	it('stays bare on the home page', () => {
		expect(at('/')).toBe('/login');
		// The "Powered by Revel" link: the marker only counts sign-ups.
		expect(at('/?from=powered-by')).toBe('/login');
	});
	it('forwards the returnUrl of an auth-flow page instead of looping', () => {
		expect(at('/register?returnUrl=%2Fevents%2Fx')).toBe('/login?returnUrl=%2Fevents%2Fx');
		expect(at('/login')).toBe('/login');
		expect(at('/password-reset/abc')).toBe('/login');
	});
	it('keeps the query on the home page (e.g. a referral code)', () => {
		expect(at('/?ref=CODE')).toBe('/login?returnUrl=%2F%3Fref%3DCODE');
	});
	it('never copies a one-shot ?token= into the returnUrl', () => {
		expect(at('/verify?token=abc')).toBe('/login');
		expect(at('/password-reset?token=abc')).toBe('/login');
		expect(at('/unsubscribe?token=abc')).toBe('/login');
		expect(at('/day-member-pass?token=abc')).toBe('/login');
		expect(at('/account/confirm-deletion?token=abc')).toBe('/login');
		expect(at('/account/confirm-email-change?token=abc')).toBe('/login');
		expect(at('/org/acme/verify-contact-email?token=abc')).toBe('/login');
		expect(at('/events/confirm-action?token=abc')).toBe('/login');
		expect(at('/events/confirm-questionnaire?token=abc')).toBe('/login');
		expect(at('/events/delete-answers?token=abc')).toBe('/login');
		expect(at('/login/reset-password?token=abc')).toBe('/login');
	});
	it.each([
		'/ownership-transfer/confirm',
		'/ownership-transfer/cancel',
		'/auth/callback',
		'/auth/oidc/confirm',
		'/impersonate'
	])('returns to a clean address from %s (log in and sign up)', (path) => {
		expect(at(`${path}?token=abc`)).toBe('/login');
		expect(navRegisterHref(new URL(`${path}?token=abc`, 'https://x.test'))).toBe('/register');
	});
	it.each(['/ownership-transfer/offer?token=abc', '/member-invite/abc'])(
		'comes back to the invitation %s after sign-in, by decision',
		(path) => {
			expect(at(path)).toBe(`/login?returnUrl=${encodeURIComponent(path)}`);
		}
	);
	it('does not treat look-alike paths as auth flow', () => {
		expect(at('/registered-things')).toBe('/login?returnUrl=%2Fregistered-things');
	});
});

describe('navRegisterHref (#1489)', () => {
	const at = (u: string) => navRegisterHref(new URL(u, 'https://x.test'));
	it('keeps the page and its utm tags through sign-up', () => {
		expect(at('/events/org/party?utm_source=news&utm_campaign=dec')).toBe(
			'/register?returnUrl=%2Fevents%2Forg%2Fparty%3Futm_source%3Dnews%26utm_campaign%3Ddec'
		);
	});
	it('stays bare on the home page, keeps a home-page query', () => {
		expect(at('/')).toBe('/register');
		expect(at('/?ref=CODE')).toBe('/register?returnUrl=%2F%3Fref%3DCODE');
	});
	it('forwards the returnUrl of an auth-flow page and never a token', () => {
		expect(at('/login?returnUrl=%2Fevents%2Fx%3Futm_source%3Da')).toBe(
			'/register?returnUrl=%2Fevents%2Fx%3Futm_source%3Da'
		);
		expect(at('/login')).toBe('/register');
		expect(at('/verify?token=abc')).toBe('/register');
	});
	it('drops a target the backend would refuse', () => {
		expect(at('/events/x?q=' + 'a'.repeat(2100))).toBe('/register');
		expect(at('/login?returnUrl=%2F%2Fevil.test')).toBe('/register');
	});
});
