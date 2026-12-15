#!/usr/bin/env bash
# Check that no source file exceeds the maximum line count.
# Usage: ./scripts/check-file-length.sh [svelte_max] [ts_max]
# Defaults: 750 (Svelte), 500 (TypeScript/JS)
#
# Excluded:
#   - src/lib/api/generated/   (auto-generated API client)
#   - src/lib/paraglide/       (auto-generated i18n)
#   - src/lib/data/            (static data files)
#   - *.test.ts, *.spec.ts     (test files)
#   - *.d.ts                   (type declarations)
#
# Per-file cap overrides: see max_for() below. An override raises the cap for
# one file (with rationale) instead of un-gating it entirely (#557).

set -e

SVELTE_MAX=${1:-750}
TS_MAX=${2:-500}
FAILED=0

# Per-file cap overrides — the only sanctioned way for a file to exceed the
# default cap. Each entry needs a rationale; the override IS the ceiling
# (no hardcoded current line counts).
#   auth.svelte.ts → 730: token race guards + single-flight refresh thread all
#   state through one class; split rejected twice as invariant-threatening
#   (#544 Task 12/13 analyses, #557). Raised 550→620 for the bootstrap gate +
#   interrupted-rotation retry (#596) — both must share the store's settle
#   points (setAccessToken/logout), so they belong to the same class.
#   Raised 620→730 for the transient user/permissions retry + single-flight
#   hydrate + session-generation guard (#1207): its single pending timer is cancelled by logout() and gated by _isLoggingOut, so it
#   lives in the class too (pure classification is split into auth-transient.ts).
#   events/[org_slug]/[event_slug]/+page.svelte → 770: the public event page wires
#   checkout, cart, dialogs and every section into one load/state scope; the
#   "On this page" nav (#1493) needs that scope's derived flags. Raised 750→770.
#   designer-controller.svelte.ts → 540: the sector-block arranger unifies every
#   pointer/keyboard/drag handler with the editable transform/shape/stage/selection
#   state and the world↔canvas frame they all read and mutate. Splitting the
#   handlers from that state threads it through closures and breaks single
#   ownership (same rationale as auth.svelte.ts). Raised to fit the snap-on-drop
#   drag fix (blocks were trailing the cursor when snap was on).
#   utils/date.ts → 670: CLAUDE.md + the ESLint toLocale* ban route ALL
#   human-facing date formatting through this one file, so every formatter must
#   live here — splitting it would weaken that single-entry-point contract.
#   Roughly half the length is JSDoc documenting non-obvious CLDR/Intl behavior
#   (#812: interval-pattern suffix probe, pt-BR pattern selection, DST range
#   branches) that must stay next to the code it explains. Raised 570→650 for
#   the shared relative-time engine (#826): calendar-day counting + unit ladder
#   behind getRSVPDeadlineRelative/formatRelativeTime, with the DST fall-back
#   and numeric:'auto' idiom behavior documented in place per the same rule.
#   Raised 650→670 for the conditional-year event date formatter (#1285).
#   invitations/+page.server.ts → 520: eight form actions, each with its own
#   401/validation/failure copy; every user-facing string now goes through
#   Paraglide (prettier wraps the m[...]() calls), which pushed it just past 500.
max_for() {
    case "$1" in
        src/lib/stores/auth.svelte.ts) echo 730 ;;
        src/lib/components/venues/designer/designer-controller.svelte.ts) echo 540 ;;
        src/lib/utils/date.ts) echo 670 ;;
        'src/routes/(public)/events/[org_slug]/[event_slug]/+page.svelte') echo 770 ;;
        'src/routes/(auth)/org/[slug]/admin/events/[event_id]/invitations/+page.server.ts') echo 520 ;;
        *) echo "$2" ;;
    esac
}

# Check Svelte files
while IFS= read -r -d '' file; do
    lines=$(wc -l < "$file")
    max=$(max_for "$file" "$SVELTE_MAX")
    if [ "$lines" -gt "$max" ]; then
        echo "❌ $file has $lines lines (max: $max)"
        FAILED=1
    fi
done < <(find src -name "*.svelte" \
    -not -path "*/api/generated/*" \
    -not -path "*/paraglide/*" \
    -print0)

# Check TypeScript/JavaScript files
while IFS= read -r -d '' file; do
    lines=$(wc -l < "$file")
    max=$(max_for "$file" "$TS_MAX")
    if [ "$lines" -gt "$max" ]; then
        echo "❌ $file has $lines lines (max: $max)"
        FAILED=1
    fi
done < <(find src \( -name "*.ts" -o -name "*.js" \) \
    -not -name "*.test.ts" \
    -not -name "*.spec.ts" \
    -not -name "*.test.js" \
    -not -name "*.spec.js" \
    -not -name "*.d.ts" \
    -not -path "*/api/generated/*" \
    -not -path "*/paraglide/*" \
    -not -path "*/data/*" \
    -print0)

if [ "$FAILED" -eq 0 ]; then
    echo "✅ All files are within line limits (Svelte: $SVELTE_MAX, TS/JS: $TS_MAX)."
fi

exit $FAILED
