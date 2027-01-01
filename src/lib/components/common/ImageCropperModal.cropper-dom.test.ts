import { render, fireEvent, screen } from '@testing-library/svelte';
import { describe, it, expect } from 'vitest';
import Cropper from 'svelte-easy-crop';

// ImageCropperModal finds these two elements of the library by name. The other tests
// stub the library, so this one fails if an upgrade renames them.
describe('svelte-easy-crop markup', () => {
	it('has the image class and the frame test id', async () => {
		const { container } = render(Cropper, { props: { image: 'blob:mock' } });
		const image = container.querySelector('.svelte-easy-crop-image');
		expect(image).not.toBeNull();
		await fireEvent.load(image as HTMLImageElement);
		expect((await screen.findByTestId('cropper')).style.width).not.toBe('');
	});
});
