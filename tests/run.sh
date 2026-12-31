#!/bin/sh
# Data and logic tests. Uses node if present, otherwise the JavaScript engine built into macOS.
cd "$(dirname "$0")/.." || exit 1
JSC=/System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc
python3 -m unittest discover -s tests || exit 1
if command -v node >/dev/null; then node tests/unit.mjs || exit 1; RUN="node tests/maps.mjs"
elif [ -x "$JSC" ]; then "$JSC" -m tests/unit.mjs || exit 1; RUN="$JSC -m tests/maps.mjs --"
else echo "Install node to run the logic tests"; exit 1; fi
# Each theme takes a while, so run them side by side.
$RUN light & LIGHT=$!
$RUN dark && wait $LIGHT
