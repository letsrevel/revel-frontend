import { render, screen } from '@testing-library/svelte';
import { userEvent } from '@testing-library/user-event';
import { describe, it, expect, vi } from 'vitest';
import SaveBar from './SaveBar.svelte';

const base = { isSaving: false, onSave: vi.fn(), onSaveAndExit: vi.fn() };

describe.each(['rail', 'bar'] as const)('SaveBar (%s): preview and publish', (variant) => {
	it('renders a Preview link that opens a new tab', () => {
		render(SaveBar, { props: { ...base, variant, previewHref: '/events/acme/party' } });
		const link = screen.getByRole('link', { name: /^Preview/ });
		expect(link.getAttribute('href')).toBe('/events/acme/party');
		expect(link.getAttribute('target')).toBe('_blank');
		expect(link.getAttribute('rel')).toBe('noopener noreferrer');
		expect(link).toHaveAccessibleName('Preview (opens in a new tab)');
	});

	it('Publish calls onPublish and is disabled while publishing', async () => {
		const onPublish = vi.fn();
		const { rerender } = render(SaveBar, { props: { ...base, variant, onPublish } });
		await userEvent.click(screen.getByRole('button', { name: 'Publish event' }));
		expect(onPublish).toHaveBeenCalledOnce();
		await rerender({ ...base, variant, onPublish, publishing: true });
		expect(screen.getByRole('button', { name: 'Publish event' })).toBeDisabled();
	});

	it('blocks Publish while there are unsaved changes or a save is running', async () => {
		const onPublish = vi.fn();
		const { rerender } = render(SaveBar, { props: { ...base, variant, onPublish, isDirty: true } });
		const publish = screen.getByRole('button', { name: 'Publish event' });
		expect(publish).toBeDisabled();
		expect(publish).toHaveAccessibleDescription('Save your changes before you publish.');

		await rerender({ ...base, variant, onPublish, isDirty: false, isSaving: true });
		expect(screen.getByRole('button', { name: 'Publish event' })).toBeDisabled();

		await rerender({ ...base, variant, onPublish, isDirty: false, isSaving: false });
		expect(screen.getByRole('button', { name: 'Publish event' })).toBeEnabled();
		expect(screen.queryByText('Save your changes before you publish.')).toBeNull();
	});

	it('has no Publish button without onPublish, and no Preview without previewHref', () => {
		render(SaveBar, { props: { ...base, variant } });
		expect(screen.queryByRole('button', { name: 'Publish event' })).toBeNull();
		expect(screen.queryByRole('link', { name: /Preview/ })).toBeNull();
		expect(screen.queryByTestId('save-bar-publish-row')).toBeNull();
	});

	it('create mode never shows Preview or Publish', () => {
		render(SaveBar, {
			props: { ...base, variant, mode: 'create', previewHref: '/x', onPublish: vi.fn() }
		});
		expect(screen.queryByRole('link', { name: /Preview/ })).toBeNull();
		expect(screen.queryByRole('button', { name: 'Publish event' })).toBeNull();
	});

	it('tab order is Save & Exit, Save, Preview, Publish', async () => {
		render(SaveBar, {
			props: { ...base, variant, previewHref: '/events/acme/party', onPublish: vi.fn() }
		});
		const order = ['Save & Exit', 'Save', /^Preview/, 'Publish event'];
		const user = userEvent.setup();
		for (const name of order) {
			await user.tab();
			const active = document.activeElement as HTMLElement;
			expect(active).toHaveAccessibleName(name);
		}
	});
});

describe.each(['rail', 'bar'] as const)('SaveBar (%s): showSave=false', (variant) => {
	it('hides Save and Save & Exit but keeps Preview and Publish', () => {
		render(SaveBar, {
			props: { ...base, variant, showSave: false, previewHref: '/x', onPublish: vi.fn() }
		});
		expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
		expect(screen.queryByRole('button', { name: 'Save & Exit' })).toBeNull();
		expect(screen.getByRole('link', { name: /^Preview/ })).toBeTruthy();
		expect(screen.getByRole('button', { name: 'Publish event' })).toBeTruthy();
	});
});
