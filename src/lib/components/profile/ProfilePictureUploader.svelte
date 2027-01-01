<script lang="ts">
	import { tick } from 'svelte';
	import * as m from '$lib/paraglide/messages.js';
	import { cn } from '$lib/utils/cn';
	import { accountUploadProfilePicture, accountDeleteProfilePicture } from '$lib/api/generated';
	import type { RevelUserSchema } from '$lib/api/generated/types.gen';
	import { backendMessage } from '$lib/utils/api-error-detail';
	import UserAvatar from '$lib/components/common/UserAvatar.svelte';
	import ImageCropperModal from '$lib/components/common/ImageCropperModal.svelte';
	import { Upload, Trash2, Loader2 } from '@lucide/svelte';
	import { toast } from 'svelte-sonner';

	/**
	 * ProfilePictureUploader Component
	 *
	 * Allows users to upload, preview, and delete their profile picture.
	 * Uploads are sent immediately to the server.
	 *
	 * @example
	 * ```svelte
	 * <ProfilePictureUploader
	 *   currentPictureUrl={user.profile_picture_url}
	 *   displayName={user.display_name}
	 *   firstName={user.first_name}
	 *   lastName={user.last_name}
	 *   accessToken={accessToken}
	 *   onUpdate={(newUrl) => user.profile_picture_url = newUrl}
	 * />
	 * ```
	 */
	interface Props {
		/** Current profile picture URL (null if none) */
		currentPictureUrl: string | null;
		/** User's display name (for avatar fallback) */
		displayName: string;
		/** User's first name (for avatar initials) */
		firstName?: string;
		/** User's last name (for avatar initials) */
		lastName?: string;
		/** Access token for API calls */
		accessToken: string;
		/** Callback when profile picture is updated */
		onUpdate?: (newUrl: string | null, userData?: RevelUserSchema) => void;
		/** Id of an element that describes the upload control (extra hint text) */
		describedBy?: string;
		/** Additional CSS classes */
		class?: string;
	}

	const {
		currentPictureUrl,
		displayName,
		firstName = '',
		lastName = '',
		accessToken,
		onUpdate,
		describedBy,
		class: className
	}: Props = $props();

	let isUploading = $state(false);
	let isDeleting = $state(false);
	let showDeleteConfirm = $state(false);
	let showCropper = $state(false);
	let selectedFile = $state<File | null>(null);
	let fileInput = $state<HTMLInputElement>();
	let error = $state<string | null>(null);
	let uploadButton = $state<HTMLButtonElement>();

	// Keep the format/size hint in the description, then append the caller's extra hint.
	const FORMAT_HINT_ID = 'profile-picture-format-hint';
	const describedByIds = $derived(
		describedBy ? `${FORMAT_HINT_ID} ${describedBy}` : FORMAT_HINT_ID
	);

	// Maximum file size (10MB)
	const MAX_FILE_SIZE = 10 * 1024 * 1024;
	const ACCEPTED_TYPES = [
		'image/jpeg',
		'image/png',
		'image/gif',
		'image/webp',
		'image/heic',
		'image/heif'
	];
	// Note: Some browsers don't recognize heic/heif mime types, so we also check by extension
	const ACCEPTED_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.gif', '.webp', '.heic', '.heif'];

	function formatFileSize(bytes: number): string {
		if (bytes === 0) return '0 Bytes';
		const k = 1024;
		const sizes = ['Bytes', 'KB', 'MB'];
		const i = Math.floor(Math.log(bytes) / Math.log(k));
		return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
	}

	function validateFile(file: File): string | null {
		// Check by mime type OR by extension (HEIC files may have empty/wrong mime type on some browsers)
		const hasValidType = ACCEPTED_TYPES.includes(file.type);
		const hasValidExtension = ACCEPTED_EXTENSIONS.some((ext) =>
			file.name.toLowerCase().endsWith(ext)
		);

		if (!hasValidType && !hasValidExtension) {
			return m['profilePage.profilePicture_invalidFormat']();
		}
		if (file.size > MAX_FILE_SIZE) {
			return m['profilePage.profilePicture_tooLarge']({ size: formatFileSize(MAX_FILE_SIZE) });
		}
		return null;
	}

	function handleFileSelect(event: Event) {
		const target = event.target as HTMLInputElement;
		const file = target.files?.[0];
		if (!file) return;

		error = null;
		const validationError = validateFile(file);
		if (validationError) {
			error = validationError;
			// Reset file input
			if (fileInput) {
				fileInput.value = '';
			}
			return;
		}

		// Show cropper modal
		selectedFile = file;
		showCropper = true;

		// Reset file input
		if (fileInput) {
			fileInput.value = '';
		}
	}

	function handleCropperCancel() {
		showCropper = false;
		selectedFile = null;
	}

	function showError(message: string) {
		error = message;
		toast.error(message);
	}

	async function handleCropperSave(blob: Blob) {
		showCropper = false;
		selectedFile = null;

		// Convert blob to File for the API
		const file = new File([blob], 'profile-picture.jpg', { type: 'image/jpeg' });

		isUploading = true;
		try {
			const response = await accountUploadProfilePicture({
				headers: {
					Authorization: `Bearer ${accessToken}`
				},
				body: {
					profile_picture: file
				}
			});

			// The client returns refusals as `error`; it does not throw them.
			if (response.error || !response.data) {
				showError(backendMessage(response.error) ?? m['profilePage.profilePicture_uploadError']());
				return;
			}

			const newUrl = response.data.profile_picture_url ?? null;
			onUpdate?.(newUrl, response.data);
			toast.success(m['profilePage.profilePicture_uploadSuccess']());
		} catch (err) {
			console.error('Failed to upload profile picture:', err);
			showError(m['profilePage.profilePicture_uploadError']());
		} finally {
			isUploading = false;
			// The button was disabled during the upload, so the browser dropped the focus.
			await tick();
			if (document.activeElement === document.body) uploadButton?.focus({ preventScroll: true });
		}
	}

	async function handleDelete() {
		if (!showDeleteConfirm) {
			showDeleteConfirm = true;
			return;
		}

		isDeleting = true;
		error = null;
		try {
			const response = await accountDeleteProfilePicture({
				headers: {
					Authorization: `Bearer ${accessToken}`
				}
			});

			// A successful delete is a 204 with no data, so check only `error`.
			if (response.error) {
				showError(backendMessage(response.error) ?? m['profilePage.profilePicture_deleteError']());
				return;
			}

			onUpdate?.(null);
			toast.success(m['profilePage.profilePicture_deleteSuccess']());
		} catch (err) {
			console.error('Failed to delete profile picture:', err);
			showError(m['profilePage.profilePicture_deleteError']());
		} finally {
			isDeleting = false;
			showDeleteConfirm = false;
		}
	}

	function cancelDelete() {
		showDeleteConfirm = false;
	}

	function triggerFileInput() {
		fileInput?.click();
	}
</script>

<div class={cn('space-y-4', className)}>
	<span class="block text-sm font-medium text-foreground" id="profile-picture-label">
		{m['profilePage.profilePicture_label']()}
	</span>

	<div class="flex items-center gap-6">
		<!-- Avatar Preview -->
		<UserAvatar
			profilePictureUrl={currentPictureUrl}
			{displayName}
			{firstName}
			{lastName}
			size="xl"
		/>

		<!-- Actions -->
		<div class="flex flex-col gap-2">
			<!-- Upload Button -->
			<button
				bind:this={uploadButton}
				type="button"
				onclick={triggerFileInput}
				disabled={isUploading || isDeleting}
				aria-describedby={describedByIds}
				class="inline-flex items-center gap-2 rounded-md border border-input bg-background px-4 py-2 text-sm font-medium transition-colors hover:bg-accent hover:text-accent-foreground focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
			>
				{#if isUploading}
					<Loader2 class="h-4 w-4 animate-spin" aria-hidden="true" />
					<span>{m['profilePage.profilePicture_uploading']()}</span>
				{:else}
					<Upload class="h-4 w-4" aria-hidden="true" />
					<span>{m['profilePage.profilePicture_upload']()}</span>
				{/if}
			</button>

			<!-- Delete Button (only show if there's a picture) -->
			{#if currentPictureUrl}
				{#if showDeleteConfirm}
					<div class="flex gap-2">
						<button
							type="button"
							onclick={handleDelete}
							disabled={isDeleting}
							class="inline-flex items-center gap-2 rounded-md bg-destructive px-3 py-2 text-sm font-medium text-destructive-foreground transition-colors hover:bg-destructive/90 focus:outline-none focus:ring-2 focus:ring-destructive focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
						>
							{#if isDeleting}
								<Loader2 class="h-4 w-4 animate-spin" aria-hidden="true" />
								<span>{m['profilePage.profilePicture_deleting']()}</span>
							{:else}
								<span>{m['profilePage.profilePicture_confirm']()}</span>
							{/if}
						</button>
						<button
							type="button"
							onclick={cancelDelete}
							disabled={isDeleting}
							class="rounded-md border border-input bg-background px-3 py-2 text-sm font-medium transition-colors hover:bg-accent hover:text-accent-foreground focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
						>
							{m['profilePage.profilePicture_cancel']()}
						</button>
					</div>
				{:else}
					<button
						type="button"
						onclick={handleDelete}
						disabled={isUploading || isDeleting}
						class="inline-flex items-center gap-2 rounded-md border border-destructive px-4 py-2 text-sm font-medium text-destructive transition-colors hover:bg-destructive/10 focus:outline-none focus:ring-2 focus:ring-destructive focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
					>
						<Trash2 class="h-4 w-4" aria-hidden="true" />
						<span>{m['profilePage.profilePicture_remove']()}</span>
					</button>
				{/if}
			{/if}

			<!-- File size hint -->
			<p id={FORMAT_HINT_ID} class="text-xs text-muted-foreground">
				{m['profilePage.profilePicture_hint']()}
			</p>
		</div>
	</div>

	<!-- Hidden file input -->
	<input
		bind:this={fileInput}
		type="file"
		id="profile-picture-input"
		accept={[...ACCEPTED_TYPES, '.heic', '.heif'].join(',')}
		onchange={handleFileSelect}
		class="sr-only"
		aria-labelledby="profile-picture-label"
		aria-describedby={describedByIds}
	/>

	<!-- Image Cropper Modal -->
	{#if showCropper && selectedFile}
		<ImageCropperModal
			file={selectedFile}
			aspectRatio={1}
			shape="round"
			onSave={handleCropperSave}
			onCancel={handleCropperCancel}
		/>
	{/if}

	<!-- Error message -->
	{#if error}
		<p class="text-sm text-destructive" role="alert">
			{error}
		</p>
	{/if}
</div>
