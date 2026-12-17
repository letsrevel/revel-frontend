import { describe, it, expect, vi } from 'vitest';
import type { Cookies } from '@sveltejs/kit';

vi.mock('$app/environment', () => ({ dev: false }));

import { clearOidcFlowAfterLoginError, OIDC_FLOW_COOKIE } from './oidc-flow';

function cookies() {
	return { delete: vi.fn() } as unknown as Cookies & { delete: ReturnType<typeof vi.fn> };
}

describe('clearOidcFlowAfterLoginError', () => {
	it.each(['oidc_state', 'oidc_denied', 'oidc_otp'])(
		'clears the flow cookie after a failed or cancelled sign-in (%s)',
		(code) => {
			const jar = cookies();
			clearOidcFlowAfterLoginError(jar, new URL(`https://x.test/login?error=${code}`));
			expect(jar.delete).toHaveBeenCalledWith(OIDC_FLOW_COOKIE, {
				httpOnly: true,
				secure: true,
				sameSite: 'lax',
				path: '/auth'
			});
		}
	);

	it.each(['/login', '/login?error=other', '/login?returnUrl=%2Foidc'])(
		'leaves it alone on %s',
		(path) => {
			const jar = cookies();
			clearOidcFlowAfterLoginError(jar, new URL(`https://x.test${path}`));
			expect(jar.delete).not.toHaveBeenCalled();
		}
	);
});
