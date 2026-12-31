import { render, screen, fireEvent, waitFor } from '@testing-library/svelte';
import { describe, it, expect, vi } from 'vitest';
import * as m from '$lib/paraglide/messages.js';
import { accountUploadProfilePicture } from '$lib/api/generated';
import ProfilePictureUploader from './ProfilePictureUploader.svelte';

vi.mock('$lib/api/generated', () => ({
	accountUploadProfilePicture: vi.fn(),
	accountDeleteProfilePicture: vi.fn()
}));
vi.mock('$lib/components/common/ImageCropperModal.svelte', async () => ({
	default: (await import('../forms/__mocks__/CropperModalStub.svelte')).default
}));
vi.mock('svelte-sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const base = {
	currentPictureUrl: null,
	displayName: 'Ada',
	accessToken: 'token'
};

function describedIds(el: HTMLElement): string[] {
	return (el.getAttribute('aria-describedby') ?? '').split(' ').filter(Boolean);
}

describe('ProfilePictureUploader aria-describedby', () => {
	it('points the upload button at the format hint', () => {
		render(ProfilePictureUploader, { props: base });
		const button = screen.getByRole('button', { name: m['profilePage.profilePicture_upload']() });
		const ids = describedIds(button);
		expect(ids).toHaveLength(1);
		expect(document.getElementById(ids[0])).toHaveTextContent(
			m['profilePage.profilePicture_hint']()
		);
	});

	it('appends the caller hint id after the format hint on the button and the file input', () => {
		const extra = document.createElement('p');
		extra.id = 'extra-hint';
		document.body.appendChild(extra);
		const { container } = render(ProfilePictureUploader, {
			props: { ...base, describedBy: 'extra-hint' }
		});
		const button = screen.getByRole('button', { name: m['profilePage.profilePicture_upload']() });
		const input = container.querySelector<HTMLInputElement>('#profile-picture-input');
		expect(input).not.toBeNull();
		for (const el of [button, input as HTMLInputElement]) {
			const ids = describedIds(el);
			expect(ids).toHaveLength(2);
			expect(ids[1]).toBe('extra-hint');
			expect(document.getElementById(ids[0])).not.toBeNull();
			expect(document.getElementById(ids[1])).not.toBeNull();
		}
		extra.remove();
	});
});

describe('ProfilePictureUploader focus', () => {
	it('returns to the upload button after the upload', async () => {
		let finishUpload: () => void = () => undefined;
		vi.mocked(accountUploadProfilePicture).mockReturnValue(
			new Promise<never>((resolve) => {
				finishUpload = () => resolve({} as never);
			})
		);
		const { container } = render(ProfilePictureUploader, { props: base });
		const button = screen.getByRole('button', { name: m['profilePage.profilePicture_upload']() });
		const input = container.querySelector('#profile-picture-input') as HTMLInputElement;
		const file = new File(['x'], 'me.png', { type: 'image/png' });
		Object.defineProperty(input, 'files', { value: [file], configurable: true });
		await fireEvent.change(input);
		button.focus();
		(await screen.findByTestId('cropper-save')).click();
		await waitFor(() => expect(button).toBeDisabled());
		// A browser drops the focus of a disabled button; jsdom does not.
		button.blur();
		finishUpload();
		await waitFor(() => expect(button).toHaveFocus());
	});
});
