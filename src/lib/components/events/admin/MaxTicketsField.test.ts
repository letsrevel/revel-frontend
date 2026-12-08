import { render, screen, fireEvent } from '@testing-library/svelte';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import MaxTicketsField from './MaxTicketsField.svelte';

type Tier = { name: string; max_tickets_per_user?: number | null };

describe('MaxTicketsField', () => {
	let onChange: ReturnType<typeof vi.fn>;

	beforeEach(() => {
		onChange = vi.fn();
	});

	function renderField(value: number | null | undefined, tiers: Tier[] = []) {
		render(MaxTicketsField, { props: { value, onChange, tiers } });
		return screen.getByLabelText(/max tickets per user/i) as HTMLInputElement;
	}

	it('shows an empty field with the "No limit" placeholder for null', () => {
		const input = renderField(null);
		expect(input.value).toBe('');
		expect(input.placeholder).toBe('No limit');
	});

	it('shows the stored limit', () => {
		expect(renderField(2).value).toBe('2');
	});

	it('commits null as soon as the field is cleared', async () => {
		const input = renderField(3);
		await fireEvent.input(input, { target: { value: '' } });
		expect(input.value).toBe('');
		expect(onChange).toHaveBeenLastCalledWith(null);
	});

	it('keeps an emptied field empty on blur instead of snapping to 1', async () => {
		const input = renderField(3);
		await fireEvent.input(input, { target: { value: '' } });
		await fireEvent.blur(input);
		expect(input.value).toBe('');
		expect(onChange).toHaveBeenLastCalledWith(null);
	});

	it('does not commit "0" while typing, and settles it to no limit on blur', async () => {
		const input = renderField(3);
		await fireEvent.input(input, { target: { value: '0' } });
		expect(input.value).toBe('0');
		expect(onChange).not.toHaveBeenCalled();

		await fireEvent.blur(input);
		expect(input.value).toBe('');
		expect(onChange).toHaveBeenLastCalledWith(null);
	});

	it('settles a negative entry to no limit on blur', async () => {
		const input = renderField(3);
		await fireEvent.input(input, { target: { value: '-5' } });
		await fireEvent.blur(input);
		expect(input.value).toBe('');
		expect(onChange).toHaveBeenLastCalledWith(null);
	});

	it('commits a whole positive number', async () => {
		const input = renderField(null);
		await fireEvent.input(input, { target: { value: '3' } });
		expect(onChange).toHaveBeenLastCalledWith(3);
	});

	it('floors a decimal on blur and never commits a truncated prefix while typing', async () => {
		const input = renderField(1);
		await fireEvent.input(input, { target: { value: '10.5' } });
		expect(onChange).not.toHaveBeenCalled();
		await fireEvent.blur(input);
		expect(input.value).toBe('10');
		expect(onChange).toHaveBeenLastCalledWith(10);
	});

	it('lists tiers with their own limit in the override hint', () => {
		renderField(2, [
			{ name: 'For two', max_tickets_per_user: 1 },
			{ name: 'Plain', max_tickets_per_user: null },
			{ name: 'VIP', max_tickets_per_user: 4 }
		]);
		expect(screen.getByText(/For two \(1\), VIP \(4\)/)).toBeInTheDocument();
		expect(screen.queryByText(/Plain/)).not.toBeInTheDocument();
	});

	it('shows no override hint when no tier sets a limit', () => {
		renderField(2, [{ name: 'Plain', max_tickets_per_user: null }, { name: 'Other' }]);
		expect(screen.queryByText(/Tiers with their own limit/)).not.toBeInTheDocument();
	});

	it('includes the override hint in the input accessible description', () => {
		const input = renderField(2, [{ name: 'For two', max_tickets_per_user: 1 }]);
		const description = input.getAttribute('aria-describedby') ?? '';
		const text = description
			.split(' ')
			.map((id) => document.getElementById(id)?.textContent ?? '')
			.join(' ');
		expect(text).toContain('Leave empty for no limit');
		expect(text).toContain('For two (1)');
	});
});
