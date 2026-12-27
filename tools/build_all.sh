#!/usr/bin/env bash
# Rebuilds both plugin builds from the published 1.2.6 ES-module bundle.
#   usage: tools/build_all.sh <version> <workdir>     (workdir must contain base126/ = unzipped 1.2.6 release)
# needs: python3, node, and @swc/core@1.16.22 installed in $SWC_DIR/node_modules
set -euo pipefail
VERSION="${1:?version}"; WORK="${2:?workdir}"; HERE="$(cd "$(dirname "$0")" && pwd)"; SWC_DIR="${SWC_DIR:?set SWC_DIR}"
mkdir -p "$WORK"; WORK="$(cd "$WORK" && pwd)"
PLUGIN_VERSION="$VERSION" python3 "$HERE/make_expression_bundle.py" "$WORK/base126" "$WORK/core_expr"
python3 "$HERE/fix_message_shapes.py" "$WORK/core_expr" "$WORK/core_fixed"
cp "$HERE/swc_hermes.cjs" "$SWC_DIR/"
( cd "$SWC_DIR" && node swc_hermes.cjs "$WORK/core_fixed/index.js" "$WORK/next_index.js" )
python3 "$HERE/build_legacy.py" "$WORK/next_index.js" "$HERE/legacy_facade.js" "$WORK/legacy.pre.js" "$VERSION"
( cd "$SWC_DIR" && node swc_hermes.cjs "$WORK/legacy.pre.js" "$WORK/legacy_index.js" )
