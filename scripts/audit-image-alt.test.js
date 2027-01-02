// @vitest-environment node
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { expect, it } from 'vitest';

const PASS = [
	'<img {src} {alt} />',
	'<img {src} {alt} title="it\'s ok" />',
	'<img {src} alt={x} />',
	'<img {src} alt="text" />',
	'<img {src} alt="" />'
];
const FAIL = [
	'<img {src} />',
	'<img {src} title={alt} />',
	'<img {src} title="Cover for {alt}" />',
	"<img {src} title='Cover for {alt}' />"
];

it('reports exactly the images without an alt attribute', () => {
	const dir = mkdtempSync(join(tmpdir(), 'audit-alt-'));
	try {
		mkdirSync(join(dir, 'src'));
		writeFileSync(join(dir, 'src/a.svelte'), [...PASS, ...FAIL].join('\n'));
		const run = spawnSync(
			resolve('node_modules/.bin/tsx'),
			[resolve('scripts/audit-image-alt.ts')],
			{ cwd: dir, encoding: 'utf8' }
		);
		const lines = [...run.stderr.matchAll(/a\.svelte:(\d+)/g)].map((m) => Number(m[1]));
		expect(lines).toEqual(FAIL.map((_, i) => PASS.length + i + 1));
		expect(run.status).toBe(1);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});
