/**
 * #1479: `/org/null` and `/events/undefined` answer 404 without an API call.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const api = vi.hoisted(() => ({
	organizationGetOrganization: vi.fn(),
	eventpublicdetailsGetEvent: vi.fn(),
	pollGetPoll: vi.fn()
}));
vi.mock('$lib/api', async (importOriginal) => ({
	...(await importOriginal<typeof import('$lib/api')>()),
	...api
}));
vi.mock('$lib/api/generated/sdk.gen', async (importOriginal) => ({
	...(await importOriginal<typeof import('$lib/api/generated/sdk.gen')>()),
	...api,
	organizationadmincoreVerifyContactEmail: vi.fn()
}));
vi.mock('$lib/server/features', () => ({ getTurnstileSiteKey: vi.fn(async () => null) }));
vi.mock('$lib/server/logger', () => ({
	log: { warning: vi.fn(), error: vi.fn(), debug: vi.fn(), info: vi.fn() }
}));

import { isMissingParam } from './missing-slug';
import { loadOrgPage } from './org-page';
import { load as pollLoad } from '../../routes/(public)/org/[slug]/polls/[id]/+page.server';
import { load as eventLoad } from '../../routes/(public)/events/[id]/+page.server';
import { load as resourcesLoad } from '../../routes/(public)/org/[slug]/resources/+page.server';
import { load as membershipLoad } from '../../routes/(public)/org/[slug]/membership/+page.server';
import { load as questionnaireLoad } from '../../routes/(public)/org/[slug]/questionnaire/[id]/+page.server';
import { load as verifyLoad } from '../../routes/(public)/org/[slug]/verify-contact-email/+page.server';

function loadEvent(value: string): never {
	const url = new URL(`https://letsrevel.io/org/${value}`);
	return {
		params: { slug: value, id: value },
		locals: { user: null, tenant: null },
		fetch: vi.fn(),
		url,
		request: new Request(url),
		setHeaders: vi.fn(),
		cookies: { get: () => undefined }
	} as never;
}

const loaders: [string, (value: string) => unknown][] = [
	['/org/[slug]', (value) => loadOrgPage(loadEvent(value), value)],
	['/org/[slug]/polls/[id]', (value) => pollLoad(loadEvent(value))],
	['/events/[id]', (value) => eventLoad(loadEvent(value))],
	['/org/[slug]/resources', (value) => resourcesLoad(loadEvent(value))],
	['/org/[slug]/membership', (value) => membershipLoad(loadEvent(value))],
	['/org/[slug]/questionnaire/[id]', (value) => questionnaireLoad(loadEvent(value))],
	['/org/[slug]/verify-contact-email', (value) => verifyLoad(loadEvent(value))]
];

describe('isMissingParam', () => {
	it('refuses only the exact values', () => {
		expect(['null', 'undefined'].map(isMissingParam)).toEqual([true, true]);
		expect(['undefined-events', 'null-party', 'Null', ''].map(isMissingParam)).toEqual([
			false,
			false,
			false,
			false
		]);
	});
});

describe.each(loaders)('%s with a missing param', (_route, load) => {
	beforeEach(() => vi.clearAllMocks());

	it.each(['null', 'undefined'])('answers 404 for "%s" without an API call', async (value) => {
		await expect(async () => await load(value)).rejects.toMatchObject({ status: 404 });
		expect(api.organizationGetOrganization).not.toHaveBeenCalled();
		expect(api.eventpublicdetailsGetEvent).not.toHaveBeenCalled();
		expect(api.pollGetPoll).not.toHaveBeenCalled();
	});
});
