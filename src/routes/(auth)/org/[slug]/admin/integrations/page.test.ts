import { render, screen } from '@testing-library/svelte';
import { describe, it, expect, vi } from 'vitest';
import Page from './+page.svelte';

vi.mock('$app/navigation', () => ({ invalidateAll: vi.fn() }));
vi.mock('svelte-sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

function setup(mcp: boolean) {
	return render(Page, {
		data: {
			organization: { name: 'Acme', slug: 'acme' },
			connections: [],
			features: { mcp }
		} as unknown as Parameters<typeof render>[1]
	});
}

describe('integrations page: MCP guide gate', () => {
	it('shows the guide when the mcp feature is on', () => {
		const { container } = setup(true);
		expect(container.querySelector('#ai-assistants')).not.toBeNull();
		expect(screen.getByLabelText('Revel MCP server URL')).toBeTruthy();
	});

	it('hides the guide when the mcp feature is off', () => {
		const { container } = setup(false);
		expect(container.querySelector('#ai-assistants')).toBeNull();
		expect(screen.queryByLabelText('Revel MCP server URL')).toBeNull();
	});
});
