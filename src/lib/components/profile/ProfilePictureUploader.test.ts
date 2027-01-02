import { render, screen, waitFor } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import * as m from '$lib/paraglide/messages.js';
import { toast } from 'svelte-sonner';
import { accountDeleteProfilePicture, accountUploadProfilePicture } from '$lib/api/generated';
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
		const user = userEvent.setup();
		render(ProfilePictureUploader, { props: base });
		const button = screen.getByRole('button', { name: m['profilePage.profilePicture_upload']() });
		const input = screen.getByLabelText(m['profilePage.profilePicture_label']());
		await user.upload(input, new File(['x'], 'me.png', { type: 'image/png' }));
		await user.click(await screen.findByRole('button', { name: 'save' }));
		await waitFor(() => expect(button).toBeDisabled());
		// A browser drops the focus of a disabled button; jsdom does not.
		button.blur();
		finishUpload();
		await waitFor(() => expect(button).toHaveFocus());
	});
});

describe('ProfilePictureUploader API failures', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		vi.spyOn(console, 'error').mockImplementation(() => undefined);
	});

	const withPicture = { ...base, currentPictureUrl: 'https://api.example.com/me.jpg' };

	async function upload(user: ReturnType<typeof userEvent.setup>): Promise<void> {
		const input = screen.getByLabelText(m['profilePage.profilePicture_label']());
		await user.upload(input, new File(['x'], 'me.png', { type: 'image/png' }));
		await user.click(await screen.findByRole('button', { name: 'save' }));
	}

	async function remove(user: ReturnType<typeof userEvent.setup>): Promise<void> {
		await user.click(
			screen.getByRole('button', { name: m['profilePage.profilePicture_remove']() })
		);
		await user.click(
			screen.getByRole('button', { name: m['profilePage.profilePicture_confirm']() })
		);
	}

	it('shows the backend message when the upload is refused', async () => {
		vi.mocked(accountUploadProfilePicture).mockResolvedValue({
			error: { detail: 'Image is too small.' }
		} as never);
		const onUpdate = vi.fn();
		const user = userEvent.setup();
		render(ProfilePictureUploader, { props: { ...base, onUpdate } });
		await upload(user);
		expect(await screen.findByRole('alert')).toHaveTextContent('Image is too small.');
		expect(toast.error).toHaveBeenCalledWith('Image is too small.');
		expect(toast.success).not.toHaveBeenCalled();
		expect(onUpdate).not.toHaveBeenCalled();
	});

	it('shows the generic text when the upload returns no data', async () => {
		vi.mocked(accountUploadProfilePicture).mockResolvedValue({} as never);
		const user = userEvent.setup();
		render(ProfilePictureUploader, { props: base });
		await upload(user);
		expect(await screen.findByRole('alert')).toHaveTextContent(
			m['profilePage.profilePicture_uploadError']()
		);
		expect(toast.success).not.toHaveBeenCalled();
	});

	it('keeps the picture and shows the backend message when the delete is refused', async () => {
		vi.mocked(accountDeleteProfilePicture).mockResolvedValue({
			error: { detail: 'Not allowed.' }
		} as never);
		const onUpdate = vi.fn();
		const user = userEvent.setup();
		render(ProfilePictureUploader, { props: { ...withPicture, onUpdate } });
		await remove(user);
		expect(await screen.findByRole('alert')).toHaveTextContent('Not allowed.');
		expect(toast.error).toHaveBeenCalledWith('Not allowed.');
		expect(toast.success).not.toHaveBeenCalled();
		expect(onUpdate).not.toHaveBeenCalled();
	});

	it('succeeds on a delete with no data and clears the old error', async () => {
		vi.mocked(accountDeleteProfilePicture).mockResolvedValue({
			data: undefined,
			error: undefined
		} as never);
		const onUpdate = vi.fn();
		const user = userEvent.setup({ applyAccept: false });
		render(ProfilePictureUploader, { props: { ...withPicture, onUpdate } });
		const input = screen.getByLabelText(m['profilePage.profilePicture_label']());
		await user.upload(input, new File(['x'], 'me.pdf', { type: 'application/pdf' }));
		expect(screen.getByRole('alert')).toBeInTheDocument();
		await remove(user);
		await waitFor(() => expect(onUpdate).toHaveBeenCalledWith(null));
		expect(toast.success).toHaveBeenCalledWith(m['profilePage.profilePicture_deleteSuccess']());
		expect(toast.error).not.toHaveBeenCalled();
		expect(screen.queryByRole('alert')).not.toBeInTheDocument();
	});

	it.each([
		['upload', accountUploadProfilePicture, upload, 'profilePage.profilePicture_uploadError'],
		['delete', accountDeleteProfilePicture, remove, 'profilePage.profilePicture_deleteError']
	] as const)('shows only the generic text when the %s throws', async (_, api, act, key) => {
		vi.mocked(api).mockRejectedValue(new Error('socket exploded'));
		const onUpdate = vi.fn();
		const user = userEvent.setup();
		render(ProfilePictureUploader, { props: { ...withPicture, onUpdate } });
		await act(user);
		const alert = await screen.findByRole('alert');
		expect(alert).toHaveTextContent(m[key]());
		expect(alert).not.toHaveTextContent('socket exploded');
		expect(toast.error).toHaveBeenCalledWith(m[key]());
		expect(toast.success).not.toHaveBeenCalled();
		expect(onUpdate).not.toHaveBeenCalled();
	});
});
