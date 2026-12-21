import { API_BASE_URL } from '$lib/config/api';

/** Path of Revel's MCP server on the API origin (backend docs: `POST {API origin}/mcp`). */
export const MCP_PATH = '/mcp';

/** The URL an organizer pastes into an AI assistant. Follows the API base, so demo and beta show their own. */
export function mcpServerUrl(apiBase: string = API_BASE_URL): string {
	return `${apiBase.replace(/\/+$/, '')}${MCP_PATH}`;
}

export const MCP_GUIDE_URL = 'https://docs.letsrevel.io/guides/mcp/';

export const MCP_VENDOR_HELP = {
	claude: 'https://support.claude.com/en/articles/11175166',
	chatgpt: 'https://help.openai.com/en/articles/12584461',
	gemini: 'https://support.google.com/gemini/answer/17209137'
} as const;
