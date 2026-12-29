import { render, screen } from '@testing-library/svelte';
import { describe, it, expect } from 'vitest';
import RegisterBadges from './RegisterBadges.svelte';
import { makeUnlinked } from './person-fixtures';

describe('RegisterBadges name check', () => {
	it('shows the badge while the automatic link waits', () => {
		render(RegisterBadges, { props: { record: makeUnlinked({ name_check_pending: true }) } });
		expect(screen.getByTestId('register-badge-name-check')).toHaveTextContent(
			'Waiting for name check'
		);
	});

	it('shows no badge otherwise', () => {
		render(RegisterBadges, { props: { record: makeUnlinked({ name_check_pending: false }) } });
		expect(screen.queryByTestId('register-badge-name-check')).not.toBeInTheDocument();
	});
});
