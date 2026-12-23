// ツール切替などの状態遷移を純粋関数・ステートマシンとして管理するモジュール

export const TOOL_SPECS = Object.freeze({
  brush: Object.freeze({ id: 'brush', isBrushLike: true, isSeal: false, cursor: 'crosshair' }),
  eraser: Object.freeze({ id: 'eraser', isBrushLike: false, isSeal: false, cursor: 'cell' }),
  waterBrush: Object.freeze({ id: 'waterBrush', isBrushLike: true, isSeal: false, cursor: 'grab' }),
  seal: Object.freeze({ id: 'seal', isBrushLike: false, isSeal: true, cursor: 'pointer' }),
});

const TOOL_ALIASES = Object.freeze({
  water: 'waterBrush',
});

/**
 * ツール識別子を正規化する（不明な値は 'brush' にフォールバック）
 */
export function normalizeTool(tool) {
  if (typeof tool !== 'string') return 'brush';
  const mapped = TOOL_ALIASES[tool] || tool;
  return Object.prototype.hasOwnProperty.call(TOOL_SPECS, mapped) ? mapped : 'brush';
}

/**
 * ツール遷移の純粋関数レデューサ。
 * 落款（seal）への入退場に伴う退避・復元アクションを宣言的に返す。
 */
export function transitionTool(ctx = {}, rawNextTool = 'brush') {
  const prevTool = normalizeTool(ctx.tool);
  const nextTool = normalizeTool(rawNextTool);
  const spec = TOOL_SPECS[nextTool];

  let preSeal = {
    tool: ctx.preSealTool != null ? ctx.preSealTool : null,
    layerId: ctx.preSealLayerId != null ? ctx.preSealLayerId : null,
    paletteIdx: ctx.preSealPaletteIdx != null ? ctx.preSealPaletteIdx : null,
  };
  let selectPaletteIdx = null;
  let restoreLayerId = null;

  if (prevTool !== 'seal' && nextTool === 'seal') {
    const activePaletteIdx = ctx.activePaletteIdx != null ? ctx.activePaletteIdx : 0;
    preSeal = {
      tool: prevTool,
      layerId: ctx.activeLayerId != null ? ctx.activeLayerId : null,
      paletteIdx: activePaletteIdx,
    };
    // 黒系（黒墨/青墨）なら自動で朱墨(2)へ切替
    if (ctx.activePaletteIdx == null || ctx.activePaletteIdx === 0 || ctx.activePaletteIdx === 1) {
      selectPaletteIdx = 2;
    }
  } else if (prevTool === 'seal' && nextTool !== 'seal') {
    if (preSeal.paletteIdx != null && preSeal.paletteIdx >= 0) {
      selectPaletteIdx = preSeal.paletteIdx;
    }
    if (preSeal.layerId != null && Array.isArray(ctx.layerIds) && ctx.layerIds.includes(preSeal.layerId)) {
      restoreLayerId = preSeal.layerId;
    }
    preSeal = { tool: null, layerId: null, paletteIdx: null };
  }

  return {
    tool: nextTool,
    prevTool,
    changed: prevTool !== nextTool,
    spec,
    preSeal,
    selectPaletteIdx,
    restoreLayerId,
  };
}
