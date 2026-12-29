import { render, screen } from '@testing-library/svelte';
import { describe, it, expect } from 'vitest';
import * as m from '$lib/paraglide/messages.js';
import DayMemberStateBadge from './DayMemberStateBadge.svelte';

describe('DayMemberStateBadge', () => {
	it.each([
		['waiting', () => m['dayMember.stateWaiting']()],
		['needs_person', () => m['dayMember.stateNeedsPerson']()],
		['checked_in', () => m['dayMember.stateCheckedIn']()],
		['cancelled', () => m['dayMember.stateCancelled']()]
	])('names %s', (state, label) => {
		render(DayMemberStateBadge, { props: { state } });
		expect(screen.getByTestId('status-badge')).toHaveTextContent(label());
	});

	it.each(['brand_new', 'toString'])('shows no badge for %s', (state) => {
		render(DayMemberStateBadge, { props: { state } });
		expect(screen.queryByTestId('status-badge')).not.toBeInTheDocument();
	});
});
