import { render, screen } from '@testing-library/svelte';
import { describe, it, expect, vi } from 'vitest';
import EventTaxSection from './EventTaxSection.svelte';

// #830 (BE #869): the VAT-country mismatch warning is computed by the server
// (EventDetailSchema.vat_country_mismatch) and only shown here.
describe('EventTaxSection — server VAT readout', () => {
	function renderSection(effectiveVatCountry: string, vatCountryMismatch: boolean) {
		render(EventTaxSection, {
			props: {
				bare: true,
				formData: {},
				effectiveVatCountry,
				vatCountryMismatch,
				onUpdate: vi.fn()
			}
		});
	}

	it('shows the server-computed mismatch warning with the effective country', () => {
		renderSection('DE', true);

		expect(screen.getByText("VAT country differs from your organization's")).toBeInTheDocument();
		expect(screen.getByText(/taxed in DE/i)).toBeInTheDocument();
	});

	it('shows no warning when the flag is false', () => {
		renderSection('AT', false);

		expect(screen.getByText(/Effective VAT country: AT/i)).toBeInTheDocument();
		expect(screen.queryByText(/differs from your organization/i)).not.toBeInTheDocument();
	});
});
