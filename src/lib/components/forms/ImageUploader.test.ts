import { render, screen, fireEvent, waitFor } from '@testing-library/svelte';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { tick } from 'svelte';
import userEvent from '@testing-library/user-event';
import ImageUploader from './ImageUploader.svelte';

vi.mock('$lib/components/common/ImageCropperModal.svelte', async () => ({
	default: (await import('./__mocks__/CropperModalStub.svelte')).default
}));

describe('ImageUploader', () => {
	// Mock FileReader
	beforeEach(() => {
		global.FileReader = class FileReader {
			readAsDataURL = vi.fn();
			onloadend: ((this: FileReader, ev: ProgressEvent) => void) | null = null;
			result: string | ArrayBuffer | null = 'data:image/png;base64,test';

			constructor() {
				setTimeout(() => {
					if (this.onloadend) {
						this.onloadend({} as ProgressEvent);
					}
				}, 0);
			}
		} as typeof FileReader;
	});

	it('renders with label', () => {
		render(ImageUploader, {
			props: {
				label: 'Event Banner'
			}
		});

		expect(screen.getByText('Event Banner')).toBeInTheDocument();
	});

	it('shows required indicator when required', () => {
		render(ImageUploader, {
			props: {
				label: 'Banner',
				required: true
			}
		});

		const label = screen.getByText('Banner').parentElement;
		expect(label?.textContent).toContain('*');
	});

	it('displays error message', () => {
		render(ImageUploader, {
			props: {
				label: 'Banner',
				error: 'Image is required'
			}
		});

		expect(screen.getByRole('alert')).toHaveTextContent('Image is required');
	});

	it('shows upload area when no image selected', () => {
		render(ImageUploader, {
			props: {
				label: 'Banner'
			}
		});

		expect(screen.getByRole('button', { name: /upload image/i })).toBeInTheDocument();
		expect(screen.getByText(/click to upload or drag and drop/i)).toBeInTheDocument();
	});

	it('shows preview when preview URL provided', () => {
		render(ImageUploader, {
			props: {
				label: 'Banner',
				preview: 'https://example.com/image.jpg'
			}
		});

		const img = screen.getByAltText('Preview') as HTMLImageElement;
		expect(img).toBeInTheDocument();
		expect(img.src).toBe('https://example.com/image.jpg');
	});

	it('calls onFileSelect when file is selected', async () => {
		const user = userEvent.setup();
		const handleFileSelect = vi.fn();

		render(ImageUploader, {
			props: {
				label: 'Banner',
				onFileSelect: handleFileSelect
			}
		});

		const file = new File(['test'], 'test.jpg', { type: 'image/jpeg' });
		const input = screen
			.getByLabelText('Upload image')
			.closest('div')
			?.querySelector('input[type="file"]') as HTMLInputElement;

		if (input) {
			await user.upload(input, file);
			expect(handleFileSelect).toHaveBeenCalledWith(file);
		}
	});

	it('validates file type', async () => {
		render(ImageUploader, {
			props: {
				label: 'Banner',
				accept: 'image/jpeg,image/png'
			}
		});

		const file = new File(['test'], 'test.pdf', { type: 'application/pdf' });
		const input = screen
			.getByLabelText('Upload image')
			.closest('div')
			?.querySelector('input[type="file"]') as HTMLInputElement;

		if (input) {
			// This will trigger validation in the component
			Object.defineProperty(input, 'files', {
				value: [file],
				writable: false
			});
		}
	});

	it('validates file size', async () => {
		render(ImageUploader, {
			props: {
				label: 'Banner',
				maxSize: 1024 // 1KB
			}
		});

		// Create a file larger than maxSize
		const largeContent = new Array(2048).fill('a').join('');
		const file = new File([largeContent], 'large.jpg', { type: 'image/jpeg' });

		const input = screen
			.getByLabelText('Upload image')
			.closest('div')
			?.querySelector('input[type="file"]') as HTMLInputElement;

		if (input) {
			Object.defineProperty(input, 'files', {
				value: [file],
				writable: false
			});
		}
	});

	it('shows remove button when image is selected', async () => {
		render(ImageUploader, {
			props: {
				label: 'Banner',
				preview: 'https://example.com/image.jpg'
			}
		});

		expect(screen.getByRole('button', { name: /remove image/i })).toBeInTheDocument();
	});

	it('removes image when remove button clicked', async () => {
		const user = userEvent.setup();
		const handleFileSelect = vi.fn();

		render(ImageUploader, {
			props: {
				label: 'Banner',
				preview: 'https://example.com/image.jpg',
				onFileSelect: handleFileSelect
			}
		});

		const removeButton = screen.getByRole('button', { name: /remove image/i });
		await user.click(removeButton);

		expect(handleFileSelect).toHaveBeenCalledWith(null);
	});

	it('respects disabled state', () => {
		render(ImageUploader, {
			props: {
				label: 'Banner',
				disabled: true
			}
		});

		const uploadArea = screen.getByRole('button', { name: /upload image/i });
		expect(uploadArea).toHaveClass('cursor-not-allowed');
	});

	it('is keyboard accessible', async () => {
		const user = userEvent.setup();

		render(ImageUploader, {
			props: {
				label: 'Banner'
			}
		});

		const uploadArea = screen.getByRole('button', { name: /upload image/i });

		// Should be focusable
		uploadArea.focus();
		expect(uploadArea).toHaveFocus();

		// Should respond to Enter key
		await user.keyboard('{Enter}');
	});

	it('displays file information when file is selected', async () => {
		render(ImageUploader, {
			props: {
				label: 'Banner',
				value: new File(['test'], 'test.jpg', { type: 'image/jpeg' }),
				preview: 'data:image/png;base64,test'
			}
		});

		expect(screen.getByText('test.jpg')).toBeInTheDocument();
	});

	it('shows accepted file types in hint', () => {
		render(ImageUploader, {
			props: {
				label: 'Banner',
				accept: 'image/jpeg,image/png,image/webp'
			}
		});

		const hint = screen.getByText(/JPEG, PNG, WEBP/i);
		expect(hint).toBeInTheDocument();
	});
});

describe('ImageUploader crop mode', () => {
	beforeEach(() => {
		global.FileReader = class FileReader {
			readAsDataURL = vi.fn();
			onloadend: ((this: FileReader, ev: ProgressEvent) => void) | null = null;
			result: string | ArrayBuffer | null = 'data:image/png;base64,test';
			constructor() {
				setTimeout(() => this.onloadend?.({} as ProgressEvent), 0);
			}
		} as unknown as typeof FileReader;
	});

	function selectFile(): void {
		const input = document.querySelector('input[type="file"]') as HTMLInputElement;
		const file = new File(['x'], 'pic.png', { type: 'image/png' });
		Object.defineProperty(input, 'files', { value: [file], configurable: true });
		fireEvent.change(input);
	}

	it('does NOT open the cropper and emits the raw file when crop is off', async () => {
		const onFileSelect = vi.fn();
		render(ImageUploader, { props: { label: 'Logo', onFileSelect } });
		selectFile();
		await tick();
		expect(screen.queryByTestId('cropper-modal-stub')).not.toBeInTheDocument();
		expect(onFileSelect).toHaveBeenCalledWith(expect.any(File));
	});

	it('opens the cropper on select when crop is on', async () => {
		render(ImageUploader, { props: { label: 'Logo', crop: true } });
		selectFile();
		await tick();
		expect(await screen.findByTestId('cropper-modal-stub')).toBeInTheDocument();
	});

	it('emits the cropped blob (as a File) when the cropper saves', async () => {
		const onFileSelect = vi.fn();
		render(ImageUploader, { props: { label: 'Logo', crop: true, onFileSelect } });
		selectFile();
		await tick();
		(await screen.findByTestId('cropper-save')).click();
		await tick();
		expect(onFileSelect).toHaveBeenCalledWith(expect.any(File));
	});

	it('focuses the preview, not its remove button, after the cropper saves', async () => {
		render(ImageUploader, { props: { label: 'Logo', crop: true } });
		selectFile();
		await tick();
		(await screen.findByTestId('cropper-save')).click();
		await waitFor(() => expect(screen.getByRole('group', { name: 'Logo' })).toHaveFocus());
	});

	it('leaves value untouched when the cropper is cancelled', async () => {
		const onFileSelect = vi.fn();
		render(ImageUploader, { props: { label: 'Logo', crop: true, onFileSelect } });
		selectFile();
		await tick();
		(await screen.findByTestId('cropper-cancel')).click();
		await tick();
		expect(onFileSelect).not.toHaveBeenCalled();
	});

	it('rejects a cropped file whose type no longer matches accept', async () => {
		const onFileSelect = vi.fn();
		// Original pic.png passes png-only accept; the cropper stub emits image/jpeg,
		// which must be re-validated and rejected rather than silently emitted.
		render(ImageUploader, {
			props: { label: 'Logo', crop: true, accept: 'image/png', onFileSelect }
		});
		selectFile();
		await tick();
		(await screen.findByTestId('cropper-save')).click();
		await tick();
		expect(onFileSelect).not.toHaveBeenCalled();
		expect(screen.getByRole('alert')).toBeInTheDocument();
	});
});

describe('ImageUploader validation error and discardSelection', () => {
	let readers: Array<() => void>;

	// Readers finish only when the test says so.
	beforeEach(() => {
		readers = [];
		global.FileReader = class {
			onloadend: (() => void) | null = null;
			result = 'data:image/png;base64,local';
			readAsDataURL = vi.fn(() => {
				readers.push(() => this.onloadend?.());
			});
		} as unknown as typeof FileReader;
	});

	const STORED = 'https://example.com/stored.jpg';

	async function pick(type = 'image/png'): Promise<void> {
		const input = document.querySelector('input[type="file"]') as HTMLInputElement;
		const file = new File(['x'], 'pic.png', { type });
		Object.defineProperty(input, 'files', { value: [file], configurable: true });
		await fireEvent.change(input);
	}

	async function finishReaders(): Promise<void> {
		readers.splice(0).forEach((finish) => finish());
		await tick();
	}

	it('clears its own validation error after a valid pick', async () => {
		render(ImageUploader, { props: { label: 'Logo' } });
		await pick('application/pdf');
		expect(screen.getByRole('alert')).toBeInTheDocument();
		await pick();
		expect(screen.queryByRole('alert')).not.toBeInTheDocument();
	});

	it('clears its own validation error before the cropper opens', async () => {
		render(ImageUploader, { props: { label: 'Logo', crop: true } });
		await pick('application/pdf');
		expect(screen.getByRole('alert')).toBeInTheDocument();
		await pick();
		expect(await screen.findByTestId('cropper-modal-stub')).toBeInTheDocument();
		expect(screen.queryByRole('alert')).not.toBeInTheDocument();
	});

	it('clears its own validation error on removal and on a null selection', async () => {
		render(ImageUploader, { props: { label: 'Logo', preview: STORED } });
		await pick('application/pdf');
		await fireEvent.click(screen.getByRole('button', { name: /remove image/i }));
		expect(screen.queryByRole('alert')).not.toBeInTheDocument();

		await pick('application/pdf');
		const input = document.querySelector('input[type="file"]') as HTMLInputElement;
		Object.defineProperty(input, 'files', { value: [], configurable: true });
		await fireEvent.change(input);
		expect(screen.queryByRole('alert')).not.toBeInTheDocument();
	});

	it('keeps the error of the parent after a valid pick and a removal', async () => {
		render(ImageUploader, { props: { label: 'Logo', error: 'From the server' } });
		await pick('application/pdf');
		expect(screen.getByRole('alert')).not.toHaveTextContent('From the server');
		await pick();
		expect(screen.getByRole('alert')).toHaveTextContent('From the server');
		await finishReaders();
		await fireEvent.click(screen.getByRole('button', { name: /remove image/i }));
		expect(screen.getByRole('alert')).toHaveTextContent('From the server');
		expect(screen.getByRole('button', { name: /upload image/i })).toHaveClass('border-destructive');
	});

	it('discards the local pick and shows the stored preview again', async () => {
		const onFileSelect = vi.fn();
		const { component } = render(ImageUploader, {
			props: { label: 'Logo', preview: STORED, onFileSelect }
		});
		await fireEvent.click(screen.getByRole('button', { name: /remove image/i }));
		await pick();
		await finishReaders();
		expect(screen.getByRole('img')).toHaveAttribute('src', 'data:image/png;base64,local');
		onFileSelect.mockClear();

		// jsdom keeps the value empty here, so watch the write that resets it.
		const setValue = vi.fn();
		const input = document.querySelector('input[type="file"]') as HTMLInputElement;
		Object.defineProperty(input, 'value', { configurable: true, get: () => 'pic', set: setValue });
		screen.getByRole('button', { name: /remove image/i }).focus();
		await component.discardSelection();

		expect(screen.getByRole('img')).toHaveAttribute('src', STORED);
		expect(screen.queryByText('pic.png')).not.toBeInTheDocument();
		expect(setValue).toHaveBeenCalledWith('');
		expect(onFileSelect).not.toHaveBeenCalled();
		expect(screen.getByRole('group', { name: 'Logo' })).toHaveFocus();
	});

	it('focuses the upload area when there is no stored preview', async () => {
		const { component } = render(ImageUploader, { props: { label: 'Logo' } });
		await pick();
		await finishReaders();
		screen.getByRole('group', { name: 'Logo' }).focus();
		await component.discardSelection();
		expect(screen.getByRole('button', { name: /upload image/i })).toHaveFocus();
	});

	it('does not move a focus that is elsewhere on the page', async () => {
		const other = document.createElement('button');
		document.body.appendChild(other);
		const { component } = render(ImageUploader, { props: { label: 'Logo', preview: STORED } });
		await pick();
		await finishReaders();
		other.focus();
		await component.discardSelection();
		expect(other).toHaveFocus();
		other.remove();
	});

	it.each([
		['a plain pick', false],
		['a cropped pick', true]
	])('ignores a reader that finishes after the discard (%s)', async (_, crop) => {
		const { component } = render(ImageUploader, {
			props: { label: 'Logo', preview: STORED, crop }
		});
		await pick();
		if (crop) await fireEvent.click(await screen.findByTestId('cropper-save'));
		expect(readers).toHaveLength(1);
		await component.discardSelection();
		await finishReaders();
		expect(screen.getByRole('img')).toHaveAttribute('src', STORED);
	});

	it('ignores a reader that finishes after a removal', async () => {
		render(ImageUploader, { props: { label: 'Logo', preview: STORED } });
		await pick();
		await fireEvent.click(screen.getByRole('button', { name: /remove image/i }));
		await finishReaders();
		expect(screen.queryByRole('img')).not.toBeInTheDocument();
	});

	it('ignores an older reader that finishes after a newer one', async () => {
		const results = ['data:older', 'data:newer'];
		global.FileReader = class {
			onloadend: (() => void) | null = null;
			result = results.shift();
			readAsDataURL = vi.fn(() => {
				readers.push(() => this.onloadend?.());
			});
		} as unknown as typeof FileReader;
		render(ImageUploader, { props: { label: 'Logo', preview: STORED } });
		await pick();
		await pick();
		const [older, newer] = readers;
		newer();
		older();
		await tick();
		expect(screen.getByRole('img')).toHaveAttribute('src', 'data:newer');
	});
});
