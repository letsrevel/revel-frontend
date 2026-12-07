import { render, screen } from '@testing-library/svelte';
import { describe, it, expect } from 'vitest';
import Checkbox from './checkbox.svelte';

/** REGRESSION GUARD (#1381): the radius must not follow the theme `--radius`. */
describe('ui/checkbox', () => {
	it('uses a fixed small radius, not a theme-radius class', () => {
		render(Checkbox, { props: { 'aria-label': 'x' } });
		const cls = screen.getByRole('checkbox').className;
		expect(cls).toContain('rounded-[4px]');
		expect(cls).not.toMatch(/(^|\s)rounded-(sm|md|lg|full)(\s|$)/);
	});
});
