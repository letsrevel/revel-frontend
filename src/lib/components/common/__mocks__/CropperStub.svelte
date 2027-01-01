<script lang="ts">
	let {
		crop = $bindable({ x: 0, y: 0 }),
		minZoom,
		oncropcomplete
	}: {
		crop?: { x: number; y: number };
		minZoom?: number;
		oncropcomplete?: (e: { percent: unknown; pixels: unknown }) => void;
	} = $props();
	// jsdom has no layout: give the image the size that the component reads.
	function sizeImage(node: HTMLImageElement): void {
		Object.defineProperty(node, 'offsetWidth', { value: 200 });
		Object.defineProperty(node, 'offsetHeight', { value: 100 });
	}
	// Like the library after a slider zoom-out: a new crop, but the old position.
	function leaveStalePosition(): void {
		crop = { x: 500, y: -500 };
		oncropcomplete?.({ percent: {}, pixels: { x: 0, y: 0, width: 100, height: 100 } });
	}
	// Emit a deterministic crop rectangle once mounted.
	$effect(() => {
		oncropcomplete?.({
			percent: { x: 0, y: 0, width: 100, height: 100 },
			pixels: { x: 0, y: 0, width: 100, height: 100 }
		});
	});
</script>

<div data-testid="cropper-stub" data-min-zoom={minZoom} data-crop="{crop.x},{crop.y}">
	<img class="svelte-easy-crop-image" alt="" use:sizeImage />
	<div data-testid="cropper" style="width: 100px; height: 50px"></div>
	<button type="button" onclick={leaveStalePosition}>Stale position</button>
	<!-- i18n-ignore: test stub -->
</div>
