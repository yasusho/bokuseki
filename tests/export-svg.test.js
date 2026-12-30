import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildStrokeRibbonPath,
  layerGroupOpenTag,
  resolveExportLayerColor,
  appendLayerSvgPaths,
  exportSeparatedSVGs,
} from '../js/export-svg.js';

test('buildStrokeRibbonPath returns empty string for empty or invalid strokes', () => {
  assert.equal(buildStrokeRibbonPath(null), '');
  assert.equal(buildStrokeRibbonPath([]), '');
  assert.equal(buildStrokeRibbonPath([{ x: NaN, y: 10, w: 5 }, null]), '');
});

test('buildStrokeRibbonPath emits circular closed arc for single point and deduplicates ultra-close points', () => {
  const single = buildStrokeRibbonPath([{ x: 100, y: 50, w: 10 }]);
  assert.match(single, /^M 95\.00 50\.00 A 5\.00 5\.00 0 1 0 105\.00 50\.00 A 5\.00 5\.00 0 1 0 95\.00 50\.00 Z$/);

  const duped = buildStrokeRibbonPath([
    { x: 10, y: 10, w: 6 },
    { x: 10.2, y: 10.1, w: 6 },
    { x: 10.3, y: 10.2, w: 6 },
  ]);
  assert.ok(duped.startsWith('M '));
  assert.ok(duped.endsWith('Z'));
  assert.ok(duped.includes('C '));
});

test('buildStrokeRibbonPath builds closed cubic contour and sharp caps for tapered tips', () => {
  const rounded = buildStrokeRibbonPath([
    { x: 0, y: 0, w: 20 },
    { x: 50, y: 0, w: 22 },
    { x: 100, y: 10, w: 20 },
  ]);
  assert.ok(rounded.startsWith('M '));
  assert.ok(rounded.endsWith('Z'));
  assert.ok(rounded.includes(' C '));
  assert.ok(!rounded.includes(' L '));

  const tapered = buildStrokeRibbonPath([
    { x: 0, y: 0, w: 1 },
    { x: 40, y: 0, w: 30 },
    { x: 80, y: 0, w: 1 },
  ]);
  assert.ok(tapered.startsWith('M '));
  assert.ok(tapered.endsWith('Z'));
  assert.ok(tapered.includes(' L '));
});

test('buildStrokeRibbonPath guards non-finite Infinity and -Infinity widths', () => {
  const singleInf = buildStrokeRibbonPath([{ x: 10, y: 20, w: Infinity }]);
  const twoInf = buildStrokeRibbonPath([
    { x: 0, y: 0, w: Infinity },
    { x: 40, y: 0, w: -Infinity },
  ]);
  assert.ok(singleInf.length > 0 && !/Infinity|NaN/.test(singleInf));
  assert.ok(twoInf.length > 0 && !/Infinity|NaN/.test(twoInf));
});

test('layerGroupOpenTag omits style for source-over and sets mix-blend-mode otherwise', () => {
  assert.equal(layerGroupOpenTag('墨層', 0.8, 'source-over'), '  <g id="墨層" opacity="0.8">\n');
  assert.equal(layerGroupOpenTag('朱', 1, null), '  <g id="朱" opacity="1">\n');
  assert.equal(
    layerGroupOpenTag('青墨', 0.65, 'multiply'),
    '  <g id="青墨" opacity="0.65" style="mix-blend-mode:multiply;">\n'
  );
});

test('layerGroupOpenTag escapes XML, defaults empty names, clamps opacity, and allowlists blend modes', () => {
  assert.equal(
    layerGroupOpenTag('a<b>"c&d\'e', 1.5, 'multiply" onclick="alert(1)'),
    '  <g id="a&lt;b&gt;&quot;c&amp;d&#39;e" opacity="1">\n'
  );
  assert.equal(layerGroupOpenTag('   ', -0.5, 'normal'), '  <g id="layer" opacity="0">\n');
  assert.equal(layerGroupOpenTag('', NaN, 'screen'), '  <g id="layer" opacity="1" style="mix-blend-mode:screen;">\n');
  assert.equal(layerGroupOpenTag('x', null, 'not-a-blend'), '  <g id="x" opacity="1">\n');
});

test('resolveExportLayerColor resolves seal, paletteIdx, paletteColor, null colors, and fallback accurately', () => {
  const colors = [{ hex: '#111111' }, { hex: '#224488' }];
  assert.equal(resolveExportLayerColor({ isSeal: true }, colors, '#000000'), '#CF3A2C');
  assert.equal(resolveExportLayerColor({ isSeal: true, paletteColor: '#AA0000' }, colors, '#000000'), '#AA0000');
  assert.equal(resolveExportLayerColor({ isSeal: false, paletteIdx: 1, paletteColor: '#999999' }, colors, '#000000'), '#224488');
  assert.equal(resolveExportLayerColor({ isSeal: false, paletteIdx: 9, paletteColor: '#336633' }, colors, '#000000'), '#336633');
  assert.equal(resolveExportLayerColor({ isSeal: false, paletteIdx: 9 }, colors, '#0D0C0B'), '#0D0C0B');
  assert.equal(resolveExportLayerColor(null, colors, '#0D0C0B'), '#0D0C0B');
  assert.equal(resolveExportLayerColor({ isSeal: false, paletteIdx: 0 }, null, '#0D0C0B'), '#0D0C0B');
});

test('appendLayerSvgPaths defaults missing stroke opacity to 1 in ribbon fallback path', () => {
  const res = appendLayerSvgPaths(
    {
      isSeal: false,
      paletteIdx: 0,
      canvas: {},
      vectorStrokes: [{ points: [{ x: 0, y: 0, w: 6 }, { x: 20, y: 0, w: 6 }] }],
    },
    {
      colors: [{ hex: '#111111' }],
      traceCanvas: () => ({ d: '', loops: 0 }),
    }
  );
  assert.equal(res.count, 1);
  assert.match(res.body, /fill-opacity="1"/);
  assert.doesNotMatch(res.body, /undefined/);
});

test('layerGroupOpenTag treats whitespace-only opacity strings as default 1', () => {
  assert.equal(layerGroupOpenTag('x', '   ', null), '  <g id="x" opacity="1">\n');
  assert.equal(layerGroupOpenTag('x', ' 0.25 ', null), '  <g id="x" opacity="0.25">\n');
});

test('appendLayerSvgPaths escapes paletteColor and stroke d attributes, skips null strokes, and clamps opacity', () => {
  const maliciousColor = '#000" onclick="alert(1)';
  const maliciousD = 'M 0 0" onmouseover="alert(1)';

  // Per-stroke traced branch
  const traced = appendLayerSvgPaths(
    {
      isSeal: false,
      paletteIdx: 9,
      paletteColor: maliciousColor,
      canvas: {},
      vectorStrokes: [
        null,
        { d: maliciousD, opacity: 2.5 },
        { d: 'M 1 1 L 2 2 Z', opacity: -0.5 },
      ],
    },
    { colors: [{ hex: '#111111' }] }
  );
  assert.equal(traced.count, 2);
  assert.doesNotMatch(traced.body, /" onclick=/);
  assert.doesNotMatch(traced.body, /" onmouseover=/);
  assert.ok(traced.body.includes('fill="#000&quot; onclick=&quot;alert(1)"'));
  assert.ok(traced.body.includes('d="M 0 0&quot; onmouseover=&quot;alert(1)"'));
  assert.ok(traced.body.includes('fill-opacity="1"'));
  assert.ok(traced.body.includes('fill-opacity="0"'));

  // Whole-canvas traceCanvas branch
  const canvasTraced = appendLayerSvgPaths(
    {
      isSeal: true,
      paletteColor: maliciousColor,
      canvas: {},
      vectorStrokes: [],
    },
    {
      colors: [{ hex: '#111111' }],
      traceCanvas: () => ({ d: 'M 0 0 L 1 1 Z', loops: 1 }),
    }
  );
  assert.equal(canvasTraced.count, 1);
  assert.doesNotMatch(canvasTraced.body, /" onclick=/);
  assert.ok(canvasTraced.body.includes('fill="#000&quot; onclick=&quot;alert(1)"'));

  // Ribbon fallback branch
  const fallback = appendLayerSvgPaths(
    {
      isSeal: false,
      paletteIdx: 9,
      paletteColor: maliciousColor,
      canvas: {},
      vectorStrokes: [
        null,
        { points: [{ x: 0, y: 0, w: 6 }, { x: 20, y: 0, w: 6 }], opacity: 2.5 },
        { points: [{ x: 0, y: 10, w: 6 }, { x: 20, y: 10, w: 6 }], opacity: -0.5 },
      ],
    },
    {
      colors: [{ hex: '#111111' }],
      traceCanvas: () => ({ d: '', loops: 0 }),
    }
  );
  assert.equal(fallback.count, 2);
  assert.doesNotMatch(fallback.body, /" onclick=/);
  assert.ok(fallback.body.includes('fill="#000&quot; onclick=&quot;alert(1)"'));
  assert.ok(fallback.body.includes('fill-opacity="1"'));
  assert.ok(fallback.body.includes('fill-opacity="0"'));
});

test('exportSeparatedSVGs trims whitespace-only layer names and defaults filename base to layer', () => {
  const prevDoc = globalThis.document;
  const prevSetTimeout = globalThis.setTimeout;
  const prevCreateObj = URL.createObjectURL;
  const prevRevokeObj = URL.revokeObjectURL;
  const downloads = [];
  const timers = [];
  globalThis.document = {
    createElement: () => ({
      download: '',
      href: '',
      click() {
        downloads.push(this.download);
      },
    }),
  };
  globalThis.setTimeout = (fn) => {
    timers.push(fn);
    return timers.length;
  };
  URL.createObjectURL = () => 'blob:mock';
  URL.revokeObjectURL = () => {};
  try {
    exportSeparatedSVGs({
      state: {
        sheetW: 100,
        sheetH: 100,
        color: '#000000',
        layers: [
          { visible: false, name: 'hidden', opacity: 1, vectorStrokes: [] },
          { visible: true, name: '   ', opacity: 1, vectorStrokes: [{ d: 'M 0 0 L 10 10 Z', opacity: 1 }] },
        ],
      },
      colors: [{ hex: '#111111' }],
      flushPendingSvgTraces: () => {},
      showToast: () => {},
      t: (k, p) => `${k}:${p?.count}`,
    });
    timers.forEach((fn) => fn());
  } finally {
    globalThis.document = prevDoc;
    globalThis.setTimeout = prevSetTimeout;
    URL.createObjectURL = prevCreateObj;
    URL.revokeObjectURL = prevRevokeObj;
  }
  assert.deepEqual(downloads, ['bokuseki-02-layer.svg']);
});

