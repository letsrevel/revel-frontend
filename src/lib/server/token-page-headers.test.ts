import { describe, it, expect, vi } from 'vitest';
import { tokenPageHeaders } from './token-page-headers';

describe('tokenPageHeaders', () => {
	it('sets no-store and strict-origin', () => {
		const setHeaders = vi.fn();
		tokenPageHeaders(setHeaders);
		expect(setHeaders).toHaveBeenCalledWith({
			'Cache-Control': 'no-store',
			'Referrer-Policy': 'strict-origin'
		});
	});
});
