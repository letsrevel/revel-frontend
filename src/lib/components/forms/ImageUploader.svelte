<script lang="ts">
	import { tick } from 'svelte';
	import * as m from '$lib/paraglide/messages.js';
	import { cn } from '$lib/utils/cn';
	import { Upload, X } from '@lucide/svelte';
	import ImageCropperModal from '$lib/components/common/ImageCropperModal.svelte';

	/**
	 * ImageUploader Component
	 *
	 * Drag-and-drop image uploader with preview and validation.
	 * Supports click-to-browse and mobile camera access.
	 *
	 * @example
	 * ```svelte
	 * <ImageUploader
	 *   bind:value={eventImage}
	 *   label="Event Banner"
	 *   maxSize={5 * 1024 * 1024}
	 *   error={errors.image}
	 * />
	 * ```
	 */
	interface Props {
		/** Selected file */
		value?: File | null;
		/** URL for preview (existing image) */
		preview?: string | null;
		/** Unique identifier for the input */
		id?: string;
		/** Label text displayed above the uploader */
		label?: string;
		/** Accepted file types */
		accept?: string;
		/** Maximum file size in bytes */
		maxSize?: number;
		/** Whether the field is required */
		required?: boolean;
		/** Whether the field is disabled */
		disabled?: boolean;
		/** Error message to display */
		error?: string;
		/** Additional CSS classes */
		class?: string;
		/** Aspect ratio for preview: 'square' or 'wide' (default: 'wide') */
		aspectRatio?: 'square' | 'wide';
		/** Dense layout for tight slots: smaller preview (square fills its slot, wide is 16:9 capped at 10rem) and upload area */
		compact?: boolean;
		/** Callback fired when file is selected */
		onFileSelect?: (file: File | null) => void;
		/** Route selected files through the cropper before emitting */
		crop?: boolean;
		/** Crop aspect ratio (width/height) when crop is enabled */
		cropAspectRatio?: number;
		/** Crop shape when crop is enabled */
		cropShape?: 'rect' | 'round';
		/** Output format for cropped images */
		cropOutputFormat?: 'image/jpeg' | 'image/png';
	}

	let {
		value = $bindable(null),
		preview = null,
		id,
		label,
		accept = 'image/jpeg,image/png,image/webp',
		maxSize = 5 * 1024 * 1024, // 5MB default
		required = false,
		disabled = false,
		error,
		class: className,
		aspectRatio = 'wide',
		compact = false,
		onFileSelect,
		crop = false,
		cropAspectRatio = 1,
		cropShape = 'rect',
		cropOutputFormat = 'image/jpeg'
	}: Props = $props();

	// Generate unique ID if not provided
	const inputId = $derived(id || `image-${Math.random().toString(36).substr(2, 9)}`);

	// Drag state
	let isDragging = $state(false);

	// Track if user has explicitly removed the preview
	let previewRemoved = $state(false);

	// Track preview URL from file selection
	let selectedFilePreview = $state<string | null>(null);

	// Cropper state (only used when `crop` is true)
	let showCropper = $state(false);
	let fileToCrop = $state<File | null>(null);

	// File input reference
	let fileInput: HTMLInputElement;

	let previewContainer = $state<HTMLDivElement>();
	let uploadArea = $state<HTMLDivElement>();

	// This component's own validation error. The `error` prop belongs to the parent.
	let validationError = $state<string | null>(null);
	const shownError = $derived(validationError ?? error);

	// Bumped to make a FileReader that is still running stale.
	let readToken = 0;

	// Computed preview URL: selected file preview, or existing preview if not removed
	const previewUrl = $derived(selectedFilePreview || (!previewRemoved && preview) || null);

	// Format file size for display
	function formatFileSize(bytes: number): string {
		if (bytes === 0) return '0 Bytes';
		const k = 1024;
		const sizes = ['Bytes', 'KB', 'MB'];
		const i = Math.floor(Math.log(bytes) / Math.log(k));
		return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
	}

	// Validate file
	function validateFile(file: File): string | null {
		// Check file type
		const acceptedTypes = accept.split(',').map((type) => type.trim());
		const isValid = acceptedTypes.some((type) => {
			if (type.endsWith('/*')) {
				// Handle wildcard types like "image/*"
				const prefix = type.slice(0, -2);
				return file.type.startsWith(prefix);
			}
			// Handle specific types like "image/png"
			return file.type === type;
		});

		if (!isValid) {
			return m['imageUploader.error_invalidFileType']({ accept });
		}

		// Check file size
		if (maxSize && file.size > maxSize) {
			return m['imageUploader.error_fileTooLarge']({ maxSize: formatFileSize(maxSize) });
		}

		return null;
	}

	// Read a file into the local preview, unless a later action replaced it.
	function readPreview(file: File, onShown?: () => Promise<void>): void {
		const token = ++readToken;
		const reader = new FileReader();
		reader.onloadend = () => {
			if (token !== readToken) return;
			selectedFilePreview = reader.result as string;
			void onShown?.();
		};
		reader.readAsDataURL(file);
	}

	// Handle file selection
	function handleFileSelect(file: File | null): void {
		if (!file) {
			readToken++;
			validationError = null;
			value = null;
			selectedFilePreview = null;
			previewRemoved = false;
			onFileSelect?.(null);
			return;
		}

		// Validate file
		const problem = validateFile(file);
		if (problem) {
			validationError = problem;
			return;
		}
		validationError = null;

		if (crop) {
			fileToCrop = file;
			showCropper = true;
			return;
		}

		value = file;
		previewRemoved = false;
		onFileSelect?.(file);
		readPreview(file);
	}

	function handleCropSave(blob: Blob) {
		const original = fileToCrop;
		showCropper = false;
		fileToCrop = null;
		const ext = outputFormatExt(blob.type);
		const baseName = original?.name?.replace(/\.[^.]+$/, '') ?? 'image';
		const cropped = new File([blob], `${baseName}-cropped.${ext}`, { type: blob.type });

		// Re-validate: cropping transcodes the file, so its MIME type and size can
		// differ from the original that passed validation before the cropper opened.
		const problem = validateFile(cropped);
		if (problem) {
			validationError = problem;
			if (fileInput) fileInput.value = '';
			return;
		}

		value = cropped;
		previewRemoved = false;
		onFileSelect?.(cropped);

		readPreview(cropped, async () => {
			// The preview replaces the upload area that opened the cropper. Focus the
			// preview, not its remove button: a second Enter must not delete the image.
			await tick();
			previewContainer?.focus();
		});
	}

	function handleCropCancel() {
		showCropper = false;
		fileToCrop = null;
		if (fileInput) fileInput.value = '';
	}

	function outputFormatExt(mime: string): string {
		if (mime === 'image/jpeg') return 'jpg';
		if (mime === 'image/png') return 'png';
		if (mime === 'image/webp') return 'webp';
		return mime.split('/')[1] ?? 'img';
	}

	// Handle input change
	function handleInputChange(event: Event): void {
		const target = event.target as HTMLInputElement;
		const file = target.files?.[0] || null;
		handleFileSelect(file);
	}

	// Handle drag events
	function handleDragEnter(event: DragEvent): void {
		event.preventDefault();
		if (!disabled) {
			isDragging = true;
		}
	}

	function handleDragLeave(event: DragEvent): void {
		event.preventDefault();
		isDragging = false;
	}

	function handleDragOver(event: DragEvent): void {
		event.preventDefault();
	}

	function handleDrop(event: DragEvent): void {
		event.preventDefault();
		isDragging = false;

		if (disabled) return;

		const file = event.dataTransfer?.files?.[0] || null;
		handleFileSelect(file);
	}

	/**
	 * Drop a picked file that the parent could not use, and show the stored `preview`
	 * again. Does not call `onFileSelect`.
	 */
	export async function discardSelection(): Promise<void> {
		const active = document.activeElement;
		const moveFocus = active === document.body || !!previewContainer?.contains(active);

		readToken++;
		value = null;
		selectedFilePreview = null;
		previewRemoved = false;
		if (fileInput) fileInput.value = '';

		if (!moveFocus) return;
		await tick();
		const target = previewContainer?.isConnected ? previewContainer : uploadArea;
		target?.focus();
	}

	// Remove selected image
	function removeImage(): void {
		readToken++;
		validationError = null;
		value = null;
		selectedFilePreview = null;
		previewRemoved = true;
		if (fileInput) {
			fileInput.value = '';
		}
		onFileSelect?.(null);
	}

	// Open file browser
	function openFileBrowser(): void {
		if (!disabled) {
			fileInput?.click();
		}
	}

	// Handle keyboard interaction
	function handleKeydown(event: KeyboardEvent): void {
		if (event.key === 'Enter' || event.key === ' ') {
			event.preventDefault();
			openFileBrowser();
		}
	}
</script>

<div class={cn('space-y-2', className)}>
	{#if label}
		<label for={inputId} class="block text-sm font-medium text-foreground">
			{label}
			{#if required}
				<span class="text-destructive" aria-label={m['imageUploader.required']()}>*</span>
			{/if}
		</label>
	{/if}

	{#if previewUrl}
		<!-- Image Preview -->
		<div
			bind:this={previewContainer}
			role="group"
			aria-label={label ?? m['imageUploader.preview']()}
			tabindex="-1"
			class={cn(
				'relative overflow-hidden rounded-lg border-2 border-input',
				'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2',
				!compact && 'mx-auto',
				aspectRatio === 'square' && 'aspect-square',
				aspectRatio === 'square' && !compact && 'max-w-xs',
				aspectRatio === 'square' && compact && 'w-full max-w-32',
				aspectRatio === 'wide' && !compact && 'max-w-2xl',
				aspectRatio === 'wide' && compact && 'aspect-video max-h-40 w-full'
			)}
		>
			<img
				src={previewUrl}
				alt={m['imageUploader.preview']()}
				class={cn('h-full w-full object-cover', aspectRatio === 'wide' && !compact && 'h-48')}
			/>

			{#if !disabled}
				<button
					type="button"
					onclick={removeImage}
					class="absolute right-2 top-2 rounded-full bg-destructive p-2 text-white shadow-lg transition-colors hover:bg-destructive/90 focus:outline-none focus:ring-2 focus:ring-destructive focus:ring-offset-2"
					aria-label={m['imageUploader.removeImage']()}
				>
					<X class="h-4 w-4" aria-hidden="true" />
				</button>
			{/if}

			{#if value}
				<div class="absolute bottom-0 left-0 right-0 bg-black/70 p-2 text-xs text-white">
					<p class="truncate">{value.name}</p>
					<p class="text-white/80">{formatFileSize(value.size)}</p>
				</div>
			{/if}
		</div>
	{:else}
		<!-- Upload Area -->
		<div
			bind:this={uploadArea}
			role="button"
			tabindex={disabled ? -1 : 0}
			onclick={openFileBrowser}
			onkeydown={handleKeydown}
			ondragenter={handleDragEnter}
			ondragleave={handleDragLeave}
			ondragover={handleDragOver}
			ondrop={handleDrop}
			aria-label={m['imageUploader.uploadImage']()}
			aria-describedby={shownError ? `${inputId}-error` : `${inputId}-hint`}
			class={cn(
				'flex cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed transition-colors',
				compact ? 'p-3 text-center' : 'p-8',
				'hover:border-primary hover:bg-muted/50',
				'focus:outline-none focus:ring-2 focus:ring-primary focus:ring-offset-2',
				isDragging && 'border-primary bg-primary/5',
				shownError ? 'border-destructive' : 'border-input',
				disabled && 'cursor-not-allowed opacity-50 hover:border-input hover:bg-transparent'
			)}
		>
			<Upload
				class={cn(
					compact ? 'mb-2 h-6 w-6' : 'mb-4 h-12 w-12',
					isDragging ? 'text-primary' : 'text-muted-foreground'
				)}
				aria-hidden="true"
			/>

			<p class="mb-1 text-sm font-medium text-foreground">
				{#if isDragging}
					{m['imageUploader.dropImageHere']()}
				{:else}
					{m['imageUploader.clickToUpload']()}
				{/if}
			</p>

			<p id="{inputId}-hint" class="text-xs text-muted-foreground">
				{accept
					.split(',')
					.map((type) => type.split('/')[1].toUpperCase())
					.join(', ')}
				{m['imageUploader.upTo']({ maxSize: formatFileSize(maxSize) })}
			</p>
		</div>
	{/if}

	<!-- Hidden file input -->
	<input
		bind:this={fileInput}
		type="file"
		{id}
		name={inputId}
		{accept}
		{required}
		{disabled}
		onchange={handleInputChange}
		aria-invalid={!!shownError}
		class="sr-only"
	/>

	{#if shownError}
		<p id="{inputId}-error" class="text-sm text-destructive" role="alert">
			{shownError}
		</p>
	{/if}
</div>

{#if showCropper && fileToCrop}
	<ImageCropperModal
		file={fileToCrop}
		aspectRatio={cropAspectRatio}
		shape={cropShape}
		outputFormat={cropOutputFormat}
		onSave={handleCropSave}
		onCancel={handleCropCancel}
	/>
{/if}
