import { render, screen } from '@testing-library/svelte';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClient } from '@tanstack/svelte-query';
import QueryClientTestWrapper from '$lib/test-utils/QueryClientTestWrapper.svelte';
import type { MembershipRecordSchema } from '$lib/api/generated/types.gen';
import { formatDateTime } from '$lib/utils/date';
import { makeUnlinked } from './person-fixtures';

vi.mock('$env/dynamic/public', () => ({ env: { PUBLIC_API_URL: '' } }));
vi.mock('$lib/api/client', () => ({ client: {} }));

const sdk = vi.hoisted(() => ({ list: vi.fn(), get: vi.fn() }));
vi.mock('$lib/api', () => ({
	organizationadminmemberregisterListMemberRegister: sdk.list,
	organizationadminmemberregisterGetMemberRegisterRecord: sdk.get
}));

import PersonPeriods from './PersonPeriods.svelte';

const AT = '2026-05-01T18:30:00Z';
const DAY: Partial<MembershipRecordSchema> = {
	kind: 'temporary',
	source: 'ticket',
	accepted_at: AT,
	acceptance_method: 'check_in'
};

const ok = (data: unknown) => ({ data, error: undefined, response: { status: 200 } });

/** An account-less entry: the list is itself plus what was merged into it (nothing). */
function renderPeriods(record: MembershipRecordSchema): void {
	render(QueryClientTestWrapper, {
		props: {
			client: new QueryClient({ defaultOptions: { queries: { retry: false } } }),
			component: PersonPeriods as never,
			componentProps: { record, slug: 'acme', accessToken: 'tok' }
		}
	});
}

beforeEach(() => {
	sdk.list.mockReset().mockResolvedValue(ok({ count: 0, results: [] }));
	sdk.get.mockReset();
});

describe('acceptance line of a period', () => {
	it('says accepted, with date and time, for the own code', async () => {
		renderPeriods(makeUnlinked(DAY));
		expect(await screen.findByTestId('person-period-acceptance')).toHaveTextContent(
			`Accepted at the check-in on ${formatDateTime(AT)}`
		);
	});

	it('says informed by staff, never accepted, for check_in_staff', async () => {
		renderPeriods(makeUnlinked({ ...DAY, acceptance_method: 'check_in_staff' }));
		expect(await screen.findByTestId('person-period-acceptance')).toHaveTextContent(
			`Checked in on ${formatDateTime(AT)}, informed by staff`
		);
		expect(screen.getByTestId('person-period-acceptance')).not.toHaveTextContent(/accept/i);
	});

	it.each([null, 'something_new'])('adds nothing for method %s', async (method) => {
		renderPeriods(makeUnlinked({ ...DAY, acceptance_method: method as never }));
		await screen.findByTestId('person-period');
		expect(screen.queryByTestId('person-period-acceptance')).not.toBeInTheDocument();
	});
});
