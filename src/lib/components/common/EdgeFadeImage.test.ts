import { render, screen } from '@testing-library/svelte';
import { describe, it, expect } from 'vitest';
import EdgeFadeImage from './EdgeFadeImage.svelte';

// jsdom has no layout, so the fade itself is not testable here.
describe('EdgeFadeImage', () => {
	it('exposes one image: the sizing copy is hidden from assistive technology', () => {
		const { container } = render(EdgeFadeImage, {
			props: { src: '/cover.jpg', alt: 'Acme cover' }
		});
		const all = container.querySelectorAll('img');
		expect(all).toHaveLength(2);
		for (const img of all) expect(img).toHaveAttribute('src', '/cover.jpg');

		const exposed = screen.getAllByRole('img');
		expect(exposed).toHaveLength(1);
		expect(exposed[0]).toHaveAccessibleName('Acme cover');
	});
});
