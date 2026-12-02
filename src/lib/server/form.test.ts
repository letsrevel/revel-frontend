import { describe, expect, it } from 'vitest';
import { textField } from './form';

describe('textField', () => {
	it('returns the string value of a field', () => {
		const fd = new FormData();
		fd.set('code', '123456');
		expect(textField(fd, 'code')).toBe('123456');
	});

	it('returns an empty string for a missing field or a file', () => {
		const fd = new FormData();
		fd.set('upload', new File(['x'], 'x.txt'));
		expect(textField(fd, 'missing')).toBe('');
		expect(textField(fd, 'upload')).toBe('');
	});
});
