import { render, screen } from '@testing-library/svelte';
import { describe, it, expect, vi } from 'vitest';
import PermissionsEditor from './PermissionsEditor.svelte';

const staff = {
	user: { first_name: 'A', last_name: 'B', email: 'a@b.test' },
	permissions: { default: { manage_webhooks: true } }
};

function setup(webhooksEnabled?: boolean) {
	render(PermissionsEditor, {
		staff: staff as never,
		open: true,
		onClose: vi.fn(),
		onSave: vi.fn(),
		...(webhooksEnabled === undefined ? {} : { webhooksEnabled })
	});
}

describe('PermissionsEditor manage_webhooks', () => {
	it('is offered, and reflects the grant, when the flag is on', () => {
		setup(true);
		const box = screen.getByRole('checkbox', { name: 'Manage Webhooks' });
		expect(box.getAttribute('aria-checked')).toBe('true');
	});

	it('is hidden when the flag is off or unknown', () => {
		setup(false);
		expect(screen.queryByRole('checkbox', { name: 'Manage Webhooks' })).toBeNull();
	});

	it('is hidden by default', () => {
		setup();
		expect(screen.queryByRole('checkbox', { name: 'Manage Webhooks' })).toBeNull();
	});
});
