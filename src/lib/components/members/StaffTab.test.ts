import { render, screen, waitFor } from '@testing-library/svelte';
import { userEvent } from '@testing-library/user-event';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { QueryClient } from '@tanstack/svelte-query';
import QueryClientTestWrapper from '$lib/test-utils/QueryClientTestWrapper.svelte';
import StaffTab from './StaffTab.svelte';
import {
	organizationadminmembersListStaff,
	organizationadminmembersUpdateStaffPermissions
} from '$lib/api/generated/sdk.gen';
import type { OrganizationAdminDetailSchema } from '$lib/api/generated/types.gen';

vi.mock('$lib/api/generated/sdk.gen', () => ({
	organizationadminmembersListStaff: vi.fn(),
	organizationadminmembersRemoveStaff: vi.fn(),
	organizationadminmembersUpdateStaffPermissions: vi.fn()
}));
vi.mock('$lib/stores/auth.svelte', () => ({ authStore: { accessToken: 'test-token' } }));

const organization = { slug: 'test-org' } as unknown as OrganizationAdminDetailSchema;

type ListResponse = Awaited<ReturnType<typeof organizationadminmembersListStaff>>;

function staffList(manageMembers: boolean): ListResponse {
	return {
		data: {
			results: [
				{
					user: { id: 'u1', first_name: 'Ada', last_name: 'Byron', email: 'ada@b.test' },
					staff_since: '2026-01-01T00:00:00Z',
					permissions: { default: { manage_members: manageMembers } }
				}
			]
		},
		error: undefined
	} as unknown as ListResponse;
}

type UpdateResponse = Awaited<ReturnType<typeof organizationadminmembersUpdateStaffPermissions>>;

/** The row as the update returns it: `manage_members` granted. */
function savedRow(): UpdateResponse {
	return { data: staffList(true).data?.results[0], error: undefined } as unknown as UpdateResponse;
}

/** The update waits for `answer`. */
function arrangeSlowSave() {
	let answer!: () => void;
	vi.mocked(organizationadminmembersUpdateStaffPermissions).mockImplementation(
		() =>
			new Promise<UpdateResponse>((resolve) => {
				answer = () => resolve(savedRow());
			}) as unknown as ReturnType<typeof organizationadminmembersUpdateStaffPermissions>
	);
	return () => answer();
}

/** Every list call after the first one never answers. */
function arrangeSilentRefetch() {
	vi.mocked(organizationadminmembersListStaff)
		.mockResolvedValueOnce(staffList(false))
		.mockReturnValue(
			new Promise(vi.fn()) as unknown as ReturnType<typeof organizationadminmembersListStaff>
		);
}

const editButton = () => screen.findByRole('button', { name: 'Edit permissions for Ada Byron' });
const checkbox = () => screen.getByRole('checkbox', { name: 'Manage Members' });
const closed = () => waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

/**
 * A real click on the overlay. The coordinates put it outside the dialog, whose jsdom rect is all
 * zeros, and bits-ui handles an outside click 10 ms later.
 */
async function clickOverlay(user: ReturnType<typeof userEvent.setup>) {
	const target = document.querySelector('[data-dialog-overlay]') as HTMLElement;
	await user.pointer({ keys: '[MouseLeft]', target, coords: { clientX: 10, clientY: 10 } });
	await new Promise((resolve) => setTimeout(resolve, 50));
}

async function grantAndSave(user: ReturnType<typeof userEvent.setup>) {
	await user.click(await editButton());
	await user.click(await screen.findByRole('checkbox', { name: 'Manage Members' }));
	await user.click(screen.getByRole('button', { name: 'Save Changes' }));
}

describe('StaffTab permissions save', () => {
	beforeEach(() => {
		document.body.style.pointerEvents = '';
		vi.clearAllMocks();
		vi.stubGlobal('alert', vi.fn());
		vi.mocked(organizationadminmembersUpdateStaffPermissions).mockResolvedValue(savedRow());
	});

	afterEach(() => {
		vi.unstubAllGlobals();
		vi.mocked(organizationadminmembersListStaff).mockReset();
	});

	function renderTab(): QueryClient {
		const client = new QueryClient({
			defaultOptions: { queries: { retry: false }, mutations: { retry: false } }
		});
		renderView(client);
		return client;
	}

	function renderView(client: QueryClient) {
		return render(QueryClientTestWrapper, {
			props: {
				client,
				component: StaffTab,
				componentProps: { organization, isOwner: true }
			}
		});
	}

	it('cannot be closed while the save is pending', async () => {
		arrangeSilentRefetch();
		const answer = arrangeSlowSave();
		renderTab();
		const user = userEvent.setup();
		await grantAndSave(user);

		expect(screen.getByRole('button', { name: 'Saving...' })).toBeDisabled();
		expect(screen.queryByRole('button', { name: 'Close' })).not.toBeInTheDocument();
		await user.keyboard('{Escape}');
		await clickOverlay(user);
		expect(screen.getByRole('dialog')).toBeInTheDocument();

		answer();
		await closed();
	});

	it('closes on an outside click when no save is pending', async () => {
		arrangeSilentRefetch();
		renderTab();
		const user = userEvent.setup();
		await user.click(await editButton());
		await screen.findByRole('dialog');

		await clickOverlay(user);

		await closed();
	});

	it('reopens on the saved permissions before the list is refetched', async () => {
		arrangeSilentRefetch();
		renderTab();
		const user = userEvent.setup();
		await grantAndSave(user);
		await closed();

		await user.click(await editButton());
		expect(checkbox()).toBeChecked();
	});

	it('writes the saved permissions into the lists cached for other searches', async () => {
		arrangeSilentRefetch();
		const client = renderTab();
		const otherSearch = ['organization', 'test-org', 'staff', 'ada'];
		client.setQueryData(otherSearch, staffList(false).data);
		const user = userEvent.setup();
		await grantAndSave(user);
		await closed();

		expect(client.getQueryData(otherSearch)).toEqual(staffList(true).data);
	});

	it('closes without reporting a failed save when the refetch fails', async () => {
		vi.mocked(organizationadminmembersListStaff)
			.mockResolvedValueOnce(staffList(false))
			.mockResolvedValue({ data: undefined, error: {} } as unknown as ListResponse);
		renderTab();
		const user = userEvent.setup();
		await grantAndSave(user);
		await closed();

		expect(alert).not.toHaveBeenCalled();
	});

	it('writes a save that ends after an organization switch into the list it was made for', async () => {
		arrangeSilentRefetch();
		const answer = arrangeSlowSave();
		const client = new QueryClient({
			defaultOptions: { queries: { retry: false }, mutations: { retry: false } }
		});
		const view = renderView(client);
		const otherList = ['organization', 'other-org', 'staff', ''];
		client.setQueryData(otherList, staffList(false).data);
		const user = userEvent.setup();
		await grantAndSave(user);

		await view.rerender({
			client,
			component: StaffTab,
			componentProps: {
				organization: { slug: 'other-org' } as unknown as OrganizationAdminDetailSchema,
				isOwner: true
			}
		});
		answer();
		await closed();

		expect(client.getQueryData(otherList)).toEqual(staffList(false).data);
		expect(client.getQueryData(['organization', 'test-org', 'staff', ''])).toEqual(
			staffList(true).data
		);
	});
});
