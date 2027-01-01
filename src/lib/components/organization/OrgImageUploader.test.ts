import { render, screen, waitFor, within } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
	organizationadmincoreDeleteCoverArt,
	organizationadmincoreDeleteLogo,
	organizationadmincoreUploadCoverArt,
	organizationadmincoreUploadLogo
} from '$lib/api/generated/sdk.gen';
import OrgImageUploader from './OrgImageUploader.svelte';

vi.mock('$lib/api/generated/sdk.gen', () => ({
	organizationadmincoreUploadLogo: vi.fn(),
	organizationadmincoreUploadCoverArt: vi.fn(),
	organizationadmincoreDeleteLogo: vi.fn(),
	organizationadmincoreDeleteCoverArt: vi.fn()
}));
vi.mock('$lib/components/common/ImageCropperModal.svelte', async () => ({
	default: (await import('../forms/__mocks__/CropperModalStub.svelte')).default
}));
const toastError = vi.hoisted(() => vi.fn());
vi.mock('svelte-sonner', () => ({ toast: { error: toastError, success: vi.fn() } }));

const uploadLogo = vi.mocked(organizationadmincoreUploadLogo);
const uploadCover = vi.mocked(organizationadmincoreUploadCoverArt);
const deleteLogo = vi.mocked(organizationadmincoreDeleteLogo);
const deleteCover = vi.mocked(organizationadmincoreDeleteCoverArt);

const ok = (data: unknown = {}) => ({ data }) as never;
const refused = (error: unknown) => ({ error }) as never;

const reload = vi.fn();

beforeEach(() => {
	vi.resetAllMocks();
	vi.stubGlobal('location', { ...window.location, reload });
	vi.spyOn(console, 'error').mockImplementation(() => undefined);
	uploadLogo.mockResolvedValue(ok({ logo: '/new-logo.png' }));
	uploadCover.mockResolvedValue(ok({ cover_art: '/new-cover.jpg' }));
	deleteLogo.mockResolvedValue(ok());
	deleteCover.mockResolvedValue(ok());
});

afterEach(() => {
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

function setup(over: Record<string, unknown> = {}) {
	let save!: () => Promise<boolean>;
	const user = userEvent.setup();
	const view = render(OrgImageUploader, {
		props: {
			slug: 'acme',
			orgName: 'Acme',
			logoPath: null,
			coverArtPath: null,
			accessToken: 'tok',
			onRegisterSave: (fn: () => Promise<boolean>) => (save = fn),
			...over
		}
	});
	// Order on the page: logo, cover.
	const input = (index: number) =>
		view.container.querySelectorAll<HTMLInputElement>('input[type="file"]')[index];
	const choose = (index: number) =>
		user.upload(input(index), new File(['x'], 'me.png', { type: 'image/png' }));
	const crop = async () => user.click(await screen.findByRole('button', { name: 'save' }));
	const pick = async (index: number) => {
		await choose(index);
		await crop();
		// The preview comes from a FileReader.
		await screen.findAllByRole('button', { name: /remove image/i });
	};
	const remove = (index = 0) =>
		user.click(screen.getAllByRole('button', { name: /remove image/i })[index]);
	return { ...view, save: () => save(), choose, crop, pick, remove };
}

const messages = () =>
	within(screen.getByRole('alert'))
		.getAllByRole('paragraph')
		.map((p) => p.textContent);

describe('OrgImageUploader save result', () => {
	it('is true when nothing is pending', async () => {
		const { save } = setup();
		await expect(save()).resolves.toBe(true);
		await expect(setup({ accessToken: null }).save()).resolves.toBe(true);
	});

	it('reports every pending change when there is no token', async () => {
		const { save, pick, remove } = setup({ coverArtPath: '/c.png', accessToken: null });
		await remove();
		await pick(0);
		await expect(save()).resolves.toBe(false);
		expect(messages()).toEqual(['Failed to upload logo', 'Failed to remove the cover art']);
		expect(toastError).toHaveBeenCalledTimes(2);
		expect(uploadLogo).not.toHaveBeenCalled();
		expect(deleteCover).not.toHaveBeenCalled();
	});
});

describe('OrgImageUploader uploads', () => {
	it('stores a file once, without a page reload', async () => {
		const { save, pick } = setup();
		await pick(0);
		await expect(save()).resolves.toBe(true);
		await expect(save()).resolves.toBe(true);
		expect(uploadLogo).toHaveBeenCalledOnce();
		expect(reload).not.toHaveBeenCalled();
	});

	it('uploads a second crop of the same file name', async () => {
		const { save, pick, remove } = setup();
		await pick(0);
		await save();
		await remove();
		await pick(0);
		await save();
		expect(uploadLogo).toHaveBeenCalledTimes(2);
	});

	it.each([
		[0, uploadLogo, { logo: '/new-logo.png' }],
		[1, uploadCover, { cover_art: '/new-cover.jpg' }]
	])(
		'also stores a file that is cropped during the save (field %i)',
		async (index, upload, data) => {
			const { save, choose, crop, pick } = setup();
			await pick(index);
			let answer!: (value: never) => void;
			upload.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)) as never);
			await choose(index); // The cropper is open before the save starts.
			const running = save();
			await crop();
			answer(ok(data));
			await expect(running).resolves.toBe(true);
			expect(upload).toHaveBeenCalledTimes(2);
			await save();
			expect(upload).toHaveBeenCalledTimes(2);
		}
	);

	it('locks both fields for the whole save', async () => {
		const { container, save, pick } = setup();
		await pick(1);
		let answer!: (value: never) => void;
		uploadCover.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)) as never);
		const running = save();
		const inputs = [...container.querySelectorAll('input[type="file"]')];
		await waitFor(() => inputs.forEach((input) => expect(input).toBeDisabled()));
		answer(ok({ cover_art: '/new-cover.jpg' }));
		await expect(running).resolves.toBe(true);
		await waitFor(() => inputs.forEach((input) => expect(input).toBeEnabled()));
	});

	it('uploads the cover when the logo is refused', async () => {
		const { save, pick } = setup();
		await pick(0);
		await pick(1);
		uploadLogo.mockResolvedValueOnce(refused({ detail: 'Logo too big' }));
		await expect(save()).resolves.toBe(false);
		expect(uploadCover).toHaveBeenCalledOnce();
		expect(messages()).toEqual(['Failed to upload logo - Logo too big']);
	});

	it('shows both refusals when the logo and the cover are refused', async () => {
		const { save, pick } = setup();
		await pick(0);
		await pick(1);
		uploadLogo.mockResolvedValue(refused({ detail: 'Logo too big' }));
		uploadCover.mockResolvedValue(refused({ detail: 'Cover too big' }));
		await expect(save()).resolves.toBe(false);
		expect(messages()).toEqual([
			'Failed to upload logo - Logo too big',
			'Failed to upload cover art - Cover too big'
		]);
		expect(toastError.mock.calls).toEqual([
			['Failed to upload logo - Logo too big'],
			['Failed to upload cover art - Cover too big']
		]);
	});

	it('never shows a raw body or a raw exception text', async () => {
		const { save, pick } = setup();
		await pick(0);
		await pick(1);
		uploadLogo.mockResolvedValue(refused({ weird: true }));
		uploadCover.mockRejectedValue(new TypeError('Failed to fetch'));
		await expect(save()).resolves.toBe(false);
		expect(messages()).toEqual(['Failed to upload logo', 'Failed to upload cover art']);
	});

	it('clears the old errors at the next save', async () => {
		const { save, pick } = setup();
		await pick(0);
		uploadLogo.mockResolvedValueOnce(refused({ detail: 'no' }));
		await save();
		await expect(save()).resolves.toBe(true);
		expect(screen.queryByRole('alert')).not.toBeInTheDocument();
		expect(uploadLogo).toHaveBeenCalledTimes(2);
	});

	it('sends the delete for a stored upload while the props are unchanged', async () => {
		const { save, pick, remove } = setup();
		await pick(0);
		await save();
		await remove();
		await expect(save()).resolves.toBe(true);
		expect(deleteLogo).toHaveBeenCalledOnce();
	});
});

describe('OrgImageUploader removals', () => {
	it.each([
		['logoPath', deleteLogo, 'Failed to remove the logo'],
		['coverArtPath', deleteCover, 'Failed to remove the cover art']
	])('reports a refused removal (%s) and retries it', async (prop, del, text) => {
		const { save, remove } = setup({ [prop]: '/a.png' });
		await remove();
		del.mockResolvedValueOnce(refused({ detail: 'Not allowed' }));
		await expect(save()).resolves.toBe(false);
		expect(messages()).toEqual([`${text} - Not allowed`]);
		expect(toastError).toHaveBeenCalledExactlyOnceWith(`${text} - Not allowed`);

		await expect(save()).resolves.toBe(true);
		expect(del).toHaveBeenCalledTimes(2);
		await save();
		expect(del).toHaveBeenCalledTimes(2);
	});

	it('goes on with the cover when the logo removal throws', async () => {
		const { save, remove } = setup({ logoPath: '/a.png', coverArtPath: '/c.png' });
		await remove(1);
		await remove(0);
		deleteLogo.mockRejectedValueOnce(new TypeError('Failed to fetch'));
		await expect(save()).resolves.toBe(false);
		expect(messages()).toEqual(['Failed to remove the logo']);
		expect(deleteCover).toHaveBeenCalledOnce();
	});
});

describe('OrgImageUploader after it is gone', () => {
	it('names its organization in the toast', async () => {
		const { save, pick, unmount } = setup();
		await pick(0);
		let answer!: (value: never) => void;
		uploadLogo.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)) as never);
		const running = save();
		unmount();
		answer(refused({ detail: 'no' }));
		await expect(running).resolves.toBe(false);
		expect(toastError).toHaveBeenCalledExactlyOnceWith('Failed to upload logo - no', {
			description: 'Acme'
		});
	});
});
