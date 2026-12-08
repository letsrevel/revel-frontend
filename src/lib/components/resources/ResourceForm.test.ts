import { render, screen, fireEvent } from '@testing-library/svelte';
import { describe, it, expect, vi } from 'vitest';

vi.mock('$lib/api/client', () => ({ client: {} }));
vi.mock('./ResourceAssignment.svelte', async () => ({
	default: (await import('$lib/test-utils/StubComponent.svelte')).default
}));
vi.mock('$lib/components/forms/MarkdownEditor.svelte', async () => ({
	default: (await import('$lib/test-utils/StubComponent.svelte')).default
}));

import ResourceForm from './ResourceForm.svelte';

describe('ResourceForm file drop', () => {
	it('selects a dropped file and shows its name', async () => {
		render(ResourceForm, { organizationId: 'org1', onSubmit: vi.fn() });
		const zone = screen.getByTestId('file-drop-zone');
		const file = new File(['hello'], 'menu.pdf', { type: 'application/pdf' });

		await fireEvent.drop(zone, { dataTransfer: { files: [file] } });

		expect(screen.getByText(/menu\.pdf/)).toBeInTheDocument();
	});

	it('shows the drop state while dragging over', async () => {
		render(ResourceForm, { organizationId: 'org1', onSubmit: vi.fn() });
		const zone = screen.getByTestId('file-drop-zone');
		expect(zone).toHaveAttribute('data-dragging', 'false');

		await fireEvent.dragOver(zone);
		expect(zone).toHaveAttribute('data-dragging', 'true');
		expect(screen.getByText('Drop the file to select it.')).toBeInTheDocument();

		await fireEvent.dragLeave(zone);
		expect(zone).toHaveAttribute('data-dragging', 'false');
	});

	it('ignores a drop while submitting', async () => {
		render(ResourceForm, { organizationId: 'org1', onSubmit: vi.fn(), isSubmitting: true });
		const file = new File(['x'], 'a.pdf');
		await fireEvent.drop(screen.getByTestId('file-drop-zone'), {
			dataTransfer: { files: [file] }
		});
		expect(screen.queryByText(/a\.pdf/)).toBeNull();
	});
});
