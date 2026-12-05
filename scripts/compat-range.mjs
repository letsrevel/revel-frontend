#!/usr/bin/env node
// Reads the backend compatibility range from package.json (`revel.backend`),
// validates it and prints it. With `--label`, prints the OCI image label
// `io.letsrevel.requires.backend=<range>` for docker/build-push-action.
// The deploy tool (revelctl, infra#106) parses the same grammar.
//
// Grammar: 1 to 4 comparators separated by ASCII spaces (leading and trailing
// spaces allowed). Each comparator is one of >=, >, <=, <, == directly followed
// by a version X.Y.Z (ASCII digits only, no 'v' prefix, no prerelease suffix).
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const LABEL_NAME = 'io.letsrevel.requires.backend';

const COMPARATOR = /^(>=|>|<=|<|==)([0-9]+)\.([0-9]+)\.([0-9]+)$/;
const MAX_COMPARATORS = 4;

/**
 * @param {string} text
 * @returns {Array<[string, [number, number, number]]>}
 */
export function parseRange(text) {
	if (typeof text !== 'string') throw new Error('range must be a string');
	const parts = text.replace(/^ +| +$/g, '').split(/ +/);
	if (parts.length === 1 && parts[0] === '') throw new Error('range is empty');
	if (parts.length > MAX_COMPARATORS) {
		throw new Error(`range has ${parts.length} comparators (maximum ${MAX_COMPARATORS})`);
	}
	return parts.map((part) => {
		const m = COMPARATOR.exec(part);
		if (!m) throw new Error(`bad comparator "${part}" (expected OPX.Y.Z, e.g. ">=3.7.0")`);
		return [m[1], [Number(m[2]), Number(m[3]), Number(m[4])]];
	});
}

function main(argv) {
	const args = argv.slice(2);
	const label = args.includes('--label');
	const i = args.indexOf('--package');
	const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
	const path = i >= 0 ? args[i + 1] : resolve(root, 'package.json');
	if (!path) {
		console.error('compat-range: --package needs a path');
		return 1;
	}
	let range;
	try {
		range = JSON.parse(readFileSync(path, 'utf8'))?.revel?.backend;
	} catch (e) {
		console.error(`compat-range: cannot read ${path}: ${e.message}`);
		return 1;
	}
	if (range === undefined) {
		console.error(`compat-range: ${path} has no "revel.backend" key`);
		return 1;
	}
	try {
		parseRange(range);
	} catch (e) {
		console.error(`compat-range: invalid revel.backend ${JSON.stringify(range)}: ${e.message}`);
		return 1;
	}
	console.log(label ? `${LABEL_NAME}=${range}` : range);
	return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
	process.exitCode = main(process.argv);
}
