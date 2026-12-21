#!/usr/bin/env bash
# Rebuild factory.html and factory.pdf from factory.md (the single source). Usage: bash docs/_src/design/build.sh
# Needs Python with the `markdown` package (PYTHON=<python>), and the visual-explainer skill (VE=<folder>) after
# `npm ci` and `npx playwright install chromium` there.
set -euo pipefail
B="$(cd "$(dirname "$0")" && pwd)"; F="$(cd "$B/../../.." && pwd)"
VE="${VE:-$HOME/.claude/skills/visual-explainer}"
"${PYTHON:-python3}" "$B/build_factory.py" "$F/factory.md" "$F/factory.html" "$B/factory.css" "$B/cfg.json" "$B/zoom.js"
node "$VE/scripts/render-mermaid.js" "$F/factory.html" "$F/factory.html"
(cd "$VE" && node scripts/html-to-pdf.js "$F/factory.html" "$F/factory.pdf" --format=A4 --scale=0.8 --theme=light)
