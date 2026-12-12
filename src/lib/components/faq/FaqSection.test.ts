import { render, screen } from '@testing-library/svelte';
import { describe, it, expect } from 'vitest';
import FaqSection from './FaqSection.svelte';

const e = (q: string) => ({ question: q, answer: 'answer' });

describe('FaqSection', () => {
	it('renders nothing when every group is empty', () => {
		const { container } = render(FaqSection, {
			props: {
				groups: [
					{ key: 'a', entries: [] },
					{ key: 'b', heading: 'B', entries: [{ question: ' ', answer: 'x' }] }
				]
			}
		});
		expect(container.querySelector('section')).toBeNull();
	});

	it('hides empty groups and shows group headings', () => {
		render(FaqSection, {
			props: {
				groups: [
					{ key: 'event', entries: [e('Event Q?')] },
					{ key: 'series', heading: 'About this series', entries: [e('Series Q?')] },
					{ key: 'org', heading: 'General questions', entries: [] }
				]
			}
		});
		expect(screen.getByText('Event Q?')).toBeInTheDocument();
		expect(
			screen.getByRole('heading', { level: 3, name: 'About this series' })
		).toBeInTheDocument();
		expect(screen.queryByText('General questions')).toBeNull();
	});

	it('names the section by its heading', () => {
		render(FaqSection, { props: { groups: [{ key: 'a', entries: [e('Q?')] }] } });
		expect(screen.getByRole('region', { name: 'Frequently asked questions' })).toBeInTheDocument();
	});
});
