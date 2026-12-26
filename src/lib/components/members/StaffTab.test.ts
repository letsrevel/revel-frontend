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

/** The first list call answers at once; the refetch after a save waits for `answer`. */
function arrangeRefetch() {
	let answer!: (response: ListResponse) => void;
	vi.mocked(organizationadminmembersListStaff)
		.mockResolvedValueOnce(staffList(false))
		.mockImplementationOnce(
			() =>
				new Promise<ListResponse>((resolve) => {
					answer = resolve;
				}) as unknown as ReturnType<typeof organizationadminmembersListStaff>
		);
	return (response: ListResponse) => answer(response);
}

const editButton = () => screen.findByRole('button', { name: 'Edit permissions for Ada Byron' });
const checkbox = () => screen.getByRole('checkbox', { name: 'Manage Members' });

async function grantAndSave(user: ReturnType<typeof userEvent.setup>) {
	await user.click(await editButton());
	await user.click(await screen.findByRole('checkbox', { name: 'Manage Members' }));
	await user.click(screen.getByRole('button', { name: 'Save Changes' }));
	await waitFor(() => expect(organizationadminmembersListStaff).toHaveBeenCalledTimes(2));
}

describe('StaffTab permissions save', () => {
	beforeEach(() => {
		document.body.style.pointerEvents = '';
		vi.clearAllMocks();
		vi.stubGlobal('alert', vi.fn());
		vi.mocked(organizationadminmembersUpdateStaffPermissions).mockResolvedValue({
			data: {},
			error: undefined
		} as unknown as Awaited<ReturnType<typeof organizationadminmembersUpdateStaffPermissions>>);
	});

	function renderTab() {
		const client = new QueryClient({
			defaultOptions: { queries: { retry: false }, mutations: { retry: false } }
		});
		render(QueryClientTestWrapper, {
			props: {
				client,
				component: StaffTab,
				componentProps: { organization, isOwner: true }
			}
		});
	}

	afterEach(() => {
		vi.unstubAllGlobals();
		vi.mocked(organizationadminmembersListStaff).mockReset();
	});

	it('keeps the editor open and saving until the list is fresh', async () => {
		const answer = arrangeRefetch();
		renderTab();
		const user = userEvent.setup();
		await grantAndSave(user);

		expect(screen.getByRole('dialog')).toBeInTheDocument();
		expect(screen.getByRole('button', { name: 'Saving...' })).toBeDisabled();

		answer(staffList(true));
		await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

		await user.click(await editButton());
		expect(checkbox()).toBeChecked();
	});

	it('gives a reopened editor the fresh permissions, and leaves it open', async () => {
		const answer = arrangeRefetch();
		renderTab();
		const user = userEvent.setup();
		await grantAndSave(user);

		await user.keyboard('{Escape}');
		await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
		await user.click(await editButton());
		expect(checkbox()).not.toBeChecked();
		expect(screen.getByRole('button', { name: 'Save Changes' })).toBeEnabled();

		answer(staffList(true));
		await waitFor(() => expect(checkbox()).toBeChecked());
		expect(screen.getByRole('dialog')).toBeInTheDocument();
	});

	it('closes without reporting a failed save when the refetch fails', async () => {
		const answer = arrangeRefetch();
		renderTab();
		const user = userEvent.setup();
		await grantAndSave(user);

		answer({ data: undefined, error: {} } as unknown as ListResponse);
		await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
		expect(alert).not.toHaveBeenCalled();
	});
});
