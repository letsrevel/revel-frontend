# Image Upload System - Usage Guide

## Overview

`ImageUploader` is the shared upload field. It can send the selected file through an
interactive cropper first. Use the cropper for logos and cover art, so that the stored
images have the aspect ratio that social link previews (WhatsApp, Facebook, X, LinkedIn)
need.

## Components and utilities

| File | Purpose |
| --- | --- |
| `src/lib/components/forms/ImageUploader.svelte` | Drag-and-drop upload field with preview, size and type validation, and optional cropping |
| `src/lib/components/common/ImageCropperModal.svelte` | Cropper dialog (`svelte-easy-crop`). `ImageUploader` opens it when `crop` is set. It also converts HEIC/HEIF photos. |
| `src/lib/utils/image-crop.ts` | `COVER_ASPECT_RATIO` (1200/630), `LOGO_ASPECT_RATIO` (1), `computeCropOutputSize`, `clampCropPosition` |

## `ImageUploader` props

| Prop | Default | Meaning |
| --- | --- | --- |
| `value` (`$bindable`) | `null` | Selected `File` (the cropped file when `crop` is set) |
| `preview` | `null` | URL of the existing image |
| `label`, `id`, `class`, `required`, `disabled`, `error` | | Normal field props |
| `accept` | `image/jpeg,image/png,image/webp` | Accepted file types |
| `maxSize` | 5 MB | Maximum file size in bytes |
| `aspectRatio` | `'wide'` | Preview shape: `'square'` or `'wide'` |
| `compact` | `false` | Dense layout for tight slots |
| `onFileSelect` | | Callback with the selected file (or `null`) |
| `crop` | `false` | Send the selected file through the cropper before it is emitted |
| `cropAspectRatio` | `1` | Crop width/height ratio |
| `cropShape` | `'rect'` | `'rect'` or `'round'` |
| `cropOutputFormat` | `'image/jpeg'` | `'image/jpeg'` or `'image/png'` |

To drop a file that the server refused, call the exported `discardSelection()` on the component
instance. It shows `preview` again and keeps the focus on the field. `DeveloperAppLogo.svelte`
does this.

## Usage examples

### Cover art (landscape)

```svelte
<script lang="ts">
	import { COVER_ASPECT_RATIO } from '$lib/utils/image-crop';
	let coverArtFile = $state<File | null>(null);
</script>

<ImageUploader
	bind:value={coverArtFile}
	label="Event Cover Art"
	aspectRatio="wide"
	crop
	cropAspectRatio={COVER_ASPECT_RATIO}
/>
```

### Logo (square)

```svelte
<script lang="ts">
	import { LOGO_ASPECT_RATIO } from '$lib/utils/image-crop';
	let logoFile = $state<File | null>(null);
</script>

<ImageUploader
	bind:value={logoFile}
	label="Organization Logo"
	aspectRatio="square"
	crop
	cropAspectRatio={LOGO_ASPECT_RATIO}
/>
```

### Without cropping

Leave `crop` off. The file is emitted as selected.

## Cropper behavior

- Drag to reposition. Scroll or pinch to zoom.
- The modal output is capped at `maxOutputSize` (1200 px on the longest side, never upscaled).
- The default output format is JPEG (quality 0.9). Pass `cropOutputFormat="image/png"` for PNG.
- Cropping runs in the browser. Nothing is uploaded until the form is saved.

## Backend endpoints

The upload routes are in the generated SDK (`src/lib/api/generated/sdk.gen.ts`):

- `/api/organization-admin/{slug}/upload-logo` and `/upload-cover-art`
- `/api/event-admin/{event_id}/upload-logo` and `/upload-cover-art`
- `/api/event-series-admin/{series_id}/upload-logo` and `/upload-cover-art`

Call them with the generated functions. Do not hand-write the requests. The backend sets
the file size limits.

## Testing checklist

- [ ] Upload and crop a cover image and a logo
- [ ] Zoom, reset and cancel in the cropper
- [ ] Keyboard navigation and visible focus
- [ ] Touch drag and pinch on a phone
- [ ] Files that are too large, wrong type or corrupted show an accessible error

## Common issues

- **The cropper does not appear:** set the `crop` prop.
- **The crop has the wrong shape:** set `cropAspectRatio` (and `cropShape` for round crops).
- **Upload fails after cropping:** check the backend file size limits.
