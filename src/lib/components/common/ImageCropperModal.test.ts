// src/lib/components/common/ImageCropperModal.test.ts
import { render, screen, waitFor } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import ImageCropperModal from './ImageCropperModal.svelte';
import CropperInDialog from './__mocks__/CropperInDialog.svelte';

const heic = vi.hoisted(() => ({ convert: vi.fn() }));
vi.mock('heic2any', () => ({ default: heic.convert }));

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

	// Below zoom 1 the image no longer fills the frame, and the saved crop differs from it (#1665).
	it('does not zoom out past the point where the image fills the frame', async () => {
		stubImage();
		const file = new File(['x'], 'photo.jpg', { type: 'image/jpeg' });
		render(ImageCropperModal, { props: { file, onSave: vi.fn(), onCancel: vi.fn() } });
		expect(await screen.findByRole('slider', { name: 'Zoom' })).toHaveAttribute('min', '1');
		expect(await screen.findByTestId('cropper-stub')).toHaveAttribute('data-min-zoom', '1');
	});

	// The library's zoom effect does not move the image, so the frame could show a gap (#1665).
	it('pulls the image back over the frame when the position is out of range', async () => {
		stubImage();
		const file = new File(['x'], 'photo.jpg', { type: 'image/jpeg' });
		render(ImageCropperModal, { props: { file, onSave: vi.fn(), onCancel: vi.fn() } });
		await userEvent.click(await screen.findByRole('button', { name: 'Stale position' }));
		await waitFor(() =>
			expect(screen.getByTestId('cropper-stub')).toHaveAttribute('data-crop', '50,-25')
		);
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

	function stubImage(): void {
		vi.stubGlobal(
			'Image',
			class {
				onload: (() => void) | null = null;
				set src(_value: string) {
					queueMicrotask(() => this.onload?.());
				}
			}
		);
	}

	it('cannot be cancelled while it processes the crop', async () => {
		stubImage();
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

	// jsdom has no real canvas, so assert the draw order that decides the corner colour.
	it('fills white behind a round JPEG crop after the mask', async () => {
		stubImage();
		const steps: string[] = [];
		const ctx = {
			globalCompositeOperation: 'source-over',
			fillStyle: '',
			beginPath: vi.fn(),
			arc: vi.fn(),
			drawImage: vi.fn(),
			fill: () => steps.push(`mask ${ctx.globalCompositeOperation}`),
			fillRect: () => steps.push(`rect ${ctx.fillStyle} ${ctx.globalCompositeOperation}`)
		};
		vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as never);
		vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((callback) => {
			callback(new Blob(['x']));
		});
		const file = new File(['x'], 'photo.jpg', { type: 'image/jpeg' });
		render(ImageCropperModal, {
			props: { file, shape: 'round', onSave: vi.fn(), onCancel: vi.fn() }
		});
		const save = await screen.findByRole('button', { name: /save/i });
		await waitFor(() => expect(save).toBeEnabled());
		await userEvent.click(save);
		expect(steps).toEqual(['mask destination-in', 'rect #ffffff destination-over']);
	});

	it('creates no object URL when closed during the HEIC conversion', async () => {
		let finishConversion: (blob: Blob) => void = () => undefined;
		heic.convert.mockReturnValue(
			new Promise<Blob>((resolve) => {
				finishConversion = resolve;
			})
		);
		const file = new File(['x'], 'photo.heic', { type: 'image/heic' });
		const { unmount } = render(ImageCropperModal, {
			props: { file, onSave: vi.fn(), onCancel: vi.fn() }
		});
		await waitFor(() => expect(heic.convert).toHaveBeenCalled());
		unmount();
		finishConversion(new Blob(['x']));
		await new Promise((resolve) => setTimeout(resolve, 0));
		expect(URL.createObjectURL).not.toHaveBeenCalled();
	});
});
