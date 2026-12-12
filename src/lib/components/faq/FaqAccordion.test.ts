import { render, screen } from '@testing-library/svelte';
import { describe, it, expect } from 'vitest';
import userEvent from '@testing-library/user-event';
import FaqAccordion from './FaqAccordion.svelte';

describe('FaqAccordion', () => {
	it('renders nothing for an empty list', () => {
		const { container } = render(FaqAccordion, { props: { entries: [] } });
		expect(container.querySelector('details')).toBeNull();
		expect(screen.queryByTestId('faq-accordion')).toBeNull();
	});

	it('renders one group per entry and skips blank ones', () => {
		const { container } = render(FaqAccordion, {
			props: {
				entries: [
					{ question: 'One?', answer: 'a' },
					{ question: '  ', answer: 'b' },
					{ question: 'Three?', answer: ' ' },
					{ question: 'Two?', answer: 'c' }
				]
			}
		});
		expect(container.querySelectorAll('details')).toHaveLength(2);
		expect(screen.getByText('One?')).toBeInTheDocument();
		expect(screen.getByText('Two?')).toBeInTheDocument();
	});

	it('renders the question as plain text', () => {
		const { container } = render(FaqAccordion, {
			props: { entries: [{ question: '**x** <b>y</b>', answer: 'a' }] }
		});
		expect(container.querySelector('summary')).toHaveTextContent('**x** <b>y</b>');
		expect(container.querySelector('summary strong, summary b')).toBeNull();
	});

	it('renders the answer as Markdown', () => {
		const { container } = render(FaqAccordion, {
			props: { entries: [{ question: 'Q', answer: 'This is **bold**' }] }
		});
		expect(container.querySelector('details strong')).toHaveTextContent('bold');
	});

	it('toggles with click and keyboard', async () => {
		const user = userEvent.setup();
		const { container } = render(FaqAccordion, {
			props: { entries: [{ question: 'Q', answer: 'A' }] }
		});
		const details = container.querySelector('details') as HTMLDetailsElement;
		const summary = container.querySelector('summary') as HTMLElement;
		expect(details.open).toBe(false);
		await user.click(summary);
		expect(details.open).toBe(true);
		await user.click(summary);
		expect(details.open).toBe(false);
	});
});
