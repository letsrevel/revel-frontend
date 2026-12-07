import { render, screen } from '@testing-library/svelte';
import { describe, it, expect, vi } from 'vitest';
import WhitelistEntryCard from './WhitelistEntryCard.svelte';
import WhitelistRequestCard from './WhitelistRequestCard.svelte';
import type { WhitelistEntrySchema, WhitelistRequestSchema } from '$lib/api/generated/types.gen';

const email = `${'a'.repeat(60)}@example.com`;

/** REGRESSION GUARD (#1383): long values wrap instead of widening the page. */
describe('blacklist whitelist cards wrap long values', () => {
	it('entry card', () => {
		const entry = {
			user_display_name: 'N',
			user_email: email,
			matched_entries_count: 1
		} as unknown as WhitelistEntrySchema;
		const { container } = render(WhitelistEntryCard, { props: { entry, onRemove: vi.fn() } });
		expect(screen.getByText(email).className).toContain('[overflow-wrap:anywhere]');
		expect(screen.getByRole('heading', { level: 3 }).className).toContain(
			'[overflow-wrap:anywhere]'
		);
		expect((container.firstElementChild as HTMLElement).className).toContain('min-w-0');
	});
	it('request card', () => {
		const request = {
			user_display_name: 'N',
			user_email: email,
			message: email,
			status: 'pending',
			matched_entries_count: 1
		} as unknown as WhitelistRequestSchema;
		const { container } = render(WhitelistRequestCard, {
			props: { request, onApprove: vi.fn(), onReject: vi.fn() }
		});
		expect(screen.getAllByText(email)).toHaveLength(2);
		for (const el of screen.getAllByText(email))
			expect(el.className).toContain('[overflow-wrap:anywhere]');
		expect(screen.getByRole('heading', { level: 3 }).className).toContain(
			'[overflow-wrap:anywhere]'
		);
		expect((container.firstElementChild as HTMLElement).className).toContain('min-w-0');
	});
});
