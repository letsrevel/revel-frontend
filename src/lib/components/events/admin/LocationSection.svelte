<script lang="ts">
	import { tick } from 'svelte';
	import * as m from '$lib/paraglide/messages.js';
	import type {
		CitySchema,
		VenueDetailSchema,
		EventVisibilitySettings,
		ResourceVisibility
	} from '$lib/api/generated';
	import CityAutocomplete from '$lib/components/forms/CityAutocomplete.svelte';
	import VenueSelector from './VenueSelector.svelte';
	import {
		MapPin,
		Building2,
		Eye,
		Map,
		ChevronDown,
		ChevronRight,
		HelpCircle,
		ArrowLeft
	} from '@lucide/svelte';
	import { extractMapEmbedUrl, isValidMapEmbedInput, sanitizeMapEmbedUrl } from '$lib/utils/maps';

	type LocationMode = 'none' | 'address' | 'venue';

	interface Props {
		formData: {
			venue_id?: string | null;
			address?: string | null;
			is_virtual?: boolean;
			visibility_settings?: EventVisibilitySettings;
			location_maps_url?: string | null;
			location_maps_embed?: string | null;
		};
		selectedCity: CitySchema | null;
		selectedVenue: VenueDetailSchema | null;
		organizationSlug: string;
		validationErrors: Record<string, string>;
		onUpdate: (data: Record<string, unknown>) => void;
		onCitySelect: (city: CitySchema | null) => void;
		onVenueSelect: (venue: VenueDetailSchema | null) => void;
		/** Embed as last saved. A value equal to it is never flagged (old events stay editable). */
		savedMapsEmbed?: string | null;
		/** Inside an editor section card: no own border/padding and no duplicate title. */
		embedded?: boolean;
	}

	const {
		formData,
		selectedCity,
		selectedVenue,
		organizationSlug,
		validationErrors,
		onUpdate,
		onCitySelect,
		embedded = false,
		savedMapsEmbed,
		onVenueSelect
	}: Props = $props();

	// Derive the expected mode from formData
	// Note: city_id is not used for detection because it may be inherited from the organization
	const derivedMode = $derived.by((): LocationMode => {
		if (formData.venue_id) return 'venue';
		if (formData.address) return 'address';
		return 'none';
	});

	// Track if user has manually selected a mode (to prevent auto-switching)
	let userSelectedMode = $state<LocationMode | null>(null);

	// Location mode: use user selection if available, otherwise derive from data
	// A blocked embed save must keep its field visible, even after the address was cleared.
	const locationMode = $derived(
		userSelectedMode ??
			(derivedMode === 'none' && validationErrors.location_maps_embed ? 'address' : derivedMode)
	);

	// Maps section expanded state - derive from whether maps data exists
	const hasMapsData = $derived(!!formData.location_maps_url || !!formData.location_maps_embed);
	let mapsExpanded = $state(false);

	// Auto-expand maps section when data exists
	// Only when the data first appears: an organizer who closes the section keeps it closed.
	let hadMapsData = false;
	$effect(() => {
		const has = hasMapsData;
		if (has && !hadMapsData) mapsExpanded = true;
		hadMapsData = has;
	});
	// Never hide the field that blocks the save.
	$effect(() => {
		if (validationErrors.location_maps_embed) mapsExpanded = true;
	});

	/**
	 * Set location mode and clear data if switching modes
	 */
	function setMode(mode: LocationMode) {
		// Clear previous data when switching modes
		if (mode === 'address' && locationMode === 'venue') {
			// Switching from venue to address - clear venue data
			handleVenueSelect(null);
		} else if (mode === 'venue' && locationMode === 'address') {
			// Switching from address to venue - clear address data
			onCitySelect(null);
			onUpdate({
				city_id: null,
				address: null,
				visibility_settings: { ...formData.visibility_settings, address_visibility: 'public' },
				location_maps_url: null,
				location_maps_embed: null
			});
		}
		userSelectedMode = mode;
	}

	/**
	 * "Use a custom address instead" from the venue note: the organizer may want the
	 * location private, so the venue's public address, city and map links must not
	 * carry over into the custom-address fields. The address visibility setting stays
	 * as it is; it shows directly below the address field.
	 * Focus then moves to the address field, since the button itself unmounts.
	 */
	async function useCustomAddressInstead() {
		setMode('address');
		onCitySelect(null);
		onUpdate({
			address: null,
			city_id: null,
			location_maps_url: null,
			location_maps_embed: null
		});
		// The maps section opened for the old links; a fresh address form starts closed.
		mapsExpanded = false;
		await tick();
		document.getElementById('location-address')?.focus();
	}

	/**
	 * Handle going back to CTA selection
	 */
	function goBackToSelection() {
		// Clear all location data
		onVenueSelect(null);
		onCitySelect(null);
		onUpdate({
			venue_id: null,
			city_id: null,
			address: null,
			visibility_settings: { ...formData.visibility_settings, address_visibility: 'public' },
			location_maps_url: null,
			location_maps_embed: null
		});
		mapsExpanded = false;
		userSelectedMode = 'none';
	}

	/**
	 * Handle city selection in address mode
	 */
	function handleCitySelect(city: CitySchema | null) {
		onCitySelect(city);
		onUpdate({ city_id: city?.id || null });
	}

	/**
	 * Handle venue selection
	 */
	function handleVenueSelect(venue: VenueDetailSchema | null) {
		// Read the mode now: the parent's callback clears venue_id, which would make it 'none'.
		const cityFromVenue =
			!venue && !!selectedVenue?.city && selectedVenue.city.id === selectedCity?.id;
		if (!venue && locationMode === 'venue') userSelectedMode = 'venue';
		onVenueSelect(venue);
		if (venue) {
			// Auto-populate city from venue
			if (venue.city) {
				onCitySelect(venue.city);
				onUpdate({
					venue_id: venue.id,
					city_id: venue.city.id,
					address: venue.address || null
				});
			} else {
				onUpdate({
					venue_id: venue.id,
					address: venue.address || null
				});
			}
		} else {
			// City and address were the venue's copies: clear them with the venue.
			// Only a city copied from the venue goes; an organization default stays.
			if (cityFromVenue) onCitySelect(null);
			onUpdate({
				venue_id: null,
				address: null,
				...(cityFromVenue ? { city_id: null } : {})
			});
		}
	}

	// Live check only. A value stored before this form opened is not flagged (see validateDetailsFields).
	// The baseline is the saved embed, so a remount does not turn typed input into "untouched".
	// Without a saved value from the parent (no event yet), the value at first render is the baseline.
	const firstMapsEmbed = formData.location_maps_embed || null;
	const mapsEmbedBaseline = $derived(
		savedMapsEmbed === undefined ? firstMapsEmbed : savedMapsEmbed || null
	);
	const mapsEmbedError = $derived(
		(formData.location_maps_embed || null) === mapsEmbedBaseline ||
			isValidMapEmbedInput(formData.location_maps_embed)
			? ''
			: m['locationSection.mapsEmbedInvalid']()
	);
	const safeMapsEmbed = $derived(sanitizeMapEmbedUrl(formData.location_maps_embed));

	/**
	 * Handle maps embed input - validates and sanitizes the URL
	 */
	function handleMapsEmbedInput(value: string | null): void {
		// A valid value is stored as the extracted URL. An invalid one stays as typed so the
		// field shows the error and the save is refused (#1367) instead of silently dropping it.
		onUpdate({ location_maps_embed: extractMapEmbedUrl(value) ?? (value?.trim() ? value : null) });
	}

	/**
	 * Format city for display
	 */
	function formatCity(city: CitySchema | null): string {
		if (!city) return '';
		const parts = [city.name];
		if (city.admin_name) parts.push(city.admin_name);
		if (city.country) parts.push(city.country);
		return parts.join(', ');
	}
</script>

<div class={embedded ? 'space-y-4' : 'space-y-4 rounded-lg border border-border p-4'}>
	<!-- Section Header (embedded: the editor section supplies the title) -->
	<div class="flex items-center justify-between">
		{#if !embedded}
			<h3 class="flex items-center gap-2 font-semibold">
				<MapPin class="h-5 w-5" aria-hidden="true" />
				{m['locationSection.title']()}
			</h3>
		{/if}
		{#if locationMode !== 'none'}
			<button
				type="button"
				onclick={goBackToSelection}
				class="flex items-center gap-1 text-sm text-muted-foreground transition-colors hover:text-foreground"
			>
				<ArrowLeft class="h-4 w-4" aria-hidden="true" />
				{m['locationSection.changeLocationType']()}
			</button>
		{/if}
	</div>

	<!-- Mode: None - Show CTAs -->
	{#if locationMode === 'none'}
		<div class="grid gap-4 sm:grid-cols-2">
			<!-- Add Address Card -->
			<button
				type="button"
				onclick={() => setMode('address')}
				class="flex flex-col items-center gap-3 rounded-lg border-2 border-dashed border-input p-6 text-center transition-colors hover:border-primary hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
			>
				<MapPin class="h-8 w-8 text-muted-foreground" aria-hidden="true" />
				<div>
					<p class="font-medium">{m['locationSection.addAddress']()}</p>
					<p class="text-sm text-muted-foreground">
						{m['locationSection.addAddressHint']()}
					</p>
				</div>
			</button>

			<!-- Select Venue Card -->
			{#if organizationSlug}
				<button
					type="button"
					onclick={() => setMode('venue')}
					class="flex flex-col items-center gap-3 rounded-lg border-2 border-dashed border-input p-6 text-center transition-colors hover:border-primary hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
				>
					<Building2 class="h-8 w-8 text-muted-foreground" aria-hidden="true" />
					<div>
						<p class="font-medium">{m['locationSection.selectVenue']()}</p>
						<p class="text-sm text-muted-foreground">
							{m['locationSection.selectVenueHint']()}
						</p>
					</div>
				</button>
			{/if}
		</div>
	{/if}

	<!-- Mode: Address - Manual entry form -->
	{#if locationMode === 'address'}
		<div class="space-y-4">
			<!-- City -->
			<CityAutocomplete
				value={selectedCity}
				onSelect={handleCitySelect}
				error={validationErrors.city_id}
				label={m['locationSection.cityLabel']()}
				description=""
			/>
			{#if validationErrors.city_id}
				<p class="text-sm text-destructive" role="alert">
					{validationErrors.city_id}
				</p>
			{/if}

			<!-- Address. For virtual events (#830) the same field doubles as the
			     meeting link: an http(s) URL entered here renders as a clickable
			     join link on the public page (visibility still follows the
			     address-visibility setting below). -->
			<div class="space-y-2">
				<label for="location-address" class="block text-sm font-medium">
					<span class="flex items-center gap-2">
						<MapPin class="h-4 w-4" aria-hidden="true" />
						{formData.is_virtual
							? m['locationSection.addressLabelVirtual']()
							: m['locationSection.addressLabel']()}
					</span>
				</label>
				<input
					id="location-address"
					type="text"
					value={formData.address || ''}
					oninput={(e) => onUpdate({ address: e.currentTarget.value || null })}
					placeholder={formData.is_virtual
						? m['locationSection.addressPlaceholderVirtual']()
						: m['locationSection.addressPlaceholder']()}
					aria-describedby={formData.is_virtual ? 'location-address-virtual-hint' : undefined}
					class="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm transition-colors placeholder:text-muted-foreground focus:border-ring focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2"
				/>
				{#if formData.is_virtual}
					<p id="location-address-virtual-hint" class="text-xs text-muted-foreground">
						{m['locationSection.addressVirtualHint']()}
					</p>
				{/if}
			</div>

			<!-- Address Visibility -->
			<div class="space-y-2">
				<label for="location-address-visibility" class="block text-sm font-medium">
					<span class="flex items-center gap-2">
						<Eye class="h-4 w-4" aria-hidden="true" />
						{m['locationSection.addressVisibility']()}
					</span>
				</label>
				<select
					id="location-address-visibility"
					value={formData.visibility_settings?.address_visibility || 'public'}
					onchange={(e) =>
						onUpdate({
							visibility_settings: {
								...formData.visibility_settings,
								address_visibility: e.currentTarget.value as ResourceVisibility
							}
						})}
					class="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm transition-colors focus:border-ring focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2"
				>
					<option value="public">{m['detailsStep.addressVisibilityPublic']()}</option>
					<option value="members-only">{m['detailsStep.addressVisibilityMembersOnly']()}</option>
					<option value="attendees-only">
						{m['detailsStep.addressVisibilityAttendeesOnly']()}
					</option>
					<option value="private">{m['detailsStep.addressVisibilityPrivate']()}</option>
				</select>
				<p class="text-xs text-muted-foreground">
					{m['detailsStep.addressVisibilityHint']()}
				</p>
			</div>

			<!-- Maps Sub-section (Collapsible) -->
			<div class="rounded-lg border border-border">
				<button
					type="button"
					onclick={() => (mapsExpanded = !mapsExpanded)}
					class="flex w-full items-center justify-between p-3 text-left transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
					aria-expanded={mapsExpanded}
				>
					<div class="flex items-center gap-2 text-sm font-medium">
						<Map class="h-4 w-4" aria-hidden="true" />
						{m['locationSection.mapsSection']()}
					</div>
					{#if mapsExpanded}
						<ChevronDown class="h-4 w-4" aria-hidden="true" />
					{:else}
						<ChevronRight class="h-4 w-4" aria-hidden="true" />
					{/if}
				</button>

				{#if mapsExpanded}
					<div class="space-y-4 border-t p-3">
						<!-- Info Box -->
						<div
							class="flex items-start gap-3 rounded-md border border-info/40 bg-info/10 p-3 text-sm text-info"
						>
							<HelpCircle class="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
							<div class="space-y-2">
								<p class="font-medium">
									{m['detailsStep.mapsHelpTitle']()}
								</p>
								<ol class="list-inside list-decimal space-y-1 text-xs">
									<li>
										{m['detailsStep.mapsHelpStep1']()}
									</li>
									<li>{m['detailsStep.mapsHelpStep2']()}</li>
									<li>
										{m['detailsStep.mapsHelpStep3']()}
									</li>
									<li>
										{m['detailsStep.mapsHelpStep4']()}
									</li>
								</ol>
							</div>
						</div>

						<!-- Maps URL -->
						<div class="space-y-2">
							<label for="location-maps-url" class="block text-sm font-medium">
								{m['locationSection.mapsUrl']()}
							</label>
							<input
								id="location-maps-url"
								type="url"
								value={formData.location_maps_url || ''}
								oninput={(e) => onUpdate({ location_maps_url: e.currentTarget.value || null })}
								placeholder={m['detailsStep.mapsUrlPlaceholder']()}
								class="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm transition-colors placeholder:text-muted-foreground focus:border-ring focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2"
							/>
							<p class="text-xs text-muted-foreground">
								{m['locationSection.mapsUrlHint']()}
							</p>
						</div>

						<!-- Maps Embed -->
						<div class="space-y-2">
							<label for="location-maps-embed" class="block text-sm font-medium">
								{m['locationSection.mapsEmbed']()}
							</label>
							<textarea
								id="location-maps-embed"
								aria-invalid={mapsEmbedError ? 'true' : undefined}
								aria-describedby={mapsEmbedError ? 'location-maps-embed-error' : undefined}
								value={formData.location_maps_embed || ''}
								oninput={(e) => handleMapsEmbedInput(e.currentTarget.value || null)}
								placeholder={m['detailsStep.mapsEmbedPlaceholder']()}
								rows={3}
								class="flex w-full rounded-md border border-input bg-background px-3 py-2 font-mono text-sm transition-colors placeholder:text-muted-foreground focus:border-ring focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2"
							></textarea>
							<p class="text-xs text-muted-foreground">
								{m['locationSection.mapsEmbedHint']()}
							</p>
							{#if mapsEmbedError}
								<p id="location-maps-embed-error" class="text-sm text-destructive" role="alert">
									{mapsEmbedError}
								</p>
							{/if}
						</div>

						<!-- Preview -->
						{#if safeMapsEmbed}
							<div class="space-y-2">
								<p class="text-sm font-medium">{m['detailsStep.mapsPreview']()}</p>
								<div class="overflow-hidden rounded-lg border">
									<iframe
										src={safeMapsEmbed}
										width="100%"
										height="200"
										style="border:0;"
										sandbox="allow-scripts"
										loading="lazy"
										referrerpolicy="no-referrer-when-downgrade"
										title={m['detailsStep.mapsPreviewTitle']()}
									></iframe>
								</div>
							</div>
						{/if}
					</div>
				{/if}
			</div>
		</div>
	{/if}

	<!-- Mode: Venue - Venue selection form -->
	{#if locationMode === 'venue'}
		<div class="space-y-4">
			<!-- Venue Selector -->
			<VenueSelector {organizationSlug} {selectedVenue} onSelect={handleVenueSelect} />

			<!-- Venues are public by design: the Address Visibility setting does not hide them -->
			<div
				class="rounded-md border border-border bg-muted/50 p-3 text-sm"
				data-testid="venue-public-note"
			>
				<p class="text-muted-foreground">{m['locationSection.venuePublicNote']()}</p>
				<button
					type="button"
					onclick={useCustomAddressInstead}
					class="mt-2 text-sm font-medium text-primary underline underline-offset-2 hover:no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
				>
					{m['locationSection.useCustomAddressInstead']()}
				</button>
			</div>

			<!-- Read-only City (from venue) -->
			{#if selectedVenue?.city}
				<div class="space-y-2">
					<label class="block text-sm font-medium">
						<span class="flex items-center gap-2">
							<MapPin class="h-4 w-4" aria-hidden="true" />
							{m['locationSection.cityLabel']()}
						</span>
					</label>
					<div
						class="flex h-10 w-full items-center rounded-md border border-input bg-muted/50 px-3 py-2 text-sm text-muted-foreground"
					>
						{formatCity(selectedVenue.city)}
					</div>
					<p class="text-xs text-muted-foreground">
						{m['locationSection.cityFromVenue']()}
					</p>
				</div>
			{/if}

			<!-- Read-only Address (from venue) -->
			{#if selectedVenue?.address}
				<div class="space-y-2">
					<label class="block text-sm font-medium">
						<span class="flex items-center gap-2">
							<MapPin class="h-4 w-4" aria-hidden="true" />
							{m['locationSection.addressLabel']()}
						</span>
					</label>
					<div
						class="flex h-10 w-full items-center rounded-md border border-input bg-muted/50 px-3 py-2 text-sm text-muted-foreground"
					>
						{selectedVenue.address}
					</div>
					<p class="text-xs text-muted-foreground">
						{m['locationSection.addressFromVenue']()}
					</p>
				</div>
			{/if}
		</div>
	{/if}
</div>
