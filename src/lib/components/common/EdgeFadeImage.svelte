<script lang="ts">
	/**
	 * Shows a whole photo centred in the box of its parent (like `object-fit: contain`), with
	 * edges that fade into what is behind it. Put a blurred copy behind it.
	 *
	 * A side fades only where there is a gap between the photo and the box. A photo that fills
	 * the width keeps its sides. CSS only, so it holds for any photo ratio and in SSR.
	 * The parent needs a fixed height.
	 */
	interface Props {
		src: string;
		alt: string;
	}

	const { src, alt }: Props = $props();
</script>

<div class="box">
	<div class="frame">
		<!-- Invisible copy: it gives the frame the width of the contained photo. CSS cannot
		     read the ratio of an image, and `object-contain` leaves the gaps inside the
		     element, where a mask cannot find the edges of the photo. -->
		<img {src} alt="" aria-hidden="true" class="sizer" loading="eager" />
		<img {src} {alt} class="photo" loading="eager" />
	</div>
</div>

<style>
	.box {
		position: absolute;
		inset: 0;
		display: flex;
		justify-content: center;
		container-type: size;
	}

	.frame {
		position: relative;
		height: 100%;
	}

	.sizer {
		visibility: hidden;
		width: auto;
		height: 100cqh;
		max-width: 100cqw;
	}

	/* The box of this image is exactly the visible photo, so the mask percentages are too. */
	.photo {
		/* The gap beside (or above) the photo, doubled: a narrow gap still gets a soft edge. */
		--fade-x: clamp(0px, 100cqw - 100%, min(12%, 6rem));
		--fade-y: clamp(0px, 100cqh - 100%, min(12%, 6rem));
		position: absolute;
		inset: 0;
		margin: auto;
		width: 100%;
		height: auto;
		mask-image:
			linear-gradient(
				to right,
				transparent,
				#000 var(--fade-x),
				#000 calc(100% - var(--fade-x)),
				transparent
			),
			linear-gradient(
				to bottom,
				transparent,
				#000 var(--fade-y),
				#000 calc(100% - var(--fade-y)),
				transparent
			);
		mask-composite: intersect;
	}
</style>
