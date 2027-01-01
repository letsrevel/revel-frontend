/** A crop rectangle in source-image pixel coordinates (svelte-easy-crop `pixels`). */
export interface CropPixels {
	x: number;
	y: number;
	width: number;
	height: number;
}

/** Canonical cover/banner aspect ratio — matches the backend's 1200x630 social card. */
export const COVER_ASPECT_RATIO = 1200 / 630;

/** Logos are square. */
export const LOGO_ASPECT_RATIO = 1;

/**
 * Output canvas size for a cropped image: preserve the crop's aspect ratio,
 * cap the longest side at `maxOutputSize`, never upscale, round to whole pixels.
 * Dimensions are clamped to a minimum of 1px so degenerate input can never
 * produce a zero-area canvas (which would make `canvas.toBlob` fail downstream).
 */
export function computeCropOutputSize(
	pixels: CropPixels,
	maxOutputSize: number
): { width: number; height: number } {
	const longest = Math.max(pixels.width, pixels.height);
	const scale = longest > maxOutputSize ? maxOutputSize / longest : 1;
	return {
		width: Math.max(1, Math.round(pixels.width * scale)),
		height: Math.max(1, Math.round(pixels.height * scale))
	};
}

/**
 * The nearest position at which the scaled image still covers the crop frame.
 * Same rule as svelte-easy-crop, which does not export it.
 */
export function clampCropPosition(
	position: { x: number; y: number },
	image: { width: number; height: number },
	frame: { width: number; height: number },
	zoom: number
): { x: number; y: number } {
	const clamp = (value: number, imageSize: number, frameSize: number): number => {
		const max = Math.abs((imageSize * zoom) / 2 - frameSize / 2);
		return Math.min(max, Math.max(value, -max));
	};
	return {
		x: clamp(position.x, image.width, frame.width),
		y: clamp(position.y, image.height, frame.height)
	};
}
