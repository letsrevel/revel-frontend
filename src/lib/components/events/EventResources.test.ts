import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi, afterEach } from 'vitest';
import EventResources from './EventResources.svelte';
import type { AdditionalResourceSchema } from '$lib/api/generated/types.gen';

const linkResource: AdditionalResourceSchema = {
	id: 'r1',
	name: 'Venue map',
	resource_type: 'link',
	link: 'https://example.com/map'
};

describe('EventResources', () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	it('opens link resources without exposing window.opener', async () => {
		const openSpy = vi.spyOn(window, 'open').mockReturnValue(null);
		render(EventResources, { resources: [linkResource] });

		await userEvent.click(screen.getByRole('button', { name: /open link/i }));

		expect(openSpy).toHaveBeenCalledWith(
			'https://example.com/map',
			'_blank',
			'noopener,noreferrer'
		);
	});

	it('opens file resources without exposing window.opener', async () => {
		const openSpy = vi.spyOn(window, 'open').mockReturnValue(null);
		render(EventResources, {
			resources: [
				{
					id: 'r2',
					name: 'Flyer',
					resource_type: 'file',
					file_url: 'https://cdn.example.com/f.pdf'
				}
			]
		});

		await userEvent.click(screen.getByRole('button', { name: /download file/i }));

		expect(openSpy).toHaveBeenCalledWith(
			'https://cdn.example.com/f.pdf',
			'_blank',
			'noopener,noreferrer'
		);
	});
});

describe('EventResources text resources', () => {
	const textResource: AdditionalResourceSchema = {
		id: 'r3',
		name: 'House rules',
		resource_type: 'text',
		text: '## Rules\n\n**Be kind** to everyone.'
	};

	it('renders the preview as markdown, not raw syntax', () => {
		const { container } = render(EventResources, { resources: [textResource] });
		expect(container.textContent).not.toContain('##');
		expect(container.textContent).not.toContain('**');
		expect(container.querySelector('strong')?.textContent).toBe('Be kind');
	});

	it('opens a dialog with the full rendered text', async () => {
		render(EventResources, { resources: [textResource] });

		await userEvent.click(screen.getByRole('button', { name: /^read$/i }));

		const dialog = await screen.findByRole('dialog');
		expect(dialog).toHaveTextContent('House rules');
		expect(dialog.querySelector('strong')?.textContent).toBe('Be kind');
		expect(dialog.textContent).not.toContain('**');
	});
});
