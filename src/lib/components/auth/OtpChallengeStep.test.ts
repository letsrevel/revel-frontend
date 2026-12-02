import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/svelte';
import OtpChallengeStep from './OtpChallengeStep.svelte';

const base = {
	action: '?/otp',
	hidden: { tempToken: 'tmp-1', returnUrl: '/x' },
	intro: 'Intro text'
};

describe('OtpChallengeStep', () => {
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
});
