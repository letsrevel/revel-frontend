import { render, screen } from '@testing-library/svelte';
import { describe, it, expect } from 'vitest';
import * as m from '$lib/paraglide/messages.js';
import GuestQuestionnaireCard from './GuestQuestionnaireCard.svelte';

describe('GuestQuestionnaireCard', () => {
	it('explains and links to the questionnaire page', () => {
		render(GuestQuestionnaireCard, { props: { href: '/events/o/e/questionnaire/q1' } });

		expect(
			screen.getByRole('heading', { name: m['guestQuestionnaire.cardTitle']() })
		).toBeInTheDocument();
		expect(screen.getByText(m['guestQuestionnaire.cardBody']())).toBeInTheDocument();
		expect(screen.getByText(m['guestQuestionnaire.cardAnswered']())).toBeInTheDocument();
		expect(screen.getByRole('link', { name: m['guestQuestionnaire.cardCta']() })).toHaveAttribute(
			'href',
			'/events/o/e/questionnaire/q1'
		);
	});
});
