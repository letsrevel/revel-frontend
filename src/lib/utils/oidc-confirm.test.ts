import { describe, it, expect } from 'vitest';
import { isSafeHandoffUrl } from './oidc-confirm';

const host = 'Events.Example.com';
const ok = 'https://events.example.com/auth/callback?token=abc';

describe('isSafeHandoffUrl', () => {
	it('accepts the expected https handoff URL (host compared case-insensitively)', () => {
		expect(isSafeHandoffUrl(ok, host, false)).toBe(true);
	});
	it('accepts a non-default port on the same host', () => {
		expect(
			isSafeHandoffUrl('https://events.example.com:8443/auth/callback?token=a', host, false)
		).toBe(true);
	});
	it('rejects unparseable input', () => {
		expect(isSafeHandoffUrl('not a url', host, false)).toBe(false);
		expect(isSafeHandoffUrl('/auth/callback?token=a', host, false)).toBe(false);
	});
	it('rejects http unless allowed', () => {
		const http = 'http://events.example.com/auth/callback?token=a';
		expect(isSafeHandoffUrl(http, host, false)).toBe(false);
		expect(isSafeHandoffUrl(http, host, true)).toBe(true);
	});
	it('rejects other schemes', () => {
		expect(isSafeHandoffUrl('javascript:alert(1)', host, true)).toBe(false);
		expect(isSafeHandoffUrl('ftp://events.example.com/auth/callback?token=a', host, true)).toBe(
			false
		);
	});
	it('rejects a different host or a lookalike', () => {
		expect(isSafeHandoffUrl('https://evil.com/auth/callback?token=a', host, false)).toBe(false);
		expect(
			isSafeHandoffUrl('https://events.example.com.evil.com/auth/callback?token=a', host, false)
		).toBe(false);
		expect(
			isSafeHandoffUrl('https://sub.events.example.com/auth/callback?token=a', host, false)
		).toBe(false);
	});
	it('rejects credentials in the URL', () => {
		expect(
			isSafeHandoffUrl('https://events.example.com@evil.com/auth/callback?token=a', host, false)
		).toBe(false);
		expect(
			isSafeHandoffUrl('https://user:pw@events.example.com/auth/callback?token=a', host, false)
		).toBe(false);
	});
	it('rejects a different path', () => {
		expect(isSafeHandoffUrl('https://events.example.com/other?token=a', host, false)).toBe(false);
		expect(
			isSafeHandoffUrl('https://events.example.com/auth/callback/x?token=a', host, false)
		).toBe(false);
	});
	it('rejects a missing or empty token', () => {
		expect(isSafeHandoffUrl('https://events.example.com/auth/callback', host, false)).toBe(false);
		expect(isSafeHandoffUrl('https://events.example.com/auth/callback?token=', host, false)).toBe(
			false
		);
	});
});
