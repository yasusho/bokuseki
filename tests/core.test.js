// コア純粋関数（utils / spline / pressure）の軽量スモークテスト
// 実行: node tests/core.test.js
import assert from 'assert';
import * as U from '../js/utils.js';
import * as PM from '../js/pigment-mix.js';
import * as S from '../js/spline.js';
import * as P from '../js/pressure.js';
import * as ST from '../js/storage.js';
import { detectBrowserLanguage } from '../i18n.js';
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


// Kubelka-Munk subtractive pigment mixing (Yellow + Blue -> Green)
const [gr, gg, gb] = U.mixPigmentRgb(201, 149, 59, 33, 70, 110, 0.5); // 黄土 + 藍
assert.ok(gg > gr && gg > gb, `expected green-dominant mix, got rgb(${gr},${gg},${gb})`);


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

console.log('core.test.js PASS (utils / spline / pressure / storage / i18n / paper)');
