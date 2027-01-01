<script lang="ts">
	import { onDestroy, untrack } from 'svelte';
	import { toast } from 'svelte-sonner';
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
		orgName: string;
		logoPath: string | null | undefined;
		coverArtPath: string | null | undefined;
		accessToken: string | null;
		/** The save resolves to true when every pending change is stored. It never rejects. */
		onRegisterSave?: (saveFn: () => Promise<boolean>) => void;
	}

	const { slug, orgName, logoPath, coverArtPath, accessToken, onRegisterSave }: Props = $props();

	// Fixed for this instance: a running save can outlive it, and the prop then reads as
	// the next organization. The parent must key this component by slug.
	const ownSlug = untrack(() => slug);
	const ownName = untrack(() => orgName);

	let destroyed = false;
	onDestroy(() => (destroyed = true));

	// Image upload state
	let logoFile = $state<File | null>(null);
	let coverFile = $state<File | null>(null);
	// Locks both fields: a file picked after its step would not be in this save.
	let saving = $state(false);
	let errors = $state<string[]>([]);

	// What the server has. A save changes it before (or without) a reload of the page data.
	let storedLogo = $derived(logoPath);
	let storedCover = $derived(coverArtPath);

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
	const logoUrl = $derived(shouldDeleteLogo ? null : getImageUrl(storedLogo));
	const coverUrl = $derived(shouldDeleteCover ? null : getImageUrl(storedCover));

	// A save can outlive this component. Then only the toast can tell, so it names the org.
	function fail(text: string, refusal?: unknown): false {
		const detail = backendMessage(refusal);
		const message = detail ? `${text} - ${detail}` : text;
		errors.push(message);
		if (destroyed) toast.error(message, { description: ownName });
		else toast.error(message);
		return false;
	}

	async function uploadLogo(file: File, token: string): Promise<boolean> {
		try {
			const response = await organizationadmincoreUploadLogo({
				path: { slug: ownSlug },
				body: { logo: file },
				headers: { Authorization: `Bearer ${token}` }
			});

			if (response.error) {
				console.error('[LOGO UPLOAD] Error:', response.error);
				return fail(m['orgImageUploader.uploadLogoFailed'](), response.error);
			}
			if (!response.data) return fail(m['orgImageUploader.uploadLogoNoData']());

			storedLogo = response.data.logo;
			// The user can pick another file while the upload runs: keep that one.
			if (logoFile === file) logoFile = null;
			return true;
		} catch (err) {
			console.error('[LOGO UPLOAD] Error:', err);
			return fail(m['orgImageUploader.uploadLogoFailed']());
		}
	}

	async function uploadCover(file: File, token: string): Promise<boolean> {
		try {
			const response = await organizationadmincoreUploadCoverArt({
				path: { slug: ownSlug },
				body: { cover_art: file },
				headers: { Authorization: `Bearer ${token}` }
			});

			if (response.error) {
				console.error('[COVER UPLOAD] Error:', response.error);
				return fail(m['orgImageUploader.uploadCoverFailed'](), response.error);
			}
			if (!response.data) return fail(m['orgImageUploader.uploadCoverNoData']());

			storedCover = response.data.cover_art;
			if (coverFile === file) coverFile = null;
			return true;
		} catch (err) {
			console.error('[COVER UPLOAD] Error:', err);
			return fail(m['orgImageUploader.uploadCoverFailed']());
		}
	}

	async function deleteImage(
		request: typeof organizationadmincoreDeleteLogo | typeof organizationadmincoreDeleteCoverArt,
		token: string,
		failedMessage: string
	): Promise<boolean> {
		try {
			const response = await request({
				path: { slug: ownSlug },
				headers: { Authorization: `Bearer ${token}` }
			});
			if (!response.error) return true;
			console.error('[IMAGE DELETE] Failed:', response.error);
			return fail(failedMessage, response.error);
		} catch (err) {
			console.error('[IMAGE DELETE] Failed:', err);
			return fail(failedMessage);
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
		shouldDeleteLogo = !!storedLogo;
	}

	// Handle cover removal
	function handleRemoveCover(): void {
		coverFile = null;
		shouldDeleteCover = !!storedCover;
	}

	/**
	 * Process image uploads and deletions.
	 * Called by the parent form on submission via registered callback.
	 * A refused change stays pending, so the next save tries it again.
	 */
	async function processImageChanges(): Promise<boolean> {
		errors = [];
		saving = true;
		try {
			return await storeChanges();
		} finally {
			saving = false;
		}
	}

	async function storeChanges(): Promise<boolean> {
		if (!accessToken) {
			if (logoFile) fail(m['orgImageUploader.uploadLogoFailed']());
			if (coverFile) fail(m['orgImageUploader.uploadCoverFailed']());
			if (shouldDeleteLogo) fail(m['orgImageUploader.deleteLogoFailed']());
			if (shouldDeleteCover) fail(m['orgImageUploader.deleteCoverFailed']());
			return errors.length === 0;
		}
		const token = accessToken;
		let stored = true;

		if (logoFile) stored = (await uploadLogo(logoFile, token)) && stored;
		if (coverFile) stored = (await uploadCover(coverFile, token)) && stored;

		if (shouldDeleteLogo) {
			const deleted = await deleteImage(
				organizationadmincoreDeleteLogo,
				token,
				m['orgImageUploader.deleteLogoFailed']()
			);
			if (deleted) {
				storedLogo = null;
				shouldDeleteLogo = false;
			}
			stored = deleted && stored;
		}

		if (shouldDeleteCover) {
			const deleted = await deleteImage(
				organizationadmincoreDeleteCoverArt,
				token,
				m['orgImageUploader.deleteCoverFailed']()
			);
			if (deleted) {
				storedCover = null;
				shouldDeleteCover = false;
			}
			stored = deleted && stored;
		}

		// A cropper that was open at the start can add a file during the save: store it too.
		return stored && (logoFile || coverFile) ? storeChanges() : stored;
	}

	// Register the save function with the parent
	$effect(() => {
		onRegisterSave?.(processImageChanges);
	});
</script>

<section class="space-y-4 rounded-lg border border-border bg-card p-6 shadow-sm">
	<SectionHeader title={m['orgAdmin.settings.branding.heading']()} />

	{#if errors.length > 0}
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
			<div class="space-y-1">
				{#each errors as error, index (index)}
					<p class="text-sm font-medium">{error}</p>
				{/each}
			</div>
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
			disabled={saving}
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
			disabled={saving}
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
