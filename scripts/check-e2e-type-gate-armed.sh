#!/usr/bin/env bash
# Assert that the E2E type gate (`make types-e2e`) can actually fail: a spec that
# calls a support helper with a wrong argument must be reported. A tsconfig whose
# "include" stops covering tests/e2e would otherwise stay green (#976).

set -uo pipefail

CANARY="tests/e2e/journeys/__e2e_type_gate_canary__.spec.ts"

cleanup() {
	rm -f "$CANARY"
}
trap cleanup EXIT INT TERM

cat >"$CANARY" <<'CANARY_EOF'
// Temporary canary written by scripts/check-e2e-type-gate-armed.sh. If you are
// seeing this file in a diff, a type-gate run was interrupted: delete it.
import { createVerifiedUser } from '../support/factories';

export const typeGateCanary = () => createVerifiedUser(42);
CANARY_EOF

output=$(pnpm exec tsc -p tests/e2e/tsconfig.json --pretty false 2>&1)

# TS2345: the wrong argument. Any other error would not prove the signature was checked.
if ! grep -q "^$CANARY(.*error TS2345" <<<"$output"; then
	echo "❌ E2E type gate is DISARMED: no error reported for $CANARY"
	echo "--- tsc output (tail) ---"
	tail -5 <<<"$output"
	exit 1
fi

echo "✓ E2E type gate is armed (a wrong signature in a spec is caught)"
