import { test, expect } from '../../support/fixtures';
import { createTicketedEvent, uniqueName } from '../../support/factories';
import { ApiError, API_URL, fetchWithRetry, obtainTokenPair } from '../../support/api';
import { PERSONAS } from '../../support/personas';
import { toDatetimeLocal } from '../../support/member-register';
import { gotoHydrated, waitForClientAuth } from '../../support/navigation';

// #1403 — a schedule session entered as "3 Hours" must be stored as 180 minutes,
// and show as "3 Hours" again after a reload.
//
// Isolation: the test API-arranges its own non-ticketed event.

interface ScheduleSession {
	title: string;
	duration_minutes?: number | null;
}

async function savedSchedule(eventId: string): Promise<ScheduleSession[]> {
	const { access } = await obtainTokenPair(PERSONAS.owner.email, PERSONAS.owner.password);
	const response = await fetchWithRetry(`${API_URL}/api/events/${eventId}`, {
		headers: { Authorization: `Bearer ${access}` }
	});
	if (!response.ok) {
		throw new ApiError(response.status, 'GET', `/api/events/${eventId}`, await response.text());
	}
	const body = (await response.json()) as { schedule?: ScheduleSession[] };
	return body.schedule ?? [];
}

test.describe('J10 schedule duration units @p2', () => {
	test('a session entered as 3 hours is saved as 180 minutes', async ({ asOwner }) => {
		const event = await createTicketedEvent({
			freeTier: false,
			event: { requires_ticket: false }
		});
		const page = asOwner;
		await gotoHydrated(page, `/org/${event.orgSlug}/admin/events/${event.id}/edit`);
		await waitForClientAuth(page);

		await expect(page.getByRole('heading', { name: 'Schedule', exact: true })).toBeVisible();
		await page.getByRole('button', { name: 'Add session' }).click();
		const sessionTitle = uniqueName('Workshop');
		await page.getByLabel('Session title').fill(sessionTitle);
		// The factory event starts +7 days out; place the session an hour in.
		const sessionStart = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000 + 60 * 60 * 1000);
		await page.getByLabel('Starts at').fill(toDatetimeLocal(sessionStart));

		await page.getByLabel('Duration', { exact: true }).fill('3');
		await page.getByLabel('Duration unit').click();
		await page.getByRole('option', { name: 'Hours' }).click();
		await expect(page.getByLabel('Duration unit')).toHaveText('Hours');

		await page.getByRole('button', { name: 'Save', exact: true }).first().click();
		await expect(page.getByText('Event updated successfully!')).toBeVisible({ timeout: 20_000 });

		const schedule = await savedSchedule(event.id);
		expect(schedule.find((s) => s.title === sessionTitle)?.duration_minutes).toBe(180);

		await page.reload();
		await waitForClientAuth(page);
		await expect(page.getByLabel('Duration', { exact: true })).toHaveValue('3', {
			timeout: 15_000
		});
		await expect(page.getByLabel('Duration unit')).toHaveText('Hours');
	});
});
