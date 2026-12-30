// コア純粋関数（utils / spline / pressure）の軽量スモークテスト
// 実行: node tests/core.test.js
import assert from 'assert';
import * as U from '../js/utils.js';
import * as PM from '../js/pigment-mix.js';
import * as S from '../js/spline.js';
import * as P from '../js/pressure.js';
import * as ST from '../js/storage.js';
import { I18N, detectBrowserLanguage, createLanguageApplier } from '../i18n.js';
import { getGuideStrokeColor, drawPaperGuides } from '../js/paper.js';

// utils
assert.strictEqual(U.clamp(1.5, 0, 1), 1);
assert.strictEqual(U.clamp(-2, 0, 1), 0);
assert.strictEqual(U.lerp(10, 20, 0.25), 12.5);
assert.deepStrictEqual(Array.from(U.hexToRgbTuple('#112233')), [17, 34, 51]);

// spline
const pts = [
  { x: 0, y: 0, p: 0.3 },
  { x: 50, y: 20, p: 0.6 },
  { x: 100, y: 0, p: 0.4 },
];
const resampled = S.smoothResampleSpline(pts, 4);
assert.ok(resampled.length >= pts.length, 'resampled should not shrink');
assert.ok(resampled.every(pt => Number.isFinite(pt.x) && Number.isFinite(pt.y)), 'all spline points finite');

// pressure exports check
assert.strictEqual(typeof P.stepPseudoPressure, 'function');
const ps = P.createPseudoState ? P.createPseudoState() : { p: 0.5, v: 0 };
assert.ok(ps && typeof ps === 'object');


// event bus
const bus = U.createEventBus();
const seen = [];
const unsub = bus.on('ping', (v) => seen.push(v));
bus.emit('ping', 1);
unsub();
bus.emit('ping', 2);
assert.deepStrictEqual(seen, [1]);


// --- pigment-mix.js (専用6波長スペクトル Kubelka-Munk 混色) ---
{
  const yBlue = PM.mixPigmentRgb(242, 208, 36, 30, 86, 160, 0.5);
  assert.ok(yBlue[1] > yBlue[0] && yBlue[1] > yBlue[2], `鮮黄+青は緑優勢になるべき: ${yBlue}`);

  const odoAi = PM.mixPigmentRgb(201, 149, 59, 33, 70, 110, 0.5);
  assert.ok(odoAi[1] > odoAi[0] && odoAi[1] > odoAi[2], `黄土+藍は緑優勢になるべき: ${odoAi}`);

  const shuOdo = PM.mixPigmentRgb(198, 59, 45, 201, 149, 59, 0.5);
  assert.ok(shuOdo[0] > shuOdo[1] && shuOdo[1] > shuOdo[2], `朱墨+黄土は橙になるべき: ${shuOdo}`);

  const same = PM.mixPigmentRgb(201, 149, 59, 201, 149, 59, 0.5);
  assert.deepStrictEqual(same, [201, 149, 59], '同色混色は完全一致すべき');

  const dst = new Uint8ClampedArray([242, 208, 36, 220]);
  const src = new Uint8ClampedArray([30, 86, 160, 220]);
  PM.blendRgbaPigmentInPlace(dst, src, 1.0, false);
  assert.ok(dst[1] > dst[0] && dst[1] > dst[2], `RGBA混色でも黄+青は緑優勢になるべき: ${Array.from(dst)}`);
}

// --- storage.js (プロジェクトファイル codec) ---
{
  const serialized = ST.serializeProjectFile({
    title: '春風 / テスト',
    createdAt: 1700000000000,
    updatedAt: 1700000001000,
    thumbnail: 'data:image/jpeg;base64,AAA',
    workspace: { sheetW: 1600, sheetH: 1120, layers: [{ name: '墨層 1', data: 'data:image/png;base64,BBB' }] }
  });
  const parsed = ST.parseProjectFile(serialized);
  assert.strictEqual(parsed.title, '春風 / テスト');
  assert.strictEqual(parsed.workspace.layers.length, 1);
  assert.strictEqual(ST.sanitizeProjectFilename('春風 / テスト:*?'), '春風___テスト_.bokuseki.json');
  assert.throws(() => ST.parseProjectFile(JSON.stringify({ format: 'other', workspace: { layers: [{}] } })));
  assert.throws(() => ST.parseProjectFile(JSON.stringify({ format: ST.PROJECT_FILE_FORMAT, workspace: { layers: [] } })));
}

// --- i18n.js (ブラウザ言語自動判定) ---
{
  assert.strictEqual(detectBrowserLanguage(['ja-JP', 'en-US']), 'ja');
  assert.strictEqual(detectBrowserLanguage(['en-US']), 'en');
  assert.strictEqual(detectBrowserLanguage(['zh-TW']), 'zh-Hant');
  assert.strictEqual(detectBrowserLanguage(['zh-HK']), 'zh-Hant');
  assert.strictEqual(detectBrowserLanguage(['zh-Hant-TW']), 'zh-Hant');
  assert.strictEqual(detectBrowserLanguage(['zh-CN']), 'zh-Hans');
  assert.strictEqual(detectBrowserLanguage(['zh-SG']), 'zh-Hans');
  assert.strictEqual(detectBrowserLanguage(['fr-FR']), 'en');
}

// --- paper.js (補助線描画の回帰テスト) ---
{
  const paper = { dark: false };
  const s = { sheetW: 800, sheetH: 600, guideMode: 'mizige', guideCols: 2, guideRows: 2, guideMargin: 0.06, guideOpacity: 0.5, guideColorMode: 'shu' };
  const col = getGuideStrokeColor(paper, 'mizige', s);
  assert.ok(col.startsWith('rgba('), `expected rgba color, got ${col}`);
  let strokes = 0;
  const mockCtx = {
    save() {}, restore() {}, setLineDash() {}, beginPath() {},
    moveTo() {}, lineTo() {}, strokeRect() { strokes++; }, stroke() { strokes++; },
    globalCompositeOperation: 'source-over', globalAlpha: 1, strokeStyle: '', lineWidth: 1
  };
  for (const mode of ['keishi-v', 'keishi-h', 'mizige', 'jiugong']) {
    strokes = 0;
    drawPaperGuides(paper, mockCtx, { ...s, guideMode: mode });
    assert.ok(strokes > 0, `guide mode ${mode} should draw strokes`);
  }
}

// --- utils.js (hexLuminance / CUSTOM_BRUSHES_KEY / imgToDataUrl / loadImageFromDataUrl) ---
{
  assert.strictEqual(U.CUSTOM_BRUSHES_KEY, 'bokuseki_custom_brushes_v2');
  assert.strictEqual(U.hexLuminance(''), 0);
  assert.strictEqual(U.hexLuminance('#000000'), 0);
  assert.ok(Math.abs(U.hexLuminance('#fff') - 1) < 1e-12);
  assert.ok(Math.abs(U.hexLuminance('#ffffff') - 1) < 1e-12);
  assert.ok(Math.abs(U.hexLuminance('#ff0000') - 0.2126) < 1e-12);
  assert.ok(Math.abs(U.hexLuminance('#00ff00') - 0.7152) < 1e-12);
  assert.ok(Math.abs(U.hexLuminance('#0000ff') - 0.0722) < 1e-12);

  assert.strictEqual(U.imgToDataUrl(null), null);
  assert.strictEqual(U.imgToDataUrl(undefined), null);
  const dataUri = 'data:image/png;base64,iVBORw0KGgo=';
  assert.strictEqual(U.imgToDataUrl({ src: dataUri }), dataUri);
  // Non-data URL image without canvas/document falls back cleanly to null
  assert.strictEqual(U.imgToDataUrl({ src: 'https://example.com/a.png', width: 10, height: 10 }), null);

  assert.strictEqual(await U.loadImageFromDataUrl(null), null);
  assert.strictEqual(await U.loadImageFromDataUrl(''), null);
  assert.strictEqual(await U.loadImageFromDataUrl(123), null);
  assert.strictEqual(await U.loadImageFromDataUrl('https://example.com/a.png', { requireDataImage: true }), null);

  const prevImage = globalThis.Image;
  try {
    globalThis.Image = class MockImage {
      set src(val) {
        this._src = val;
        if (val.includes('bad')) queueMicrotask(() => this.onerror?.(new Error('load failed')));
        else queueMicrotask(() => this.onload?.());
      }
      get src() { return this._src; }
    };
    const loaded = await U.loadImageFromDataUrl('data:image/png;base64,AAA', { requireDataImage: true });
    assert.ok(loaded && loaded.src === 'data:image/png;base64,AAA');
    const failed = await U.loadImageFromDataUrl('data:image/png;base64,bad', { requireDataImage: true });
    assert.strictEqual(failed, null);
  } finally {
    if (prevImage === undefined) delete globalThis.Image;
    else globalThis.Image = prevImage;
  }
}

// --- storage.js (withStore: happy path / tx.onabort / missing indexedDB) ---
{
  const prevIDB = globalThis.indexedDB;
  const setIDB = (val) => {
    Object.defineProperty(globalThis, 'indexedDB', { value: val, configurable: true, writable: true });
  };
  try {
    // Missing indexedDB fallback
    setIDB(undefined);
    assert.strictEqual(await ST.idbPutWorkspace({ ok: 1 }), false);
    assert.strictEqual(await ST.idbGetWorkspace(), null);
    assert.strictEqual(await ST.idbClearWorkspace(), undefined);
    assert.deepStrictEqual(await ST.idbListProjects(), []);
    assert.strictEqual(await ST.idbPutProject({ id: 'p1' }), false);
    assert.strictEqual(await ST.idbGetProject('p1'), null);
    assert.strictEqual(await ST.idbDeleteProject('p1'), false);

    // Invalid id/project guards
    assert.strictEqual(await ST.idbPutProject(null), false);
    assert.strictEqual(await ST.idbPutProject({}), false);
    assert.strictEqual(await ST.idbGetProject(''), null);
    assert.strictEqual(await ST.idbDeleteProject(null), false);

    // Mocked IndexedDB happy path + abort path
    const stores = { workspace: new Map(), projects: new Map() };
    let closeCount = 0;
    let forceAbort = false;
    setIDB({
      open() {
        const req = {};
        const db = {
          objectStoreNames: { contains: () => true },
          createObjectStore() {},
          close() { closeCount++; },
          transaction(storeName) {
            const tx = {
              oncomplete: null,
              onerror: null,
              onabort: null,
              objectStore() {
                const map = stores[storeName];
                return {
                  put(val, key) {
                    const outKey = key !== undefined ? key : val.id;
                    if (!forceAbort) map.set(outKey, val);
                    queueMicrotask(() => (forceAbort ? tx.onabort?.() : tx.oncomplete?.()));
                  },
                  get(key) {
                    const r = {};
                    queueMicrotask(() => {
                      if (forceAbort) { tx.onabort?.(); return; }
                      r.result = map.get(key);
                      r.onsuccess?.();
                      tx.oncomplete?.();
                    });
                    return r;
                  },
                  getAll() {
                    const r = {};
                    queueMicrotask(() => {
                      if (forceAbort) { tx.onabort?.(); return; }
                      r.result = Array.from(map.values());
                      r.onsuccess?.();
                      tx.oncomplete?.();
                    });
                    return r;
                  },
                  delete(key) {
                    if (!forceAbort) map.delete(key);
                    queueMicrotask(() => (forceAbort ? tx.onabort?.() : tx.oncomplete?.()));
                  },
                };
              },
            };
            return tx;
          },
        };
        queueMicrotask(() => { req.result = db; req.onsuccess?.(); });
        return req;
      },
    });

    assert.strictEqual(await ST.idbPutWorkspace({ sheetW: 800 }), true);
    assert.deepStrictEqual(await ST.idbGetWorkspace(), { sheetW: 800 });
    assert.strictEqual(await ST.idbPutProject({ id: 'a', updatedAt: 10 }), true);
    assert.strictEqual(await ST.idbPutProject({ id: 'b', updatedAt: 30 }), true);
    assert.deepStrictEqual((await ST.idbListProjects()).map((p) => p.id), ['b', 'a']);
    assert.deepStrictEqual(await ST.idbGetProject('a'), { id: 'a', updatedAt: 10 });
    assert.strictEqual(await ST.idbDeleteProject('a'), true);
    assert.strictEqual(await ST.idbGetProject('a'), null);
    await ST.idbClearWorkspace();
    assert.strictEqual(await ST.idbGetWorkspace(), null);
    assert.strictEqual(closeCount, 10);

    forceAbort = true;
    const beforeAbortClose = closeCount;
    assert.strictEqual(await ST.idbPutWorkspace({ sheetW: 100 }), false);
    assert.strictEqual(await ST.idbGetWorkspace(), null);
    assert.deepStrictEqual(await ST.idbListProjects(), []);
    assert.strictEqual(await ST.idbDeleteProject('b'), false);
    assert.strictEqual(closeCount - beforeAbortClose, 4);
  } finally {
    setIDB(prevIDB);
  }
}

// --- regression: throwing localStorage getter (utils + i18n.applyLanguage) ---
{
  const lsDesc = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    get() { throw new Error('SecurityError'); },
  });
  try {
    assert.strictEqual(U.readStorage('k', 'fb'), 'fb');
    U.writeStorage('k', 'v');
    assert.deepStrictEqual(U.readStorageJSON('k', { fb: 1 }), { fb: 1 });
    U.writeStorageJSON('k', { a: 1 });

    globalThis.document = {
      documentElement: { lang: 'ja' },
      title: '',
      getElementById: () => null,
      querySelector: () => null,
      querySelectorAll: () => [],
    };
    globalThis.window = {};
    let currentLang = 'ja';
    const applyLanguage = createLanguageApplier({
      COLORS: [],
      I18N,
      el: () => null,
      t: (k) => k,
      setCurrentLang: (l) => { currentLang = l; },
      disarmNewDoc: () => {},
      renderLayerList: () => {},
      syncPaperBleedUI: () => {},
      updateDeskToolsUI: () => {},
      updateHardwareAdaptiveUI: () => {},
    });
    applyLanguage('en', { persist: true });
    assert.strictEqual(currentLang, 'en');
    assert.strictEqual(globalThis.document.documentElement.lang, 'en');
  } finally {
    if (lsDesc) Object.defineProperty(globalThis, 'localStorage', lsDesc);
    else delete globalThis.localStorage;
    if (prevDoc === undefined) delete globalThis.document;
    else globalThis.document = prevDoc;
    if (prevWin === undefined) delete globalThis.window;
    else globalThis.window = prevWin;
  }
}

// --- regression: loadImageFromDataUrl handles synchronous Image/src throws ---
{
  const prevImage = globalThis.Image;
  try {
    globalThis.Image = class ThrowingSrcImage {
      set src(_val) { throw new Error('src setter threw'); }
    };
    assert.strictEqual(await U.loadImageFromDataUrl('data:image/png;base64,AAA', { requireDataImage: true }), null);
    globalThis.Image = class ThrowingCtorImage {
      constructor() { throw new Error('ctor threw'); }
    };
    assert.strictEqual(await U.loadImageFromDataUrl('data:image/png;base64,AAA'), null);
  } finally {
    if (prevImage === undefined) delete globalThis.Image;
    else globalThis.Image = prevImage;
  }
}

// --- regression: withStore tolerates throwing db.close() & idbListProjects handles null/Symbol/Infinity ---
{
  const prevIDB = globalThis.indexedDB;
  const setIDB = (val) => {
    Object.defineProperty(globalThis, 'indexedDB', { value: val, configurable: true, writable: true });
  };
  try {
    let closeCalls = 0;
    let mode = 'complete';
    setIDB({
      open() {
        const req = {};
        const db = {
          objectStoreNames: { contains: () => true },
          createObjectStore() {},
          close() { closeCalls++; throw new Error('close_failed'); },
          transaction() {
            if (mode === 'txThrow') throw new Error('tx_failed');
            const tx = {
              oncomplete: null,
              onerror: null,
              onabort: null,
              objectStore() {
                return {
                  put() { queueMicrotask(() => (mode === 'abort' ? tx.onabort?.() : tx.oncomplete?.())); },
                  get() {
                    const r = {};
                    queueMicrotask(() => {
                      if (mode === 'abort') { tx.onabort?.(); return; }
                      r.result = { ok: 1 };
                      r.onsuccess?.();
                      tx.oncomplete?.();
                    });
                    return r;
                  },
                };
              },
            };
            return tx;
          },
        };
        queueMicrotask(() => { req.result = db; req.onsuccess?.(); });
        return req;
      },
    });

    mode = 'complete';
    assert.strictEqual(await ST.idbPutWorkspace({ a: 1 }), true);
    mode = 'abort';
    assert.strictEqual(await ST.idbPutWorkspace({ a: 2 }), false);
    mode = 'txThrow';
    assert.strictEqual(await ST.idbGetWorkspace(), null);
    assert.strictEqual(closeCalls, 3);

    setIDB({
      open() {
        const req = {};
        const db = {
          objectStoreNames: { contains: () => true },
          createObjectStore() {},
          close() {},
          transaction() {
            const tx = {
              oncomplete: null,
              onerror: null,
              onabort: null,
              objectStore() {
                return {
                  getAll() {
                    const r = {};
                    queueMicrotask(() => {
                      r.result = [
                        null,
                        { id: 'sym', updatedAt: Symbol('s') },
                        { id: 'inf', updatedAt: Infinity },
                        { id: 'negInf', updatedAt: -Infinity },
                        { id: 'ok', updatedAt: 50 },
                      ];
                      r.onsuccess?.();
                      tx.oncomplete?.();
                    });
                    return r;
                  },
                };
              },
            };
            return tx;
          },
        };
        queueMicrotask(() => { req.result = db; req.onsuccess?.(); });
        return req;
      },
    });
    const sorted = await ST.idbListProjects();
    assert.strictEqual(sorted[0]?.id, 'ok');
    assert.strictEqual(sorted.length, 5);
  } finally {
    setIDB(prevIDB);
  }
}

console.log('core.test.js PASS (utils / spline / pressure / storage / i18n / paper)');
