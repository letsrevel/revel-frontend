import { render, screen, within } from '@testing-library/svelte';
import { describe, it, expect, vi } from 'vitest';
import userEvent from '@testing-library/user-event';
import McpConnectCard from './McpConnectCard.svelte';

vi.mock('svelte-sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

describe('McpConnectCard', () => {
	it('shows the server URL it is given in a read-only field', () => {
		render(McpConnectCard, { serverUrl: 'https://beta-api.letsrevel.io/mcp' });
		const input = screen.getByLabelText('Revel MCP server URL') as HTMLInputElement;
		expect(input.value).toBe('https://beta-api.letsrevel.io/mcp');
		expect(input.readOnly).toBe(true);
	});

	it('defaults the URL to the API base plus /mcp', () => {
		render(McpConnectCard);
		const input = screen.getByLabelText('Revel MCP server URL') as HTMLInputElement;
		expect(input.value).toMatch(/\/mcp$/);
	});

	it('copies the URL with an accessible button', async () => {
		const user = userEvent.setup();
		const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
		render(McpConnectCard, { serverUrl: 'https://api.letsrevel.io/mcp' });
		await user.click(screen.getByRole('button', { name: 'Copy Revel MCP server URL' }));
		expect(writeText).toHaveBeenCalledWith('https://api.letsrevel.io/mcp');
	});

	it('states the privacy rule in a note', () => {
		render(McpConnectCard, { serverUrl: 'https://api.letsrevel.io/mcp' });
		const note = screen.getByRole('note');
		expect(within(note).getByText('The assistant never gets data about other people')).toBeTruthy();
		expect(note.textContent).toContain('attendees, ticket holders, RSVPs');
		expect(note.textContent).toContain('goes to that AI provider');
	});

	it('lists Claude, ChatGPT and Gemini with an official help link each', () => {
		render(McpConnectCard, { serverUrl: 'https://api.letsrevel.io/mcp' });
		for (const name of ['Claude', 'ChatGPT', 'Gemini']) {
			expect(screen.getByRole('heading', { level: 3, name })).toBeTruthy();
		}
		const hrefs = screen
			.getAllByRole('link', { name: /help page/ })
			.map((a) => a.getAttribute('href'));
		expect(hrefs).toEqual([
			'https://support.claude.com/en/articles/11175166',
			'https://help.openai.com/en/articles/12584461',
			'https://support.google.com/gemini/answer/17209137'
		]);
	});

	it('links to connected apps for revoking access', () => {
		render(McpConnectCard, { serverUrl: 'https://api.letsrevel.io/mcp' });
		expect(screen.getByRole('link', { name: 'Connected apps' }).getAttribute('href')).toBe(
			'/account/connected-apps'
		);
	});
});
