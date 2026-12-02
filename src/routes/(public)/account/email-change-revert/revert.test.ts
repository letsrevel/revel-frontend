import { render, screen } from '@testing-library/svelte';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import * as m from '$lib/paraglide/messages.js';

const revert = vi.hoisted(() => vi.fn());
const pageUrl = vi.hoisted(() => ({
	value: 'http://localhost/account/email-change-revert?token=t'
}));
type SubmitFn = (opts: { cancel: () => void }) => unknown;
const submits = vi.hoisted((): SubmitFn[] => []);
vi.mock('$app/forms', () => ({
	enhance: (_node: HTMLFormElement, submit: SubmitFn) => {
		submits.push(submit);
		return { destroy: () => undefined };
	},
	applyAction: vi.fn()
}));
vi.mock('$lib/api/generated/sdk.gen', () => ({ accountEmailChangeRevert: revert }));
vi.mock('$lib/server/logger', () => ({ log: { error: vi.fn() } }));
vi.mock('$app/stores', () => ({
	page: {
		subscribe(fn: (v: { url: URL; data: Record<string, unknown> }) => void) {
			fn({ url: new URL(pageUrl.value), data: {} });
			return () => {
				// no-op
			};
		}
	}
}));

import { actions } from './+page.server';
import Page from './+page.svelte';

function run(token: string | null = 'tok-123') {
	const body = new FormData();
	if (token !== null) body.set('token', token);
	const cookies = { get: vi.fn(), set: vi.fn(), delete: vi.fn() };
	const result = actions.revert({
		request: new Request('http://localhost/account/email-change-revert', {
			method: 'POST',
			body
		}),
		cookies,
		fetch: vi.fn()
	} as unknown as Parameters<typeof actions.revert>[0]);
	return { result, cookies };
}

function reply(status: number, error?: unknown): void {
	revert.mockResolvedValue({
		data: status === 200 ? { message: 'ok' } : undefined,
		error,
		response: new Response(null, { status })
	});
}

type Failed = { status: number; data: { errors: { form: string } } };

beforeEach(() => {
	revert.mockReset();
	pageUrl.value = 'http://localhost/account/email-change-revert?token=t';
});

describe('email-change-revert action', () => {
	it('clears the auth cookies and reports success on 200', async () => {
		reply(200);
		const { result, cookies } = run();
		expect(await result).toEqual({ success: true });
		expect(revert.mock.calls[0][0].body).toEqual({ token: 'tok-123' });
		const deleted = cookies.delete.mock.calls.map((c: unknown[]) => c[0]);
		expect(deleted).toEqual(expect.arrayContaining(['access_token', 'refresh_token']));
	});

	it('refuses an empty token without calling the backend', async () => {
		const { result } = run('');
		expect(((await result) as Failed).data.errors.form).toBe('invalid');
		expect(revert).not.toHaveBeenCalled();
	});

	it.each([
		[400, { detail: 'x', code: 'invalid_token' }, 'invalid'],
		[400, { detail: 'x', code: 'token_expired' }, 'expired'],
		[400, { detail: 'x', code: 'email_taken' }, 'emailTaken'],
		[400, { detail: 'something' }, 'invalid'],
		[401, { detail: 'used' }, 'used'],
		[429, undefined, 'throttled'],
		[500, undefined, 'generic']
	])('maps %i %j to %s and keeps the cookies', async (status, error, key) => {
		reply(status, error);
		const { result, cookies } = run();
		const out = (await result) as Failed;
		expect(out.status).toBe(status);
		expect(out.data.errors.form).toBe(key);
		expect(cookies.delete).not.toHaveBeenCalled();
	});
});

describe('email-change-revert page', () => {
	it('cancels a second submit while the first one runs', () => {
		submits.length = 0;
		render(Page, { props: { form: null as never } });
		const first = vi.fn();
		expect(submits[0]({ cancel: first })).toBeTypeOf('function');
		expect(first).not.toHaveBeenCalled();
		const second = vi.fn();
		expect(submits[0]({ cancel: second })).toBeUndefined();
		expect(second).toHaveBeenCalledOnce();
	});

	it('shows a confirm button and does not post on load', () => {
		render(Page, { props: { form: null as never } });
		expect(
			screen.getByRole('button', { name: m['emailChangeRevert.confirm_submit']() })
		).toBeVisible();
		expect(revert).not.toHaveBeenCalled();
	});

	it('shows the invalid-link state without a button when the token is missing', () => {
		pageUrl.value = 'http://localhost/account/email-change-revert';
		render(Page, { props: { form: null as never } });
		expect(screen.getByText(m['emailChangeRevert.invalidLink_heading']())).toBeInTheDocument();
		expect(screen.queryByRole('button')).toBeNull();
	});

	it('shows the success copy with the Telegram notice and a sign-in link', () => {
		render(Page, { props: { form: { success: true } as never } });
		expect(screen.getByText(m['emailChangeRevert.success_heading']())).toBeInTheDocument();
		expect(screen.getByText(m['emailChangeRevert.success_telegram']())).toBeInTheDocument();
		expect(screen.getByRole('link', { name: m['emailChangeRevert.success_cta']() })).toBeVisible();
	});

	it.each([
		['used', 'emailChangeRevert.error_used'],
		['emailTaken', 'emailChangeRevert.error_emailTaken'],
		['expired', 'emailChangeRevert.error_expired'],
		['throttled', 'emailChangeRevert.error_throttled']
	] as const)('renders the %s error copy', (key, msg) => {
		render(Page, { props: { form: { errors: { form: key } } as never } });
		expect(screen.getByRole('alert')).toHaveTextContent(m[msg]());
	});

	it('keeps the token in the form action so a native POST does not lose it', () => {
		pageUrl.value = 'http://localhost/account/email-change-revert?token=a%2Fb%26c';
		render(Page, { props: { form: null as never } });
		const form = document.querySelector('form') as HTMLFormElement;
		expect(form.getAttribute('action')).toBe('?/revert&token=a%2Fb%26c');
	});

	it('still shows the confirm form after a failed native POST (token only in the action URL)', () => {
		pageUrl.value = 'http://localhost/account/email-change-revert?/revert&token=t';
		render(Page, { props: { form: { errors: { form: 'throttled' } } as never } });
		expect(screen.getByRole('alert')).toHaveTextContent(m['emailChangeRevert.error_throttled']());
		expect(screen.queryByText(m['emailChangeRevert.invalidLink_heading']())).toBeNull();
		expect(
			screen.getByRole('button', { name: m['emailChangeRevert.confirm_submit']() })
		).toBeVisible();
	});
});
