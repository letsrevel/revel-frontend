import { describe, it, expect } from 'vitest';
import { mcpServerUrl } from './mcp';

describe('mcpServerUrl', () => {
	it('appends /mcp to the API base', () => {
		expect(mcpServerUrl('https://api.letsrevel.io')).toBe('https://api.letsrevel.io/mcp');
	});
	it('follows another API base (demo, beta)', () => {
		expect(mcpServerUrl('https://beta-api.letsrevel.io')).toBe('https://beta-api.letsrevel.io/mcp');
	});
	it('does not double the slash', () => {
		expect(mcpServerUrl('https://api.letsrevel.io/')).toBe('https://api.letsrevel.io/mcp');
	});
});
