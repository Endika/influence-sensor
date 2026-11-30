#!/usr/bin/env bash
# Comma-separated logic files a PR must leave without surviving mutants: every changed
# source file plus the source file behind every changed test
# (tests/X.test.ts, tests/adapters/X.test.ts, tests/ui/X.test.ts → src/**/X.ts).
# What only draws SVG, builds the page or boots the app (main, view, charts, graph,
# insight-charts, tiktok-view), the locale dictionaries, type-only schema and *.d.ts stay out.
set -euo pipefail
base="$1"
# A deleted test counts too: removing it can leave its source with surviving mutants.
git diff --name-only --diff-filter=AMRD "$base"...HEAD -- src tests |
  while read -r f; do
    case "$f" in
      tests/*.test.ts) find src -name "$(basename "$f" .test.ts).ts" ;;
      *) [ -f "$f" ] && echo "$f" ;;
    esac
  done |
  grep -E '^src/.*\.ts$' |
  grep -vE '\.d\.ts$|^src/main\.ts$|^src/schema\.ts$|^src/i18n/locales/|^src/ui/(view|charts|graph|insight-charts|tiktok-view)\.ts$' |
  sort -u | paste -sd, -
