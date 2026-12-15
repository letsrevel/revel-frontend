import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';

const { describeMock, confirmMock, gotoMock } = vi.hoisted(() => ({
	describeMock: vi.fn(),
	confirmMock: vi.fn(),
	gotoMock: vi.fn()
}));

vi.mock('$lib/api/client', () => ({
	authOidcConfirmDescribe: describeMock,
	authOidcConfirm: confirmMock
}));
vi.mock('$app/navigation', () => ({ goto: gotoMock }));
vi.mock('$app/environment', () => ({ dev: false, browser: true }));

import Page from './+page.svelte';

const DESCRIPTION = {
	tenant_host: 'events.example.com',
	organization_name: 'Example Collective',
	email: 'ada@example.org'
};
const GOOD_URL = 'https://events.example.com/auth/callback?token=handoff-1';

const original = window.location;
let assignMock: ReturnType<typeof vi.fn>;

function setUrl(search: string): void {
	window.history.replaceState(null, '', `/auth/oidc/confirm${search}`);
}

beforeEach(() => {
	vi.clearAllMocks();
	assignMock = vi.fn();
	Object.defineProperty(window, 'location', {
		configurable: true,
		value: {
			get search() {
				return original.search;
			},
			assign: assignMock
		}
	});
});

afterEach(() => {
	Object.defineProperty(window, 'location', { configurable: true, value: original });
	vi.restoreAllMocks();
});

async function renderReady(): Promise<void> {
	setUrl('?token=pending-1');
	describeMock.mockResolvedValue({ data: DESCRIPTION, error: undefined });
	render(Page);
	await screen.findByText('events.example.com');
}

describe('oidc confirm page', () => {
	it('shows the error state and makes no API call without a token', async () => {
		setUrl('');
		render(Page);
		expect(await screen.findByRole('alert')).toBeInTheDocument();
		expect(describeMock).not.toHaveBeenCalled();
		expect(confirmMock).not.toHaveBeenCalled();
	});

	it('shows the error state with a login link when describe fails', async () => {
		setUrl('?token=bad');
		describeMock.mockResolvedValue({ data: undefined, error: { detail: 'x' } });
		render(Page);
		const alert = await screen.findByRole('alert');
		expect(alert).toBeInTheDocument();
		expect(screen.getByRole('link').getAttribute('href')).toContain('/login');
	});

	it('shows the error state when describe throws', async () => {
		setUrl('?token=bad');
		describeMock.mockRejectedValue(new Error('network'));
		render(Page);
		expect(await screen.findByRole('alert')).toBeInTheDocument();
	});

	it('shows the error state when the describe body has a bad shape', async () => {
		setUrl('?token=odd');
		describeMock.mockResolvedValue({ data: { tenant_host: 5 }, error: undefined });
		render(Page);
		expect(await screen.findByRole('alert')).toBeInTheDocument();
	});

	it('shows host, email, organization and both buttons; sends only the token', async () => {
		await renderReady();
		expect(describeMock).toHaveBeenCalledTimes(1);
		expect(describeMock).toHaveBeenCalledWith({ body: { token: 'pending-1' } });
		expect(screen.getByText('ada@example.org')).toBeInTheDocument();
		expect(screen.getByText('Example Collective')).toBeInTheDocument();
		expect(screen.getByRole('button', { name: /events\.example\.com/ })).toBeInTheDocument();
		expect(screen.getByRole('button', { name: 'Cancel' })).toBeInTheDocument();
	});

	it('strips the token from the address bar', async () => {
		const spy = vi.spyOn(window.history, 'replaceState');
		await renderReady();
		expect(spy).toHaveBeenCalled();
		const url = String(spy.mock.calls[spy.mock.calls.length - 1][2]);
		expect(url).not.toContain('token');
		expect(url).toBe('/auth/oidc/confirm');
	});

	it('confirms once and navigates to the redirect URL', async () => {
		await renderReady();
		confirmMock.mockResolvedValue({ data: { redirect_url: GOOD_URL }, error: undefined });
		await userEvent.click(screen.getByRole('button', { name: /events\.example\.com/ }));
		await waitFor(() => expect(assignMock).toHaveBeenCalledWith(GOOD_URL));
		expect(confirmMock).toHaveBeenCalledTimes(1);
		expect(confirmMock).toHaveBeenCalledWith({ body: { token: 'pending-1' } });
	});

	it('shows the error state and does not navigate when confirm fails', async () => {
		await renderReady();
		confirmMock.mockResolvedValue({ data: undefined, error: { detail: 'x' } });
		await userEvent.click(screen.getByRole('button', { name: /events\.example\.com/ }));
		expect(await screen.findByRole('alert')).toBeInTheDocument();
		expect(assignMock).not.toHaveBeenCalled();
	});

	it('rejects a redirect URL on another host', async () => {
		await renderReady();
		confirmMock.mockResolvedValue({
			data: { redirect_url: 'https://evil.example.net/auth/callback?token=x' },
			error: undefined
		});
		await userEvent.click(screen.getByRole('button', { name: /events\.example\.com/ }));
		expect(await screen.findByRole('alert')).toBeInTheDocument();
		expect(assignMock).not.toHaveBeenCalled();
	});

	it('cancel goes to login and never calls confirm', async () => {
		await renderReady();
		await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
		expect(gotoMock).toHaveBeenCalledTimes(1);
		expect(String(gotoMock.mock.calls[0][0])).toContain('/login');
		expect(confirmMock).not.toHaveBeenCalled();
	});

	it('a double click calls the API once', async () => {
		await renderReady();
		let resolveConfirm: (v: unknown) => void = vi.fn();
		confirmMock.mockReturnValue(new Promise((r) => (resolveConfirm = r)));
		const button = screen.getByRole('button', { name: /events\.example\.com/ });
		await userEvent.dblClick(button);
		expect(confirmMock).toHaveBeenCalledTimes(1);
		resolveConfirm({ data: { redirect_url: GOOD_URL }, error: undefined });
		await waitFor(() => expect(assignMock).toHaveBeenCalledTimes(1));
	});
});
