// src/lib/components/common/ImageCropperModal.test.ts
import { render, screen, waitFor } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import ImageCropperModal from './ImageCropperModal.svelte';
import CropperInDialog from './__mocks__/CropperInDialog.svelte';

// svelte-easy-crop needs layout APIs jsdom lacks; stub it to a marker element.
vi.mock('svelte-easy-crop', async () => ({
	default: (await import('./__mocks__/CropperStub.svelte')).default
}));

describe('ImageCropperModal', () => {
	afterEach(() => {
		vi.unstubAllGlobals();
		vi.restoreAllMocks();
	});

	beforeEach(() => {
		global.URL.createObjectURL = vi.fn(() => 'blob:mock');
		global.URL.revokeObjectURL = vi.fn();
	});

	it('renders the dialog with save and cancel actions', async () => {
		const file = new File(['x'], 'photo.jpg', { type: 'image/jpeg' });
		render(ImageCropperModal, {
			props: { file, aspectRatio: 1, shape: 'round', onSave: vi.fn(), onCancel: vi.fn() }
		});
		expect(await screen.findByRole('dialog')).toBeInTheDocument();
		expect(screen.getAllByRole('button', { name: /cancel/i })[0]).toBeInTheDocument();
	});

	it('calls onCancel when the close button is clicked', async () => {
		const onCancel = vi.fn();
		const file = new File(['x'], 'photo.jpg', { type: 'image/jpeg' });
		render(ImageCropperModal, {
			props: { file, onSave: vi.fn(), onCancel }
		});
		(await screen.findAllByRole('button', { name: /cancel/i }))[0].click();
		expect(onCancel).toHaveBeenCalled();
	});

	async function openInDialog(): Promise<{
		cropper: HTMLElement;
		onCancel: ReturnType<typeof vi.fn>;
		onOuterOpenChange: ReturnType<typeof vi.fn>;
	}> {
		const onCancel = vi.fn();
		const onOuterOpenChange = vi.fn();
		render(CropperInDialog, { props: { onOuterOpenChange, onCancel } });
		await userEvent.click(screen.getByRole('button', { name: 'Pick' }));
		const cropper = await screen.findByRole('dialog', { name: 'Crop Image' });
		return { cropper, onCancel, onOuterOpenChange };
	}

	// jsdom cannot measure the position, so assert what fixes it: the portal (#1653).
	it('renders outside an enclosing dialog, which would clip the overlay', async () => {
		const { cropper } = await openInDialog();
		expect(screen.getByTestId('outer-dialog')).not.toContainElement(cropper);
		expect(cropper).toContainElement(document.activeElement as HTMLElement);
	});

	it('closes only itself on Escape and gives the focus back', async () => {
		const { onCancel, onOuterOpenChange } = await openInDialog();
		await userEvent.keyboard('{Escape}');
		expect(onCancel).toHaveBeenCalledTimes(1);
		expect(onOuterOpenChange).not.toHaveBeenCalled();
		await waitFor(() => expect(screen.getByRole('button', { name: 'Pick' })).toHaveFocus());
	});

	it('does not close the enclosing dialog on a click in the cropper', async () => {
		const { cropper, onCancel, onOuterOpenChange } = await openInDialog();
		await userEvent.click(cropper);
		await userEvent.click(screen.getByRole('heading', { name: 'Crop Image' }));
		// bits-ui debounces its outside-interaction handling.
		await new Promise((resolve) => setTimeout(resolve, 50));
		expect(onCancel).not.toHaveBeenCalled();
		expect(onOuterOpenChange).not.toHaveBeenCalled();
	});

	it('cannot be cancelled while it processes the crop', async () => {
		vi.stubGlobal(
			'Image',
			class {
				onload: (() => void) | null = null;
				set src(_value: string) {
					queueMicrotask(() => this.onload?.());
				}
			}
		);
		vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
			fillRect: vi.fn(),
			drawImage: vi.fn()
		} as never);
		let finishCrop: BlobCallback | undefined;
		vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((callback) => {
			finishCrop = callback;
		});

		const { onCancel } = await openInDialog();
		const save = screen.getByRole('button', { name: /save/i });
		await waitFor(() => expect(save).toBeEnabled());
		await userEvent.click(save);
		await userEvent.keyboard('{Escape}');
		await userEvent.click(screen.getAllByRole('button', { name: /cancel/i })[0]);
		expect(onCancel).not.toHaveBeenCalled();

		finishCrop?.(new Blob(['x']));
	});
});
