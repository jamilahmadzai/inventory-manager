#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
npm run build:cloud
npx --yes wrangler@4.173.1 pages functions build functions --outdir .cache/pages-build \
  --minify --compatibility-date 2026-10-01 --compatibility-flags nodejs_compat

# Pages dashboard uploads need a compiled Worker with explicit Node built-in imports.
python3 - <<'PY'
from pathlib import Path
import re
import zipfile

worker = Path('.cache/pages-build/index.js').read_text()
worker = re.sub(r'from"(crypto|dns|events|net|path|stream|string_decoder|tls|util|util/types)"',
                r'from"node:\1"', worker)
with zipfile.ZipFile('.cache/inventory-manager.zip', 'w', zipfile.ZIP_DEFLATED) as archive:
    for asset in Path('dist').rglob('*'):
        if asset.is_file():
            archive.write(asset, asset.relative_to('dist'))
    archive.writestr('_worker.js', worker)
    print(archive.filename, len(archive.namelist()), 'files')
PY
