import { render, screen, waitFor } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { tick } from 'svelte';
import * as m from '$lib/paraglide/messages.js';
import AttendeeNameSharingSection from './AttendeeNameSharingSection.svelte';

type Callback = (o: {
	result: { type: string; data?: unknown };
	update: () => Promise<void>;
}) => Promise<void>;
const holder = vi.hoisted(() => ({
	pending: null as null | (() => Promise<void> | undefined),
	update: null as null | (() => Promise<void>)
}));

vi.mock('$app/forms', () => ({
	enhance: (
		form: HTMLFormElement,
		submit: (o: { cancel: () => void }) => Callback | void | undefined
	) => {
		const onSubmit = (e: Event) => {
			e.preventDefault();
			const callback = submit({ cancel: () => undefined });
			// The test decides when the request "returns".
			holder.pending = () =>
				callback?.({
					result: { type: 'success', data: { shared: false } },
					update: () => (holder.update ? holder.update() : Promise.resolve())
				});
		};
		form.addEventListener('submit', onSubmit);
		return { destroy: () => form.removeEventListener('submit', onSubmit) };
	}
}));

const label = () => m['accountPrivacyPage.attendeeNames.label']();

beforeEach(() => {
	holder.pending = null;
	holder.update = null;
});

async function saveOff(user: ReturnType<typeof userEvent.setup>): Promise<void> {
	await user.click(screen.getByRole('checkbox', { name: label() }));
	await user.click(
		screen.getByRole('button', { name: m['accountPrivacyPage.attendeeNames.save']() })
	);
}

describe('AttendeeNameSharingSection', () => {
	it('disables the checkbox while the save request is pending', async () => {
		const user = userEvent.setup();
		render(AttendeeNameSharingSection, { props: { shared: true } });
		const box = screen.getByRole('checkbox', { name: label() });
		await user.click(box);
		await user.click(
			screen.getByRole('button', { name: m['accountPrivacyPage.attendeeNames.save']() })
		);
		expect(box).toBeDisabled();
		await holder.pending?.();
		await waitFor(() => expect(box).toBeEnabled());
	});

	it('shows the new saved value after a successful save and a reload of the prop', async () => {
		const user = userEvent.setup();
		const { rerender } = render(AttendeeNameSharingSection, { props: { shared: true } });
		const box = screen.getByRole('checkbox', { name: label() });
		await user.click(box);
		await user.click(
			screen.getByRole('button', { name: m['accountPrivacyPage.attendeeNames.save']() })
		);
		await holder.pending?.();
		// The reloaded page data now says "off".
		await rerender({ shared: false });
		expect(screen.getByRole('checkbox', { name: label() })).toHaveAttribute(
			'aria-checked',
			'false'
		);
		// A later reload to "on" (e.g. changed in another tab) is followed, not masked by a stale override.
		await rerender({ shared: true });
		expect(screen.getByRole('checkbox', { name: label() })).toHaveAttribute('aria-checked', 'true');
	});

	it('keeps showing the saved value while the page data reloads (no flicker)', async () => {
		const user = userEvent.setup();
		render(AttendeeNameSharingSection, { props: { shared: true } });
		let finishReload: () => void = () => undefined;
		holder.update = () => new Promise<void>((resolve) => (finishReload = resolve));
		await saveOff(user);
		const done = holder.pending?.();
		// The save answered "off"; the reload has not brought the new prop yet.
		await tick();
		await tick();
		expect(screen.getByRole('checkbox', { name: label() })).toHaveAttribute(
			'aria-checked',
			'false'
		);
		finishReload();
		await done;
	});

	it('keeps the confirmed value when the reload cannot read the choice', async () => {
		const user = userEvent.setup();
		const { rerender } = render(AttendeeNameSharingSection, { props: { shared: true } });
		holder.update = async () => {
			await rerender({ shared: null });
		};
		await saveOff(user);
		await holder.pending?.();
		const box = screen.getByRole('checkbox', { name: label() });
		expect(box).toHaveAttribute('aria-checked', 'false');
		expect(screen.queryByText(m['accountPrivacyPage.attendeeNames.loadError']())).toBeNull();
	});
});
