#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
npm run build:cloud
npx --yes wrangler@4.173.1 pages functions build functions --outdir .cache/pages-build \
  --minify --compatibility-date 2026-10-01 --compatibility-flags nodejs_compat

# Pages dashboard uploads need a compiled Worker with explicit Node built-in imports.
python3 - <<'PY'
from hashlib import sha256
from pathlib import Path
import json
import re
import subprocess
import tempfile
import zipfile

worker = Path('.cache/pages-build/index.js').read_text()
worker = re.sub(r'from"(crypto|dns|events|net|path|stream|string_decoder|tls|util|util/types)"',
                r'from"node:\1"', worker)
Path('.cache/pages-build/worker.mjs').write_text(worker)
root = Path('dist')
required = {'index.html','inventory.svg','crate.svg','manifest.webmanifest','inventory-180.png',
            'inventory-192.png','inventory-512.png','inventory-maskable.png','reader-notices.txt','assets/mobilenet-v3-small-bbbb4c51.tflite'}
assets = {}
for path in root.rglob('*'):
    if path.is_symlink():
        raise SystemExit('Unexpected link in release')
    if not path.is_file():
        continue
    name = path.relative_to(root).as_posix()
    # Vite also emits the library's unused default worker. Only ship our label reader.
    if re.fullmatch(r'assets/tesseract-worker-[\w-]+\.js', name):
        continue
    if name not in required and not re.fullmatch(r'assets/(?:eng\.traineddata-[\w-]+\.gz|tesseract-core(?:-fallback)?-[\w-]+\.wasm|vision_wasm_internal-[\w-]+\.wasm|(?:index|main|esm|labelReader|vision|vision_wasm_internal)-[\w-]+\.js|index-[\w-]+\.css)', name):
        raise SystemExit('Unexpected release file. Review public and dist before packaging.')
    assets[name] = path.read_bytes()
if not required <= assets.keys() or not all(assets.values()):
    raise SystemExit('Missing or empty release file')
manifest = json.loads(assets['manifest.webmanifest'])
if manifest['name'] != 'Pamir Inventory' or any(i['src'].lstrip('/') not in assets for i in manifest['icons']):
    raise SystemExit('Check the app name and install icons')
subprocess.run(['node', 'tests/pages.mjs'], check=True)
assets['_worker.js'] = worker.encode()
# Keep the last good package if either compilation or validation fails.
out = Path('.cache/pamir-inventory.zip')
with tempfile.TemporaryDirectory(dir='.cache') as folder:
    tmp = Path(folder) / out.name
    with zipfile.ZipFile(tmp, 'w') as archive:
        for name, data in sorted(assets.items()):
            archive.writestr(zipfile.ZipInfo(name), data, zipfile.ZIP_DEFLATED)
    with zipfile.ZipFile(tmp) as archive:
        if archive.testzip() or any(archive.read(k) != v for k,v in assets.items()):
            raise SystemExit('Release archive failed validation')
    digest = sha256(tmp.read_bytes()).hexdigest()
    releases = Path('.cache/releases')
    releases.mkdir(exist_ok=True)
    saved = releases / (digest + '.zip')
    if not saved.exists():
        saved.write_bytes(tmp.read_bytes())
    if sha256(saved.read_bytes()).hexdigest() != digest:
        raise SystemExit('Retained package checksum mismatch')
    tmp.replace(out)
    print(out, len(assets), 'files. Retained copy:', saved)
PY
