import { describe, it, expect } from 'vitest';
import { GET } from './+server';

function redirectOf(query: string): unknown {
	const url = new URL(`https://example.com/referral/settings${query}`);
	try {
		GET({ url } as never);
	} catch (thrown) {
		return thrown;
	}
	return undefined;
}

describe('GET /referral/settings', () => {
	it.each(['?stripe_success=true', '?stripe_refresh=true', ''])(
		'redirects to /account/referral and keeps the query "%s"',
		(query) => {
			expect(redirectOf(query)).toMatchObject({
				status: 302,
				location: `/account/referral${query}`
			});
		}
	);
});
