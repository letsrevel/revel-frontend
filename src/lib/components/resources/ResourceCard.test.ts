import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi, afterEach } from 'vitest';
import ResourceCard from './ResourceCard.svelte';
import type { AdditionalResourceSchema } from '$lib/api/generated/types.gen';

const linkResource: AdditionalResourceSchema = {
	id: 'r1',
	name: 'Venue map',
	resource_type: 'link',
	link: 'https://example.com/map'
};

describe('ResourceCard', () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	it('opens link resources without exposing window.opener', async () => {
		const openSpy = vi.spyOn(window, 'open').mockReturnValue(null);
		render(ResourceCard, { resource: linkResource });

		await userEvent.click(screen.getByRole('button', { name: /example\.com\/map/ }));

		expect(openSpy).toHaveBeenCalledWith(
			'https://example.com/map',
			'_blank',
			'noopener,noreferrer'
		);
	});

	it('opens file resources without exposing window.opener', async () => {
		const openSpy = vi.spyOn(window, 'open').mockReturnValue(null);
		render(ResourceCard, {
			resource: {
				id: 'r2',
				name: 'Flyer',
				resource_type: 'file',
				file_url: 'https://cdn.example.com/f.pdf'
			}
		});

		await userEvent.click(screen.getByRole('button', { name: /f\.pdf/ }));

		expect(openSpy).toHaveBeenCalledWith(
			'https://cdn.example.com/f.pdf',
			'_blank',
			'noopener,noreferrer'
		);
	});

	it('shows a clean file name for a relative signed file URL', () => {
		render(ResourceCard, {
			resource: {
				id: 'r3',
				name: 'Menu',
				resource_type: 'file',
				file_url: '/media/protected/Summer%20Menu.pdf?exp=1700000000&sig=abc'
			}
		});

		expect(screen.getByText('Summer Menu.pdf')).toBeInTheDocument();
		expect(screen.queryByText(/sig=/)).not.toBeInTheDocument();
	});
});

describe('ResourceCard text resources', () => {
	it('opens a dialog with the full rendered text', async () => {
		const long = 'x'.repeat(150);
		render(ResourceCard, {
			resource: {
				id: 'r9',
				name: 'Notes',
				resource_type: 'text',
				text: `**Bold** ${long}`
			}
		});

		const previewButton = screen.getByRole('button', { name: /Bold/ });
		expect(previewButton.textContent).not.toContain('**');
		await userEvent.click(previewButton);

		const dialog = await screen.findByRole('dialog');
		expect(dialog.textContent).toContain(long);
		expect(dialog.querySelector('strong')?.textContent).toBe('Bold');
	});
});
