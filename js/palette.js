// パレット・レイヤー着色管理モジュール

export function createPaletteController({
  state,
  el,
  COLORS,
  DEFAULT_COLORS,
  I18N_HELPER,
  getCurrentLang,
  t,
  getActiveLayer,
  isAutoLayerName,
  savePaletteInk,
  resetBristle,
  buildBrushTipAtlas,
  updateDeskToolsUI,
  renderBrush3D,
  renderLayerList,
  compositeDisplay,
  pushHistory,
  scheduleAutosave,
  markBaseCompDirty,
  bus,
}) {
  let _recolorBufCanvas = null;
  let _recolorBufCtx = null;

  function getColorMeta(hex) {
    const lower = hex.toLowerCase();
    return COLORS.find((c) => c.hex.toLowerCase() === lower) || { name: '自由色', hex };
  }

  function updateColorHeader(hex, nameOverride) {
    const meta = getColorMeta(hex);
    if (el.colorPopPreview) el.colorPopPreview.style.background = hex;
    if (el.colorPopName) el.colorPopName.textContent = I18N_HELPER.colorName(getCurrentLang(), nameOverride || meta.name);
    if (el.colorPopHex) el.colorPopHex.textContent = hex.toUpperCase();
  }

  function resolveColorNameByHex(hex) {
    const lower = String(hex || '').toLowerCase();
    const hit = DEFAULT_COLORS.find((c) => c.hex.toLowerCase() === lower);
    return hit ? hit.name : '自由色';
  }

  function recolorLayerCanvas(layer, newHex) {
    if (!layer || !layer.canvas) return;
    layer.paletteColor = newHex;
    if (layer.vectorStrokes && layer.vectorStrokes.length > 0) {
      for (let i = 0; i < layer.vectorStrokes.length; i++) {
        layer.vectorStrokes[i].color = newHex;
      }
    }
    if (!layer.hasInk) {
      markBaseCompDirty();
      return;
    }
    const w = layer.canvas.width;
    const h = layer.canvas.height;
    if (!_recolorBufCanvas) {
      _recolorBufCanvas = document.createElement('canvas');
      _recolorBufCtx = _recolorBufCanvas.getContext('2d');
    }
    if (_recolorBufCanvas.width !== w || _recolorBufCanvas.height !== h) {
      _recolorBufCanvas.width = w;
      _recolorBufCanvas.height = h;
    } else {
      _recolorBufCtx.setTransform(1, 0, 0, 1, 0, 0);
      _recolorBufCtx.globalCompositeOperation = 'source-over';
      _recolorBufCtx.globalAlpha = 1.0;
      _recolorBufCtx.clearRect(0, 0, w, h);
    }
    _recolorBufCtx.drawImage(layer.canvas, 0, 0);
    _recolorBufCtx.globalCompositeOperation = 'source-in';
    _recolorBufCtx.fillStyle = newHex;
    _recolorBufCtx.fillRect(0, 0, w, h);
    layer.ctx.save();
    layer.ctx.setTransform(1, 0, 0, 1, 0, 0);
    layer.ctx.globalCompositeOperation = 'source-over';
    layer.ctx.globalAlpha = 1.0;
    layer.ctx.clearRect(0, 0, w, h);
    layer.ctx.drawImage(_recolorBufCanvas, 0, 0);
    layer.ctx.restore();
    markBaseCompDirty();
  }

  function syncSwatchGridUI() {
    if (!el.swatchGrid) return;
    const btns = el.swatchGrid.querySelectorAll('.swatch');
    const editingLayer = !state.newLayerArmed ? getActiveLayer() : null;
    const editingHex = editingLayer
      ? (editingLayer.isSeal
        ? (editingLayer.paletteColor || '').toLowerCase()
        : (editingLayer.paletteIdx != null && editingLayer.paletteIdx >= 0
          ? (COLORS[editingLayer.paletteIdx]?.hex || '').toLowerCase()
          : (editingLayer.paletteColor || '').toLowerCase()))
      : null;
    btns.forEach((btn, idx) => {
      const slot = COLORS[idx];
      if (!slot) return;
      btn.style.background = slot.hex;
      btn.dataset.hex = slot.hex;
      btn.title = t('swatchTip', { name: slot.name });
      btn.setAttribute('aria-label', slot.name);
      let isActive = idx === state.activePaletteIdx;
      if (editingLayer) {
        if (editingLayer.isSeal) {
          isActive = editingHex === slot.hex.toLowerCase();
        } else if (editingLayer.paletteIdx != null && editingLayer.paletteIdx >= 0) {
          isActive = editingLayer.paletteIdx === idx;
        } else {
          isActive = false;
        }
      }
      btn.classList.toggle('active', isActive);
    });
  }

  function applyPaletteSlotColor(idx, newHex) {
    if (idx < 0 || idx >= COLORS.length) return;
    const prevName = COLORS[idx].name;
    const nextName = resolveColorNameByHex(newHex);
    COLORS[idx].hex = newHex;
    COLORS[idx].name = nextName;
    syncSwatchGridUI();
    for (const l of state.layers) {
      if (l.isSeal) continue;
      const lp = l.paletteIdx != null ? l.paletteIdx : 0;
      if (lp === idx) {
        recolorLayerCanvas(l, newHex);
        if (l.name === prevName || isAutoLayerName(l.name)) {
          const m = / (\d+)$/.exec(l.name || '');
          l.name = m ? `${nextName} ${m[1]}` : nextName;
        }
      }
    }
    if (state.activePaletteIdx === idx) {
      state.color = newHex;
      buildBrushTipAtlas(newHex);
      el.colorDot.style.background = newHex;
      el.customColor.value = newHex;
      updateColorHeader(newHex, COLORS[idx].name);
      bus.emit('brush:changed');
    }
    compositeDisplay(false);
    renderLayerList();
    if (typeof scheduleAutosave === 'function') scheduleAutosave();
  }

  function recolorSelectedLayerCustom(newHex, saveHistory = true) {
    const layer = getActiveLayer();
    if (!layer || !newHex) return;
    if (saveHistory) pushHistory(true);
    layer.paletteIdx = layer.isSeal ? null : -1;
    layer.paletteColor = newHex;
    recolorLayerCanvas(layer, newHex);
    if (!layer.isSeal) {
      state.color = newHex;
      buildBrushTipAtlas(newHex);
      el.colorDot.style.background = newHex;
      bus.emit('brush:changed');
    }
    compositeDisplay(false);
    renderLayerList();
    if (typeof scheduleAutosave === 'function') scheduleAutosave();
  }

  function selectPaletteSlot(idx, fromUser = true) {
    if (idx < 0 || idx >= COLORS.length) return;
    const prevIdx = state.activePaletteIdx;
    if (prevIdx !== idx) {
      savePaletteInk(prevIdx);
      state.activePaletteIdx = idx;
      const saved = state.inkByPalette && state.inkByPalette[idx];
      if (saved) {
        state.bellyInk = saved.bellyInk;
        state.tips = new Float32Array(saved.tips);
      } else {
        state.bellyInk = 1.0;
        state.tips.fill(1.0);
      }
      resetBristle();
      renderBrush3D();
    } else {
      state.activePaletteIdx = idx;
    }
    const hex = COLORS[idx].hex;
    state.color = hex;
    buildBrushTipAtlas(hex);
    el.colorDot.style.background = hex;
    el.customColor.value = hex;
    updateDeskToolsUI();
    if (!fromUser) {
      syncSwatchGridUI();
      updateColorHeader(hex, COLORS[idx].name);
    }
    if (fromUser) {
      const activeLayer = getActiveLayer();
      if (!state.newLayerArmed && activeLayer) {
        const curHex = activeLayer.isSeal
          ? (activeLayer.paletteColor || '').toLowerCase()
          : ((COLORS[activeLayer.paletteIdx != null ? activeLayer.paletteIdx : 0]?.hex) || activeLayer.paletteColor || '').toLowerCase();
        const sameSlot = !activeLayer.isSeal
          && (activeLayer.paletteIdx != null ? activeLayer.paletteIdx === idx : false)
          && (!activeLayer.paletteColor || activeLayer.paletteColor.toLowerCase() === hex.toLowerCase());
        if (!sameSlot && curHex !== hex.toLowerCase()) {
          pushHistory(true);
          if (activeLayer.isSeal) {
            activeLayer.paletteIdx = null;
            activeLayer.paletteColor = hex;
          } else {
            activeLayer.paletteIdx = idx;
            activeLayer.paletteColor = hex;
            if (isAutoLayerName(activeLayer.name)) {
              const baseName = (COLORS[idx] && COLORS[idx].name) ? COLORS[idx].name : `色 ${idx + 1}`;
              const others = state.layers.filter((l) => l.id !== activeLayer.id && !l.isSeal && (l.paletteIdx != null ? l.paletteIdx : 0) === idx).length;
              activeLayer.name = others > 0 ? `${baseName} ${others + 1}` : baseName;
            }
          }
          recolorLayerCanvas(activeLayer, hex);
          compositeDisplay(false);
          if (typeof scheduleAutosave === 'function') scheduleAutosave();
        }
        renderLayerList();
      } else {
        // 「新しいレイヤー」選択中：既存のレイヤーは一切変更せず、次に描く色だけを更新する
        renderLayerList();
      }
    }
    bus.emit('brush:changed');
  }

  return {
    getColorMeta,
    updateColorHeader,
    resolveColorNameByHex,
    recolorLayerCanvas,
    syncSwatchGridUI,
    applyPaletteSlotColor,
    recolorSelectedLayerCustom,
    selectPaletteSlot,
  };
}
