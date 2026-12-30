<script lang="ts">
	import { untrack } from 'svelte';
	import * as m from '$lib/paraglide/messages.js';
	import { AlertCircle } from '@lucide/svelte';
	import ImageUploader from '$lib/components/forms/ImageUploader.svelte';
	import { COVER_ASPECT_RATIO, LOGO_ASPECT_RATIO } from '$lib/utils/image-crop';
	import { getBackendUrl } from '$lib/config/api';
	import {
		organizationadmincoreUploadLogo,
		organizationadmincoreUploadCoverArt,
		organizationadmincoreDeleteLogo,
		organizationadmincoreDeleteCoverArt
	} from '$lib/api/generated/sdk.gen';
	import { backendMessage } from '$lib/utils/api-error-detail';
	import SectionHeader from '$lib/components/common/SectionHeader.svelte';

	interface Props {
		slug: string;
		logoPath: string | null | undefined;
		coverArtPath: string | null | undefined;
		accessToken: string | null;
		onRegisterSave?: (saveFn: () => Promise<void>) => void;
	}

	const { slug, logoPath, coverArtPath, accessToken, onRegisterSave }: Props = $props();

	// Fixed for this instance: a running save can outlive it, and the prop then reads as
	// the next organization. The parent must key this component by slug.
	const ownSlug = untrack(() => slug);

	// Image upload state
	let logoFile = $state<File | null>(null);
	let coverFile = $state<File | null>(null);
	let uploadingLogo = $state(false);
	let uploadingCover = $state(false);
	let uploadError = $state<string | null>(null);
	let lastUploadedLogoName = $state<string | null>(null);
	let lastUploadedCoverName = $state<string | null>(null);

	// Track if user wants to delete images. Set only when there is a stored image: the save
	// must not read the path props, which can belong to the next organization by then.
	let shouldDeleteLogo = $state(false);
	let shouldDeleteCover = $state(false);

	// Helper function to get full image URL
	function getImageUrl(path: string | null | undefined): string | null {
		if (!path) return null;
		return getBackendUrl(path);
	}

	// Computed full URLs for images (hide if marked for deletion)
	const logoUrl = $derived(shouldDeleteLogo ? null : getImageUrl(logoPath));
	const coverUrl = $derived(shouldDeleteCover ? null : getImageUrl(coverArtPath));

	// Upload logo
	async function uploadLogo(): Promise<void> {
		if (!logoFile || !accessToken) return;

		uploadingLogo = true;
		uploadError = null;

		try {
			const response = await organizationadmincoreUploadLogo({
				path: { slug: ownSlug },
				body: { logo: logoFile },
				headers: { Authorization: `Bearer ${accessToken}` }
			});

			if (response.error) {
				const errorMsg = backendMessage(response.error) ?? JSON.stringify(response.error);
				throw new Error(m['orgImageUploader.uploadFailedDetail']({ detail: errorMsg }));
			}

			if (!response.data) {
				throw new Error(m['orgImageUploader.uploadLogoNoData']());
			}

			window.location.reload();
		} catch (err) {
			console.error('[LOGO UPLOAD] Error:', err);
			uploadError = err instanceof Error ? err.message : m['orgImageUploader.uploadLogoFailed']();
			uploadingLogo = false;
		}
	}

	// Upload cover art
	async function uploadCover(): Promise<void> {
		if (!coverFile || !accessToken) return;

		uploadingCover = true;
		uploadError = null;

		try {
			const response = await organizationadmincoreUploadCoverArt({
				path: { slug: ownSlug },
				body: { cover_art: coverFile },
				headers: { Authorization: `Bearer ${accessToken}` }
			});

			if (response.error) {
				const errorMsg = backendMessage(response.error) ?? JSON.stringify(response.error);
				throw new Error(m['orgImageUploader.uploadFailedDetail']({ detail: errorMsg }));
			}

			if (!response.data) {
				throw new Error(m['orgImageUploader.uploadCoverNoData']());
			}

			window.location.reload();
		} catch (err) {
			console.error('[COVER UPLOAD] Error:', err);
			uploadError = err instanceof Error ? err.message : m['orgImageUploader.uploadCoverFailed']();
			uploadingCover = false;
		}
	}

	// Handle logo file selection
	function handleLogoFileSelect(file: File | null): void {
		logoFile = file;
		if (file) {
			shouldDeleteLogo = false;
		}
	}

	// Handle cover file selection
	function handleCoverFileSelect(file: File | null): void {
		coverFile = file;
		if (file) {
			shouldDeleteCover = false;
		}
	}

	// Handle logo removal
	function handleRemoveLogo(): void {
		logoFile = null;
		shouldDeleteLogo = !!logoPath;
	}

	// Handle cover removal
	function handleRemoveCover(): void {
		coverFile = null;
		shouldDeleteCover = !!coverArtPath;
	}

	/**
	 * Process image uploads and deletions.
	 * Called by the parent form on submission via registered callback.
	 */
	async function processImageChanges(): Promise<void> {
		if (!accessToken) return;

		// Upload logo if a new file was selected
		if (logoFile && logoFile.name !== lastUploadedLogoName) {
			await uploadLogo();
			lastUploadedLogoName = logoFile.name;
		}

		// Upload cover if a new file was selected
		if (coverFile && coverFile.name !== lastUploadedCoverName) {
			await uploadCover();
			lastUploadedCoverName = coverFile.name;
		}

		// Delete logo if marked for deletion
		if (shouldDeleteLogo) {
			const response = await organizationadmincoreDeleteLogo({
				path: { slug: ownSlug },
				headers: { Authorization: `Bearer ${accessToken}` }
			});
			if (response.error) {
				console.error('[LOGO] Delete failed:', response.error);
			} else {
				shouldDeleteLogo = false;
			}
		}

		// Delete cover if marked for deletion
		if (shouldDeleteCover) {
			const response = await organizationadmincoreDeleteCoverArt({
				path: { slug: ownSlug },
				headers: { Authorization: `Bearer ${accessToken}` }
			});
			if (response.error) {
				console.error('[COVER] Delete failed:', response.error);
			} else {
				shouldDeleteCover = false;
			}
		}
	}

	// Register the save function with the parent
	$effect(() => {
		onRegisterSave?.(processImageChanges);
	});
</script>

<section class="space-y-4 rounded-lg border border-border bg-card p-6 shadow-sm">
	<SectionHeader title={m['orgAdmin.settings.branding.heading']()} />

	{#if uploadError}
		<!-- Icon carries the tone, not the body text (danger-framing rule). The
		     icon's `text-destructive` is --destructive-text since #781: at worst
		     7.20:1 light / 6.05:1 dark on this bg-destructive/10 composite —
		     "at worst" because the panel reads --card or --background depending on
		     where it renders and both are audited rows in
		     scripts/audit-brand-themes.py. The FILL value it used to resolve to
		     measured ~2.7-2.95:1 here, failing even the 3:1 non-text floor. -->
		<div
			class="flex items-center gap-2 rounded-lg border border-destructive/50 bg-destructive/10 p-4 text-foreground"
			role="alert"
		>
			<AlertCircle class="h-5 w-5 shrink-0 text-destructive" aria-hidden="true" />
			<p class="text-sm font-medium">{uploadError}</p>
		</div>
	{/if}

	<!-- Logo -->
	<div>
		<ImageUploader
			value={logoFile}
			preview={logoUrl}
			label={m['orgAdmin.settings.branding.logoLabel']()}
			accept="image/*"
			maxSize={5 * 1024 * 1024}
			aspectRatio="square"
			disabled={uploadingLogo}
			crop
			cropAspectRatio={LOGO_ASPECT_RATIO}
			cropShape="rect"
			cropOutputFormat="image/png"
			onFileSelect={(file) => {
				if (file) {
					handleLogoFileSelect(file);
				} else {
					handleRemoveLogo();
				}
			}}
		/>
		<p class="mt-1 text-xs text-muted-foreground">{m['orgAdmin.settings.branding.logoHelp']()}</p>
	</div>

	<!-- Cover Art -->
	<div>
		<ImageUploader
			value={coverFile}
			preview={coverUrl}
			label={m['orgAdmin.settings.branding.coverLabel']()}
			accept="image/*"
			maxSize={10 * 1024 * 1024}
			disabled={uploadingCover}
			crop
			cropAspectRatio={COVER_ASPECT_RATIO}
			cropShape="rect"
			onFileSelect={(file) => {
				if (file) {
					handleCoverFileSelect(file);
				} else {
					handleRemoveCover();
				}
			}}
		/>
		<p class="mt-1 text-xs text-muted-foreground">
			{m['orgAdmin.settings.branding.coverHelp']()}
		</p>
	</div>
</section>
