#!/bin/sh
set -eu

# Layer 2/3 OSS Wall for freewill:
# 1. Zero GitHub Actions workflows (.github/workflows/)
# 2. package.blood and package.lock NEVER depend on higher-layer or sibling repos
#    (bloodspine, getzeny, eddy, stucky, yaptocash, scaly, decisions, bloodbot)
#    to prevent circular dependencies with bloodspine and keep OSS pure.
# 3. src/ code NEVER imports or calls those namespaces.

if [ -d ".github/workflows" ]; then
    echo "LAYER WALL VIOLATION: .github/workflows/ is forbidden (use clot local CI)" >&2
    exit 1
fi

FORBIDDEN_DEPS="bloodspine|getzeny|eddy|stucky|yaptocash|scaly|decisions|bloodbot"

# Check package.blood and package.lock for any forbidden dependency declaration or repo URL
if grep -En "(name:[[:space:]]*\"(${FORBIDDEN_DEPS})([._\"])|url:[[:space:]]*\"[^\"]*(${FORBIDDEN_DEPS}))" package.blood package.lock 2>/dev/null; then
    echo "LAYER WALL VIOLATION: forbidden dependency in package.blood or package.lock" >&2
    exit 1
fi

# Strip // comments and double-quoted string literals from src/*.blood before checking
# for qualified namespace references or import/use statements into forbidden layers.
VIOLATIONS=$(awk '
{
    line = $0
    sub(/\/\/.*/, "", line)
    gsub(/"([^"\\]|\\.)*"/, "\"\"", line)
    if (line ~ /(^|[^A-Za-z0-9_])(bloodspine|getzeny|bloodbot|eddy|stucky|yaptocash|scaly|decisions)\.[A-Za-z_]/ ||
        line ~ /^[[:space:]]*(use|import)[[:space:]]+(bloodspine|getzeny|bloodbot|eddy|stucky|yaptocash|scaly|decisions)([^A-Za-z0-9_]|$)/) {
        print FILENAME ":" FNR ":" $0
    }
}
' src/*.blood)

if [ -n "$VIOLATIONS" ]; then
    printf "%s\n" "$VIOLATIONS" >&2
    echo "LAYER WALL VIOLATION: forbidden higher-layer or commercial namespace reference in src/" >&2
    exit 1
fi

echo "layer-wall: OK (zero .github/workflows, zero upward/sibling dependencies)"
