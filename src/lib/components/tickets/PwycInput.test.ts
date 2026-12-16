import { render, screen } from '@testing-library/svelte';
import { describe, it, expect, vi } from 'vitest';
import PwycInput from './PwycInput.svelte';

describe('PwycInput', () => {
	it('has no numeric placeholder that could pass for a value', () => {
		render(PwycInput, {
			props: {
				currency: 'EUR',
				minAmount: 20,
				maxAmount: 100,
				pwycAmount: '',
				pwycError: '',
				isProcessing: false,
				suggestions: [20, 30],
				idPrefix: 'p',
				onAmountChange: vi.fn(),
				onKeydown: vi.fn()
			}
		});
		expect(screen.getByRole('textbox')).not.toHaveAttribute('placeholder');
	});
});
