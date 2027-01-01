<script lang="ts">
	import { onMount, onDestroy } from 'svelte';
	import Cropper from 'svelte-easy-crop';
	import { Dialog } from 'bits-ui';
	import { clampCropPosition, computeCropOutputSize, type CropPixels } from '$lib/utils/image-crop';
	import { X, ZoomIn, ZoomOut, Check, Loader2 } from '@lucide/svelte';
	import * as m from '$lib/paraglide/messages.js';

	/**
	 * ImageCropperModal Component
	 *
	 * A modal dialog for cropping images before upload.
	 * Supports HEIC/HEIF conversion for iPhone photos.
	 *
	 * @example
	 * ```svelte
	 * <ImageCropperModal
	 *   file={selectedFile}
	 *   aspectRatio={1}
	 *   shape="round"
	 *   onSave={(blob) => uploadImage(blob)}
	 *   onCancel={() => showModal = false}
	 * />
	 * ```
	 */
	interface Props {
		/** The image file to crop */
		file: File;
		/** Aspect ratio (width/height). Default 1 = square */
		aspectRatio?: number;
		/** Crop shape: 'rect' or 'round' */
		shape?: 'rect' | 'round';
		/** Output image quality (0-1). Default 0.9 */
		quality?: number;
		/** Output format. Default 'image/jpeg' */
		outputFormat?: 'image/jpeg' | 'image/png';
		/** Maximum output dimension (width or height). Default 1200 */
		maxOutputSize?: number;
		/** Callback when user saves the cropped image */
		onSave: (blob: Blob) => void;
		/** Callback when user cancels */
		onCancel: () => void;
	}

	const {
		file,
		aspectRatio = 1,
		shape = 'rect',
		quality = 0.9,
		outputFormat = 'image/jpeg',
		maxOutputSize = 1200,
		onSave,
		onCancel
	}: Props = $props();

	let isLoading = $state(true);
	let isProcessing = $state(false);
	let error = $state<string | null>(null);
	let imageUrl = $state<string | null>(null);
	let originalImage = $state<HTMLImageElement | null>(null);

	// svelte-easy-crop reactive state
	let crop = $state({ x: 0, y: 0 });
	let zoom = $state(1);
	// Latest crop rectangle in source-image pixels, from oncropcomplete
	let croppedPixels = $state<CropPixels | null>(null);

	// Check if file is HEIC/HEIF
	function isHeicFile(f: File): boolean {
		const type = f.type.toLowerCase();
		const name = f.name.toLowerCase();
		return (
			type === 'image/heic' ||
			type === 'image/heif' ||
			name.endsWith('.heic') ||
			name.endsWith('.heif')
		);
	}

	// Convert HEIC to JPEG
	async function convertHeicToJpeg(f: File): Promise<Blob> {
		const heic2any = (await import('heic2any')).default;
		const result = await heic2any({
			blob: f,
			toType: 'image/jpeg',
			quality: 0.92
		});
		// heic2any can return array for multi-image HEIC, we take first
		return Array.isArray(result) ? result[0] : result;
	}

	// Set on unmount: a slow HEIC conversion can finish after the cropper closed.
	let isDestroyed = false;

	// Load image and prepare for cropping
	async function loadImage() {
		isLoading = true;
		error = null;

		try {
			let imageBlob: Blob = file;

			// Convert HEIC if needed
			if (isHeicFile(file)) {
				imageBlob = await convertHeicToJpeg(file);
				// The cleanup has already run, so a URL created now would never be released.
				if (isDestroyed) return;
			}

			// Create object URL for display
			imageUrl = URL.createObjectURL(imageBlob);

			// Load image to get dimensions
			const img = new Image();
			img.src = imageUrl;
			await new Promise<void>((resolve, reject) => {
				img.onload = () => resolve();
				img.onerror = () => reject(new Error('Failed to load image'));
			});
			originalImage = img;
		} catch (err) {
			console.error('Failed to load image:', err);
			error = m['imageCropper.loadError']();
		} finally {
			isLoading = false;
		}
	}

	// Apply crop using the pixel rectangle reported by svelte-easy-crop
	async function applyCrop(): Promise<Blob> {
		if (!originalImage || !croppedPixels) {
			throw new Error('Image not loaded');
		}

		const img = originalImage;
		const pixels = croppedPixels;
		const { width: outputWidth, height: outputHeight } = computeCropOutputSize(
			pixels,
			maxOutputSize
		);

		const canvas = document.createElement('canvas');
		canvas.width = outputWidth;
		canvas.height = outputHeight;
		const ctx = canvas.getContext('2d');
		if (!ctx) throw new Error('Could not get canvas context');

		// Draw the selected source region into the full output canvas
		ctx.drawImage(
			img,
			pixels.x,
			pixels.y,
			pixels.width,
			pixels.height,
			0,
			0,
			outputWidth,
			outputHeight
		);

		// Apply circular mask if shape is round
		if (shape === 'round') {
			ctx.globalCompositeOperation = 'destination-in';
			ctx.beginPath();
			ctx.arc(
				outputWidth / 2,
				outputHeight / 2,
				Math.min(outputWidth, outputHeight) / 2,
				0,
				Math.PI * 2
			);
			ctx.fill();
		}

		// JPEG has no alpha channel, so flatten transparency (also the corners of the
		// round mask) onto white. PNG output keeps the canvas transparent.
		if (outputFormat === 'image/jpeg') {
			ctx.globalCompositeOperation = 'destination-over';
			ctx.fillStyle = '#ffffff';
			ctx.fillRect(0, 0, outputWidth, outputHeight);
		}

		return new Promise((resolve, reject) => {
			canvas.toBlob(
				(blob) => {
					if (blob) resolve(blob);
					else reject(new Error('Failed to create blob'));
				},
				outputFormat,
				quality
			);
		});
	}

	// Handle save button
	async function handleSave() {
		isProcessing = true;
		error = null;

		try {
			const blob = await applyCrop();
			onSave(blob);
		} catch (err) {
			console.error('Failed to crop image:', err);
			error = m['imageCropper.cropError']();
		} finally {
			isProcessing = false;
		}
	}

	// svelte-easy-crop reports the crop rectangle (percent + pixels) on every change
	function handleCropComplete(event: { pixels: CropPixels }) {
		croppedPixels = event.pixels;
		keepImageOverFrame();
	}

	let cropArea = $state<HTMLDivElement>();

	// After a slider zoom-out or a resize, svelte-easy-crop clamps the rectangle it
	// reports but not the image it draws, so move the image too (#1665).
	function keepImageOverFrame(): void {
		const image = cropArea?.querySelector<HTMLImageElement>('.svelte-easy-crop-image');
		const frame = cropArea?.querySelector<HTMLElement>('[data-testid="cropper"]');
		if (!image || !frame) return;
		const next = clampCropPosition(
			crop,
			{ width: image.offsetWidth, height: image.offsetHeight },
			{ width: parseFloat(frame.style.width), height: parseFloat(frame.style.height) },
			zoom
		);
		if (next.x !== crop.x || next.y !== crop.y) crop = next;
	}

	// Zoom controls
	// At zoom 1 the image fills the crop frame. Below that, the saved crop is not
	// what the frame shows (#1665).
	const MIN_ZOOM = 1;
	const MAX_ZOOM = 5;

	// Forces the Cropper to remount on reset so it re-emits a fresh crop
	// rectangle (svelte-easy-crop only re-emits on load/drag/zoom-change, not on
	// an external crop reset — without this, Save could use the pre-reset region).
	let cropperKey = $state(0);

	// Reset crop
	function resetCrop() {
		crop = { x: 0, y: 0 };
		zoom = 1;
		croppedPixels = null;
		cropperKey += 1;
	}

	// Load image on mount
	onMount(() => {
		loadImage();
	});

	// Cleanup on unmount
	onDestroy(() => {
		isDestroyed = true;
		if (imageUrl) {
			URL.revokeObjectURL(imageUrl);
		}
	});
</script>

<!--
	A nested dialog, not an in-place `fixed` overlay (#1653): the portal keeps it on
	the screen when the uploader sits in a transformed, scrolled dialog, and bits-ui
	gives it the focus trap and Escape of the top layer only.
-->
<Dialog.Root open onOpenChange={(isOpen) => !isOpen && onCancel()}>
	<Dialog.Portal>
		<Dialog.Content
			class="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
			aria-modal="true"
			interactOutsideBehavior="ignore"
			escapeKeydownBehavior={isProcessing ? 'ignore' : 'close'}
		>
			<!-- Modal content -->
			<div class="flex max-h-[90vh] w-full max-w-lg flex-col rounded-lg bg-background shadow-xl">
				<!-- Header -->
				<div class="flex items-center justify-between border-b px-4 py-3">
					<Dialog.Title id="cropper-title" level={2} class="text-lg font-semibold">
						{m['imageCropper.title']()}
					</Dialog.Title>
					<button
						type="button"
						onclick={onCancel}
						disabled={isProcessing}
						class="rounded-md p-1 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:cursor-not-allowed disabled:opacity-50"
						aria-label={m['imageCropper.cancel']()}
					>
						<X class="h-5 w-5" />
					</button>
				</div>

				<!-- Crop area -->
				<div class="relative flex-1 overflow-hidden">
					{#if isLoading}
						<div class="flex h-80 items-center justify-center">
							<Loader2 class="h-8 w-8 animate-spin text-muted-foreground" />
							<span class="ml-2 text-muted-foreground">{m['imageCropper.loading']()}</span>
						</div>
					{:else if error}
						<div class="flex h-80 flex-col items-center justify-center text-destructive">
							<p>{error}</p>
							<button
								type="button"
								onclick={onCancel}
								class="mt-4 rounded-md bg-muted px-4 py-2 text-sm"
							>
								{m['imageCropper.cancel']()}
							</button>
						</div>
					{:else if imageUrl}
						<div bind:this={cropArea} class="relative h-80">
							{#key cropperKey}
								<Cropper
									image={imageUrl}
									bind:crop
									bind:zoom
									aspect={aspectRatio}
									cropShape={shape}
									minZoom={MIN_ZOOM}
									maxZoom={MAX_ZOOM}
									showGrid={true}
									oncropcomplete={handleCropComplete}
								/>
							{/key}
						</div>
					{/if}
				</div>

				<!-- Controls -->
				{#if !isLoading && !error}
					<div class="flex items-center justify-between border-t px-4 py-3">
						<!-- Zoom slider -->
						<div class="flex flex-1 items-center gap-2">
							<ZoomOut class="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
							<input
								type="range"
								min={MIN_ZOOM}
								max={MAX_ZOOM}
								step="0.01"
								bind:value={zoom}
								aria-label={m['imageCropper.zoom']()}
								class="h-2 flex-1 cursor-pointer accent-primary"
							/>
							<ZoomIn class="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
						</div>

						<!-- Reset -->
						<button
							type="button"
							onclick={resetCrop}
							class="rounded-md px-3 py-1 text-sm text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
						>
							{m['imageCropper.reset']()}
						</button>
					</div>
				{/if}

				<!-- Footer -->
				<div class="flex items-center justify-end gap-3 border-t px-4 py-3">
					<button
						type="button"
						onclick={onCancel}
						disabled={isProcessing}
						class="rounded-md border border-input bg-background px-4 py-2 text-sm font-medium transition-colors hover:bg-accent hover:text-accent-foreground disabled:cursor-not-allowed disabled:opacity-50"
					>
						{m['imageCropper.cancel']()}
					</button>
					<button
						type="button"
						onclick={handleSave}
						disabled={isLoading || isProcessing || !!error || !croppedPixels}
						class="inline-flex items-center gap-2 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50"
					>
						{#if isProcessing}
							<Loader2 class="h-4 w-4 animate-spin" />
							<span>{m['imageCropper.processing']()}</span>
						{:else}
							<Check class="h-4 w-4" />
							<span>{m['imageCropper.save']()}</span>
						{/if}
					</button>
				</div>
			</div>
		</Dialog.Content>
	</Dialog.Portal>
</Dialog.Root>
