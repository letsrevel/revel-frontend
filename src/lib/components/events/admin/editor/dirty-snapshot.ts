/** Everything the editor can change that a save would persist. */
export interface DirtySnapshotInput {
	formData: unknown;
	scheduleRows: unknown;
	faqRows: unknown;
	resourceIds: readonly string[];
	logoFile: File | null;
	coverArtFile: File | null;
	deleteLogo: boolean;
	deleteCoverArt: boolean;
}

/** JSON with recursively sorted keys, so key order never reads as a change. */
function stableStringify(value: unknown): string {
	return JSON.stringify(value, (_key, v: unknown) => {
		if (v && typeof v === 'object' && !Array.isArray(v)) {
			const sorted: Record<string, unknown> = {};
			for (const k of Object.keys(v).sort()) {
				sorted[k] = (v as Record<string, unknown>)[k];
			}
			return sorted;
		}
		return v;
	});
}

/** A File is not serialisable: identify it by name, size, modified time and type. */
function fileIdentity(file: File | null): string | null {
	return file ? `${file.name}|${file.size}|${file.lastModified}|${file.type}` : null;
}

/**
 * Serialise the editable state to a stable string. Compare two snapshots to
 * decide whether there are unsaved changes. Pending image uploads count by
 * file identity, so swapping one file for another is a change; resource ids are order-insensitive.
 */
export function buildDirtySnapshot(input: DirtySnapshotInput): string {
	return stableStringify({
		formData: input.formData,
		scheduleRows: input.scheduleRows,
		faqRows: input.faqRows,
		resourceIds: [...input.resourceIds].sort(),
		logoFile: fileIdentity(input.logoFile),
		coverArtFile: fileIdentity(input.coverArtFile),
		deleteLogo: input.deleteLogo,
		deleteCoverArt: input.deleteCoverArt
	});
}
