import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen } from '@testing-library/svelte';
import type { ActionResult } from '@sveltejs/kit';
import { tick } from 'svelte';

type After = (opts: { result: ActionResult }) => Promise<void>;
type SubmitFn = (opts: { cancel: () => void }) => After | void;

const submits = vi.hoisted((): SubmitFn[] => []);
const applyAction = vi.hoisted(() => vi.fn());
vi.mock('$app/forms', () => ({
	enhance: (_node: HTMLFormElement, submit: SubmitFn) => {
		submits.push(submit);
		return { destroy: () => undefined };
	},
	applyAction
}));

import OtpChallengeStep from './OtpChallengeStep.svelte';

const base = {
	action: '?/otp',
	hidden: { tempToken: 'tmp-1', returnUrl: '/x' },
	intro: 'Intro text'
};

describe('OtpChallengeStep', () => {
	beforeEach(() => {
		submits.length = 0;
		applyAction.mockReset();
	});
	it('renders the hidden inputs and posts to the action', () => {
		const { container } = render(OtpChallengeStep, { props: base });
		const form = container.querySelector('form') as HTMLFormElement;
		expect(form.getAttribute('action')).toBe('?/otp');
		expect(form.method).toBe('post');
		expect((container.querySelector('input[name="tempToken"]') as HTMLInputElement).value).toBe(
			'tmp-1'
		);
		expect((container.querySelector('input[name="returnUrl"]') as HTMLInputElement).type).toBe(
			'hidden'
		);
		expect(screen.getByText('Intro text')).toBeTruthy();
	});

	it('focuses the first code input on mount', () => {
		render(OtpChallengeStep, { props: base });
		expect(document.activeElement).toBe(document.getElementById('otp-input-0'));
	});

	it('marks the code inputs invalid and shows the error once', () => {
		const { container } = render(OtpChallengeStep, { props: { ...base, error: 'Bad code' } });
		const alerts = screen.getAllByRole('alert');
		expect(alerts).toHaveLength(1);
		expect(alerts[0].textContent).toBe('Bad code');
		expect(screen.getAllByText('Bad code')).toHaveLength(1);
		const inputs = container.querySelectorAll('input[inputmode="numeric"]');
		expect(inputs.length).toBe(6);
		for (const input of inputs) expect(input.getAttribute('aria-invalid')).toBe('true');
	});

	it('describes each code input with the error text', () => {
		const { container } = render(OtpChallengeStep, { props: { ...base, error: 'Bad code' } });
		const inputs = container.querySelectorAll('input[inputmode="numeric"]');
		for (const input of inputs) {
			const id = input.getAttribute('aria-describedby');
			expect(id).toBeTruthy();
			expect(container.querySelector(`#${id}`)?.textContent).toBe('Bad code');
		}
	});

	it('has no alert and a disabled submit before a code is typed', () => {
		render(OtpChallengeStep, { props: base });
		expect(screen.queryByRole('alert')).toBeNull();
		expect((screen.getByRole('button') as HTMLButtonElement).disabled).toBe(true);
	});

	describe('submit', () => {
		let originalLocation: Location;
		beforeEach(() => {
			// jsdom refuses real navigation: swap in a writable stand-in.
			originalLocation = window.location;
			Object.defineProperty(window, 'location', {
				configurable: true,
				writable: true,
				value: { href: '' } as Location
			});
		});
		afterEach(() => {
			Object.defineProperty(window, 'location', {
				configurable: true,
				writable: true,
				value: originalLocation
			});
		});

		it('cancels a second submit while the first one runs', () => {
			render(OtpChallengeStep, { props: base });
			const first = vi.fn();
			expect(submits[0]({ cancel: first })).toBeTypeOf('function');
			expect(first).not.toHaveBeenCalled();
			const second = vi.fn();
			expect(submits[0]({ cancel: second })).toBeUndefined();
			expect(second).toHaveBeenCalledOnce();
		});

		it.each([
			['failure', { type: 'failure', status: 400, data: {} }],
			['error', { type: 'error', status: 500, error: new Error('down') }]
		] as const)('puts focus back on the code after a %s result', async (_name, result) => {
			render(OtpChallengeStep, { props: base });
			const first = document.getElementById('otp-input-0') as HTMLInputElement;
			// A browser drops focus to <body> when the focused input is disabled.
			first.blur();
			expect(document.activeElement).toBe(document.body);
			const after = submits[0]({ cancel: vi.fn() }) as After;
			// The inputs render disabled during the submit.
			await tick();
			expect(first.disabled).toBe(true);
			await after({ result: result as ActionResult });
			expect(applyAction).toHaveBeenCalledOnce();
			expect(document.activeElement).toBe(first);
		});

		it('follows a redirect with a full page load, not applyAction', async () => {
			const onResult = vi.fn();
			render(OtpChallengeStep, { props: { ...base, onResult } });
			const after = submits[0]({ cancel: vi.fn() }) as After;
			await after({ result: { type: 'redirect', status: 303, location: '/dashboard' } });
			expect(window.location.href).toBe('/dashboard');
			expect(applyAction).not.toHaveBeenCalled();
			expect(onResult).not.toHaveBeenCalled();
			// Stays disabled while the page loads: no second post of a spent token.
			await tick();
			expect((document.getElementById('otp-input-0') as HTMLInputElement).disabled).toBe(true);
			expect((screen.getByRole('button') as HTMLButtonElement).disabled).toBe(true);
		});
	});
});
