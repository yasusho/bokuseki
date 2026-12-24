import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const ROOT = path.resolve(import.meta.dirname, '..');
const readText = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const listJsModules = () =>
  fs.readdirSync(path.join(ROOT, 'js'))
    .filter((f) => f.endsWith('.js'))
    .sort();

test('all JS files pass node --check syntax validation', () => {
  const files = ['app.js', 'i18n.js', 'sw.js', ...listJsModules().map((f) => `js/${f}`)];
  for (const rel of files) {
    assert.doesNotThrow(
      () => execFileSync(process.execPath, ['--check', path.join(ROOT, rel)]),
      `syntax check failed for ${rel}`
    );
  }
});

test('sw.js CORE_ASSETS includes every js/*.js module and all entries exist', () => {
  const sw = readText('sw.js');
  const m = sw.match(/const\s+CORE_ASSETS\s*=\s*\[([\s\S]*?)\];/);
  assert.ok(m, 'CORE_ASSETS array not found in sw.js');
  const assets = [...m[1].matchAll(/['"]([^'"]+)['"]/g)].map((x) => x[1]);

  for (const asset of assets) {
    if (asset === './') continue;
    const diskPath = path.join(ROOT, asset.replace(/^\.\//, ''));
    assert.ok(fs.existsSync(diskPath), `sw.js CORE_ASSETS entry missing on disk: ${asset}`);
  }
  for (const mod of listJsModules()) {
    assert.ok(assets.includes(`./js/${mod}`), `js/${mod} missing from sw.js CORE_ASSETS`);
  }
});

test('index.html local src/href references exist on disk', () => {
  const html = readText('index.html');
  for (const m of html.matchAll(/(?:src|href)="(\.\/[^"?#]+)/g)) {
    const rel = m[1].replace(/^\.\//, '');
    assert.ok(fs.existsSync(path.join(ROOT, rel)), `index.html references missing file: ${rel}`);
  }
});

test('all ES module imports resolve to existing exported symbols', () => {
  const files = ['app.js', 'i18n.js', ...listJsModules().map((f) => `js/${f}`)];
  const exportsMap = new Map();

  for (const file of files) {
    const src = readText(file);
    const ex = new Set();
    for (const m of src.matchAll(/export\s+(?:async\s+)?(?:function|const|let|var|class)\s+(\w+)/g)) {
      ex.add(m[1]);
    }
    for (const m of src.matchAll(/export\s*\{([^}]+)\}/g)) {
      for (const part of m[1].split(',')) {
        const p = part.trim();
        if (!p) continue;
        const asMatch = p.match(/(\w+)\s+as\s+(\w+)/);
        ex.add(asMatch ? asMatch[2] : p);
      }
    }
    exportsMap.set(file, ex);
  }

  for (const file of files) {
    const src = readText(file);
    for (const m of src.matchAll(/import\s*\{([^}]+)\}\s*from\s*['"]([^'"]+)['"]/g)) {
      const target = path.normalize(path.join(path.dirname(file), m[2])).replace(/\\/g, '/');
      const ex = exportsMap.get(target);
      assert.ok(ex, `${file} imports unknown module ${m[2]} (resolved: ${target})`);
      const names = m[1].split(',').map((s) => s.trim()).filter(Boolean).map((s) => {
        const asMatch = s.match(/(\w+)\s+as\s+\w+/);
        return asMatch ? asMatch[1] : s;
      });
      for (const name of names) {
        assert.ok(ex.has(name), `${file} imports missing export '${name}' from ${m[2]}`);
      }
    }
  }
});

test('controls.js ctrl.* reads and destructurings are all assigned', () => {
  const src = readText('js/controls.js');
  const assigned = new Set([...src.matchAll(/ctrl\.(\w+)\s*=/g)].map((m) => m[1]));
  const read = [...src.matchAll(/ctrl\.(\w+)/g)].map((m) => m[1]);
  for (const key of read) {
    assert.ok(assigned.has(key), `ctrl.${key} is read in js/controls.js but never assigned`);
  }
  for (const m of src.matchAll(/const\s*\{([^}]+)\}\s*=\s*ctrl\s*;/g)) {
    for (const part of m[1].split(',')) {
      const key = part.trim().split(/[:=]/)[0].trim();
      if (key) {
        assert.ok(assigned.has(key), `ctrl.${key} is destructured in js/controls.js but never assigned`);
      }
    }
  }
});

test('regression: no stale brush3d private globals or dead cross-module guards in app.js', () => {
  const app = readText('app.js');
  assert.doesNotMatch(app, /\blastRawTiltX\b/, 'app.js must not reference brush3d-private lastRawTiltX');
  assert.doesNotMatch(app, /\blastRawTiltY\b/, 'app.js must not reference brush3d-private lastRawTiltY');
  assert.doesNotMatch(app, /\blastHasPenTilt\b/, 'app.js must not reference brush3d-private lastHasPenTilt');
  assert.doesNotMatch(
    app,
    /typeof\s+syncGuideOptionsUI\s*===\s*'function'/,
    'app.js must call controlsApi.syncGuideOptionsUI instead of dead global typeof check'
  );
  assert.match(app, /controlsApi\.syncGuideOptionsUI/, 'app.js should invoke controlsApi.syncGuideOptionsUI');
  assert.match(
    app,
    /getCanvasScaleOnStage,\s*\}\s*=\s*createBrush3DController/,
    'app.js must destructure getCanvasScaleOnStage from createBrush3DController'
  );
  assert.doesNotMatch(
    app,
    /function\s+bindLayerDragReorder\s*\(/,
    'app.js must reuse createLayerDragReorder instead of keeping duplicate bindLayerDragReorder'
  );
  assert.match(app, /state\.forceNewLayer\s*=\s*false/, 'app.js must clear state.forceNewLayer');
});

test('regression: controls.js clears inline popover styles on mobile width and resets forceNewLayer', () => {
  const controls = readText('js/controls.js');
  assert.match(controls, /clearPopoverInlinePos/, 'controls.js should define clearPopoverInlinePos');
  assert.match(
    controls,
    /if\s*\(\s*window\.innerWidth\s*<=\s*720\s*\)\s*\{\s*clearPopoverInlinePos\(popEl\);\s*return;\s*\}/,
    'controls.js must clear inline popover styles when resizing to <= 720px'
  );
  assert.match(controls, /state\.forceNewLayer\s*=\s*false/, 'controls.js addNewLayer must reset forceNewLayer');
});
