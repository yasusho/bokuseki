// UIイベント配線モジュール（パレット・用紙・筆・スライダー・ポップオーバー・レイヤー・全体イベント）
import { clamp, lerp } from './utils.js';
import { CURVE_PRESETS, sanitizePressureCal } from './pressure.js';
import { compositeSheetPigment, mergeLayersPigment, isOpaqueLightColor } from './pigment-mix.js';
import { traceCanvasToSvgPath } from './svg-trace.js';

  function createControlsBinder(ctx) {
    const { bus, state, el, t, COLORS, DEFAULT_COLORS, PAPERS } = ctx;
    const {
      paperCanvas, ensureBufferSizes, fitCanvas, compositeDisplay,
      renderPaper, getPaperAbsorb, getCurrentPaper, stopAllWetDiffusion, isDrawing,
      flushPendingSvgTraces,
    } = ctx.canvas;
    const {
      onPointerDown, onPointerMove, finishStroke,
      calibrateTiltNow, loadTiltCal, resetTiltCal, savePressureCal, ensureSplineCurve,
    } = ctx.input;
    const {
      brush3dState, buildBrushTipAtlas, renderBrush3D,
      updateBrush3DCursorFromEvent, updateBrushSizeDot, refillInk, wipeInk,
    } = ctx.brush;
    const {
      createLayer, getActiveLayer, recolorLayerCanvas, renderLayerList,
      selectPaletteSlot, applyPaletteSlotColor, recolorSelectedLayerCustom, isAutoLayerName, pushHistory, undo, redo,
    } = ctx.layers;
    const {
      setTool, showToast, drawPressureCurve, syncPaperBleedUI, syncSwatchGridUI,
      updateColorHeader, updateDeskToolsUI, updateHardwareAdaptiveUI,
      updateInkUI, updateOrientIcon, disarmNewDoc,
    } = ctx.ui;
    const { scheduleAutosave } = ctx.storage;

    let draggingCurveIdx = -1;
    let lastCurveTapTime = 0;
    let lastCurveTapIdx = -1;

  function bindPaletteControls() {
    // Curated 8-Color Swatches
    COLORS.forEach((c, idx) => {
      const btn = document.createElement('button');
      btn.className = 'swatch' + (idx === state.activePaletteIdx ? ' active' : '');
      btn.style.background = c.hex;
      btn.title = t('swatchTip', { name: c.name });
      btn.setAttribute('aria-label', c.name);
      btn.dataset.hex = c.hex;
      btn.dataset.idx = String(idx);
      btn.onclick = () => selectPaletteSlot(idx, true);
      btn.oncontextmenu = (e) => {
        e.preventDefault();
        selectPaletteSlot(idx, true);
        if (el.customColor) el.customColor.click();
      };
      btn.onmouseenter = () => updateColorHeader(COLORS[idx].hex, COLORS[idx].name);
      btn.onmouseleave = () => {
        if (!state.newLayerArmed) {
          const active = getActiveLayer();
          if (active) {
            const hex = active.isSeal
              ? (active.paletteColor || '#CF3A2C')
              : ((COLORS[active.paletteIdx != null ? active.paletteIdx : 0]?.hex) || active.paletteColor || state.color);
            const nm = (!active.isSeal && active.paletteIdx != null && COLORS[active.paletteIdx])
              ? COLORS[active.paletteIdx].name
              : active.name;
            updateColorHeader(hex, nm);
            return;
          }
        }
        updateColorHeader(COLORS[state.activePaletteIdx].hex, COLORS[state.activePaletteIdx].name);
      };
      el.swatchGrid.appendChild(btn);
    });
    updateOrientIcon();
    updateBrushSizeDot();
    updateColorHeader(state.color);
    let customColorHistorySaved = false;
    let customColorRaf = 0;
    let pendingCustomColor = null;
    el.customColor.oninput = (e) => {
      pendingCustomColor = e.target.value;
      if (customColorRaf) return;
      customColorRaf = requestAnimationFrame(() => {
        customColorRaf = 0;
        const val = pendingCustomColor;
        if (!val) return;
        if (!state.newLayerArmed && typeof recolorSelectedLayerCustom === 'function') {
          recolorSelectedLayerCustom(val, !customColorHistorySaved);
          customColorHistorySaved = true;
        } else {
          applyPaletteSlotColor(state.activePaletteIdx, val);
        }
      });
    };
    el.customColor.onchange = () => { customColorHistorySaved = false; };
    if (el.btnBackToNewPlate) {
      el.btnBackToNewPlate.onclick = (e) => {
        e.stopPropagation();
        state.newLayerArmed = true;
        selectPaletteSlot(state.activePaletteIdx != null ? state.activePaletteIdx : 0, false);
        renderLayerList();
      };
    }
    const btnResetPaletteEl = el.btnResetPalette;
    if (btnResetPaletteEl) {
      btnResetPaletteEl.onclick = () => {
        pushHistory(true);
        DEFAULT_COLORS.forEach((def, idx) => {
          if (!COLORS[idx]) return;
          const prevName = COLORS[idx].name;
          COLORS[idx].hex = def.hex;
          COLORS[idx].name = def.name;
          for (const l of state.layers) {
            if (l.isSeal) continue;
            const lp = l.paletteIdx != null ? l.paletteIdx : 0;
            if (lp === idx) {
              recolorLayerCanvas(l, def.hex);
              if (l.name === prevName || isAutoLayerName(l.name)) {
                const m = / (\d+)$/.exec(l.name || '');
                l.name = m ? `${def.name} ${m[1]}` : def.name;
              }
            }
          }
        });
        syncSwatchGridUI();
        const activeHex = COLORS[state.activePaletteIdx]?.hex || state.color;
        state.color = activeHex;
        buildBrushTipAtlas(activeHex);
        el.colorDot.style.background = activeHex;
        el.customColor.value = activeHex;
        updateColorHeader(activeHex, COLORS[state.activePaletteIdx]?.name);
        bus.emit('brush:changed');
        compositeDisplay(false);
        renderLayerList();
        if (typeof scheduleAutosave === 'function') scheduleAutosave();
        showToast('パレットを初期色に戻しました');
      };
    }
    const splitSliderEl = el.splitSlider;
    const splitStrengthValEl = el.splitStrengthVal;
    if (splitSliderEl) {
      splitSliderEl.oninput = (e) => {
        const pct = clamp(Math.round(Number(e.target.value)), 0, 100);
        state.splitStrength = pct / 100;
        if (splitStrengthValEl) splitStrengthValEl.textContent = pct + '%';
      };
    }
    const sheenSliderEl = el.sheenSlider;
    const sheenStrengthValEl = el.sheenStrengthVal;
    if (sheenSliderEl) {
      const SHEEN_LEVELS_6 = ['松煙（強）', '松煙', 'やや松煙', '標準', '油煙', '油煙（強）'];
      const sheenBtns = Array.from(document.querySelectorAll('.sheen-btn'));
      const syncSheenBtns = (pct) => {
        if (!sheenBtns.length) return;
        let bestBtn = sheenBtns[0];
        let bestDiff = Infinity;
        for (const b of sheenBtns) {
          const bp = Math.round(Number(b.dataset.sheen) * 100);
          const diff = Math.abs(bp - pct);
          if (diff < bestDiff) { bestDiff = diff; bestBtn = b; }
        }
        sheenBtns.forEach(b => b.classList.toggle('active', b === bestBtn));
      };
      const syncSheenTip = (pct) => {
        const lvlIdx = Math.min(5, Math.max(0, Math.floor((pct / 101) * 6)));
        const stage = SHEEN_LEVELS_6[lvlIdx];
        const tip = `光沢 ${pct}%：${stage}（${lvlIdx + 1}/6・0%: 松煙 / 100%: 油煙）`;
        sheenSliderEl.title = tip;
        sheenSliderEl.setAttribute('aria-valuetext', `${stage} ${pct}%`);
        const lblWrap = sheenSliderEl.previousElementSibling;
        if (lblWrap && lblWrap.classList.contains('ink-finish-lbl')) lblWrap.title = tip;
        syncSheenBtns(pct);
      };
      window._syncSheenTip = syncSheenTip;
      sheenBtns.forEach((btn) => {
        btn.onclick = () => {
          const v = clamp(Number(btn.dataset.sheen), 0, 1);
          const pct = Math.round(v * 100);
          state.sheenStrength = v;
          sheenSliderEl.value = String(pct);
          if (sheenStrengthValEl) sheenStrengthValEl.textContent = pct + '%';
          syncSheenTip(pct);
        };
      });
      syncSheenTip(clamp(Math.round((state.sheenStrength != null ? state.sheenStrength : 0.5) * 100), 0, 100));
      sheenSliderEl.oninput = (e) => {
        const pct = clamp(Math.round(Number(e.target.value)), 0, 100);
        state.sheenStrength = pct / 100;
        if (sheenStrengthValEl) sheenStrengthValEl.textContent = pct + '%';
        syncSheenTip(pct);
      };
    }
    const metallicToggleEl = el.metallicToggle;
    if (metallicToggleEl) {
      metallicToggleEl.checked = !!state.metallic;
      if (el.inkFoilBadge) el.inkFoilBadge.hidden = !state.metallic;
      metallicToggleEl.onchange = (e) => {
        state.metallic = !!e.target.checked;
        if (el.inkFoilBadge) el.inkFoilBadge.hidden = !state.metallic;
      };
    }

    // Paper grid
  }

  function bindPaperControls() {
    const getHexLuminance = (hex) => {
      if (typeof hex !== 'string') return 1;
      const m = /^#?([0-9a-fA-F]{6})$/.exec(hex.trim());
      if (!m) return 1;
      const n = parseInt(m[1], 16);
      const r = ((n >> 16) & 255) / 255;
      const g = ((n >> 8) & 255) / 255;
      const b = (n & 255) / 255;
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const warnIfDarkOnDark = (isDarkPaper) => {
      if (isDarkPaper && getHexLuminance(state.color) < 0.25) {
        showToast('暗い用紙です。墨色が見えにくい場合は胡粉・朱などへ切り替えてください', 3400);
      }
    };
    PAPERS.forEach(p => {
      const btn = document.createElement('button');
      btn.className = 'paper-chip' + (p.id === state.paperId ? ' active' : '');
      btn.textContent = p.name;
      btn.style.background = p.bg;
      btn.style.color = p.dark ? '#F0ECE4' : '#1F1D1B';
      btn.onclick = () => {
        state.paperId = p.id;
        state.paperBleed = Number.isFinite(p.absorb) ? p.absorb : 0.90;
        syncPaperBleedUI();
        state.customBg = null;
        if (el.customPaperBg) el.customPaperBg.value = p.bg;
        el.paperGrid.querySelectorAll('.paper-chip').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        renderPaper();
        renderLayerList();
        drawPressureCurve();
        renderBrush3D();
        compositeDisplay(false);
        warnIfDarkOnDark(!!p.dark);
      };
      el.paperGrid.appendChild(btn);
    });
    if (el.customPaperBg) {
      el.customPaperBg.oninput = (e) => {
        state.customBg = e.target.value;
        renderPaper();
        renderLayerList();
        drawPressureCurve();
        renderBrush3D();
        compositeDisplay(false);
      };
      el.customPaperBg.onchange = (e) => {
        warnIfDarkOnDark(getHexLuminance(e.target.value) < 0.22);
      };
    }
    if (el.btnLoadPaperTex && el.paperTexInput) {
      el.btnLoadPaperTex.onclick = () => el.paperTexInput.click();
      el.paperTexInput.onchange = (e) => {
        const file = e.target.files && e.target.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = (ev) => {
          const img = new Image();
          img.onload = () => {
            state.customPaperImg = img;
            if (el.btnClearPaperTex) el.btnClearPaperTex.style.display = 'inline-flex';
            renderPaper();
            compositeDisplay(false);
            showToast('紙画像を読み込みました');
          };
          img.src = ev.target.result;
        };
        reader.readAsDataURL(file);
        e.target.value = '';
      };
    }
    if (el.btnClearPaperTex) {
      el.btnClearPaperTex.onclick = () => {
        state.customPaperImg = null;
        el.btnClearPaperTex.style.display = 'none';
        renderPaper();
        compositeDisplay(false);
        showToast('標準の和紙に戻しました');
      };
    }
    if (el.btnResetPaperBg) {
      el.btnResetPaperBg.onclick = () => {
        state.customBg = null;
        const base = PAPERS.find(p => p.id === state.paperId) || PAPERS[0];
        if (el.customPaperBg) el.customPaperBg.value = base.bg;
        renderPaper();
        renderLayerList();
        drawPressureCurve();
        renderBrush3D();
        compositeDisplay(false);
      };
    }

    // 毛質（硬さ・柔らかさ 連続アナログ＋プリセット同期）
  }

  function bindBrushPhysicsControls(ctrl) {
    const hairSliderEl = el.hairSlider;
    const hairSoftnessValEl = el.hairSoftnessVal;
    const tipSliderEl = el.tipSlider;
    const tipLengthValEl = el.tipLengthVal;

    const updateHairTipRailUI = () => {
      const hs = clamp(state.hairSoftness, 0, 1);
      const tl = clamp(state.tipLengthRatio, 0, 1);

      if (el.hairIconPath) {
        const x0 = lerp(12, 7, hs).toFixed(1);
        const qx = lerp(12, 7, hs).toFixed(1);
        const qy = lerp(11.3, 16.5, hs).toFixed(1);
        const ex = lerp(12, 18.5, hs).toFixed(1);
        el.hairIconPath.setAttribute('d', `M${x0} 4.5 Q ${qx} ${qy} ${ex} 18.2`);
      }
      if (el.hairBars) {
        const lv = hs < 0.34 ? 1 : hs < 0.67 ? 2 : 3;
        el.hairBars.querySelectorAll('.rail-seg').forEach((seg, i) => {
          seg.style.background = i < lv ? 'var(--fg-main)' : 'var(--border)';
          seg.style.opacity = i < lv ? '0.85' : '0.45';
        });
      }
      if (hairSliderEl) hairSliderEl.value = String(Math.round(hs * 100));
      if (hairSoftnessValEl) hairSoftnessValEl.textContent = Math.round(hs * 100) + '%';

      if (el.tipIconPath) {
        const tipY = lerp(14.2, 21.4, tl).toFixed(1);
        const midY = lerp(11.5, 17.5, tl).toFixed(1);
        const ctrlY = lerp(9.5, 12.0, tl).toFixed(1);
        const halfW = lerp(2.5, 2.3, tl);
        const xL = (10 - halfW).toFixed(1);
        const xR = (10 + halfW).toFixed(1);
        const bulge = lerp(3.6, 3.0, tl);
        const bxL = (10 - bulge).toFixed(1);
        const bxR = (10 + bulge).toFixed(1);
        el.tipIconPath.setAttribute(
          'd',
          `M${xL} 6.5 L${xR} 6.5 C${bxR} ${ctrlY} ${(10 + halfW * 0.95).toFixed(1)} ${midY} 10 ${tipY} C${(10 - halfW * 0.95).toFixed(1)} ${midY} ${bxL} ${ctrlY} ${xL} 6.5 Z`
        );
        const mEl = el.tipMeasurePath;
        const mEnd = lerp(14.0, 21.0, tl).toFixed(1);
        if (mEl) mEl.setAttribute('d', `M17.5 6.5 V${mEnd} M16 6.5 H19 M16 ${mEnd} H19`);
      }
      if (el.tipBars) {
        const lv = tl < 0.34 ? 1 : tl < 0.67 ? 2 : 3;
        el.tipBars.querySelectorAll('.rail-seg').forEach((seg, i) => {
          seg.style.background = i < lv ? 'var(--fg-main)' : 'var(--border)';
          seg.style.opacity = i < lv ? '0.85' : '0.45';
        });
      }
      if (tipSliderEl) tipSliderEl.value = String(Math.round(tl * 100));
      if (tipLengthValEl) tipLengthValEl.textContent = Math.round(tl * 100) + '%';
    };

    const applyHairSoftness = (ratio) => {
      const hs = clamp(Number(ratio), 0, 1);
      if (!Number.isFinite(hs)) return;
      state.hairSoftness = hs;
      const a = hs <= 0.5 ? CURVE_PRESETS.langhao : CURVE_PRESETS.jianhao;
      const b = hs <= 0.5 ? CURVE_PRESETS.jianhao : CURVE_PRESETS.yanghao;
      const k = hs <= 0.5 ? hs * 2 : (hs - 0.5) * 2;
      state.pressureCurve = [
        { x: lerp(a[0].x, b[0].x, k), y: lerp(a[0].y, b[0].y, k) },
        { x: lerp(a[1].x, b[1].x, k), y: lerp(a[1].y, b[1].y, k) }
      ];
      state.curvePreset = hs < 0.34 ? 'langhao' : hs < 0.67 ? 'jianhao' : 'yanghao';
      document.querySelectorAll('[data-curve]').forEach(btn => {
        const target = btn.dataset.curve === 'langhao' ? 0 : btn.dataset.curve === 'jianhao' ? 0.5 : 1;
        btn.classList.toggle('active', Math.abs(hs - target) <= 0.08);
      });
      updateHairTipRailUI();
      drawPressureCurve();
      renderBrush3D();
    };

    const applyHairPreset = (key) => {
      const rMap = { langhao: 0, jianhao: 0.5, yanghao: 1 };
      if (!(key in rMap)) return;
      applyHairSoftness(rMap[key]);
    };

    document.querySelectorAll('[data-curve]').forEach(btn => {
      btn.onclick = () => applyHairPreset(btn.dataset.curve);
    });
    if (hairSliderEl) {
      hairSliderEl.oninput = (e) => applyHairSoftness(Number(e.target.value) / 100);
    }

    // 穂の長さ（連続アナログ＋短鋒・中鋒・長鋒プリセット同期）
    const applyTipLengthRatio = (ratio) => {
      const tl = clamp(Number(ratio), 0, 1);
      if (!Number.isFinite(tl)) return;
      state.tipLengthRatio = tl;
      state.tipLength = tl < 0.34 ? 'short' : tl < 0.67 ? 'medium' : 'long';
      document.querySelectorAll('.tip-len-btn').forEach(btn => {
        const target = btn.dataset.tiplen === 'short' ? 0 : btn.dataset.tiplen === 'medium' ? 0.5 : 1;
        btn.classList.toggle('active', Math.abs(tl - target) <= 0.08);
      });
      updateHairTipRailUI();
      renderBrush3D();
    };

    const applyTipLength = (lenKey) => {
      const rMap = { short: 0, medium: 0.5, long: 1 };
      if (!(lenKey in rMap)) return;
      applyTipLengthRatio(rMap[lenKey]);
    };

    document.querySelectorAll('.tip-len-btn').forEach(btn => {
      btn.onclick = () => applyTipLength(btn.dataset.tiplen);
    });
    if (tipSliderEl) {
      tipSliderEl.oninput = (e) => applyTipLengthRatio(Number(e.target.value) / 100);
    }

    el.btnCurveReset.onclick = () => applyHairPreset('jianhao');

    const curveToNorm = (e) => {
      const rect = el.pressureCurveCanvas.getBoundingClientRect();
      const pad = 10;
      const x = clamp(((e.clientX - rect.left) - pad) / Math.max(1, rect.width - pad * 2), 0, 1);
      const y = clamp(1 - ((e.clientY - rect.top) - pad) / Math.max(1, rect.height - pad * 2), 0, 1);
      return { x, y };
    };

    const findNearestCurvePt = (e, hitPx) => {
      const pts = ensureSplineCurve();
      const rect = el.pressureCurveCanvas.getBoundingClientRect();
      const pad = 10;
      const iw = Math.max(1, rect.width - pad * 2);
      const ih = Math.max(1, rect.height - pad * 2);
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      let bestIdx = -1;
      let bestDist = hitPx;
      pts.forEach((p, idx) => {
        const px = pad + p.x * iw;
        const py = pad + (1 - p.y) * ih;
        const d = Math.hypot(mx - px, my - py);
        if (d <= bestDist) { bestDist = d; bestIdx = idx; }
      });
      return bestIdx;
    };

    el.pressureCurveCanvas.onpointerdown = (e) => {
      e.preventDefault();
      const pts = ensureSplineCurve();
      const hitIdx = findNearestCurvePt(e, 18);
      const now = performance.now();
      if (hitIdx > 0 && hitIdx < pts.length - 1 && hitIdx === lastCurveTapIdx && now - lastCurveTapTime < 340) {
        // 中間点をダブルタップで削除
        pts.splice(hitIdx, 1);
        lastCurveTapIdx = -1;
        draggingCurveIdx = -1;
        drawPressureCurve();
        return;
      }
      lastCurveTapTime = now;
      lastCurveTapIdx = hitIdx;
      el.pressureCurveCanvas.setPointerCapture(e.pointerId);
      if (hitIdx >= 0) {
        draggingCurveIdx = hitIdx;
      } else if (pts.length < 9) {
        // 空き領域タップで新しい制御点を追加（最大9点）
        const np = curveToNorm(e);
        np.x = clamp(np.x, 0.04, 0.96);
        pts.push(np);
        pts.sort((a, b) => a.x - b.x);
        draggingCurveIdx = pts.indexOf(np);
      } else {
        draggingCurveIdx = -1;
      }
      drawPressureCurve();
    };
    el.pressureCurveCanvas.onpointermove = (e) => {
      if (draggingCurveIdx < 0) return;
      const pts = ensureSplineCurve();
      const np = curveToNorm(e);
      if (draggingCurveIdx === 0) {
        pts[0].x = 0;
        pts[0].y = clamp(np.y, 0, 0.98);
      } else if (draggingCurveIdx === pts.length - 1) {
        pts[pts.length - 1].x = 1;
        pts[pts.length - 1].y = clamp(np.y, 0.05, 1);
      } else {
        const minX = pts[draggingCurveIdx - 1].x + 0.03;
        const maxX = pts[draggingCurveIdx + 1].x - 0.03;
        pts[draggingCurveIdx].x = clamp(np.x, minX, maxX);
        pts[draggingCurveIdx].y = clamp(np.y, 0, 1);
      }
      drawPressureCurve();
    };
    el.pressureCurveCanvas.onpointerup = () => { draggingCurveIdx = -1; };
    el.pressureCurveCanvas.onpointercancel = () => { draggingCurveIdx = -1; };
    el.pressureCurveCanvas.oncontextmenu = (e) => {
      e.preventDefault();
      const pts = ensureSplineCurve();
      const hitIdx = findNearestCurvePt(e, 18);
      if (hitIdx > 0 && hitIdx < pts.length - 1) {
        pts.splice(hitIdx, 1);
        drawPressureCurve();
      }
    };

    // Sliders & toggles
    ctrl.updateHairTipRailUI = updateHairTipRailUI;
    ctrl.applyHairSoftness = applyHairSoftness;
    ctrl.applyTipLengthRatio = applyTipLengthRatio;
  }

  function bindBrushSliders(ctrl) {
    const { applyHairSoftness, applyTipLengthRatio } = ctrl;
    el.brushSize.oninput = (e) => {
      state.brushSize = Number(e.target.value);
      updateBrushSizeDot();
      renderBrush3D();
    };
    el.inkDensity.oninput = (e) => {
      state.inkDensity = Number(e.target.value) / 100;
      el.inkDensityVal.textContent = e.target.value + '%';
      updateDeskToolsUI();
    };
    el.inkCap.oninput = (e) => {
      state.inkCapacity = Number(e.target.value) / 100;
      el.inkCapVal.textContent = state.inkCapacity.toFixed(1) + 'x';
    };
    el.infiniteInk.onchange = (e) => {
      state.infiniteInk = e.target.checked;
      updateInkUI();
    };
    const bindInlineValueInput = (valEl, opts) => {
      if (!valEl || valEl.dataset.inlineBound) return;
      valEl.dataset.inlineBound = '1';
      valEl.classList.add('is-editable');
      valEl.tabIndex = 0;
      valEl.title = (valEl.title ? valEl.title + ' / ' : '') + 'クリックで直接入力';
      const startEdit = () => {
        if (valEl.dataset.editing === '1') return;
        valEl.dataset.editing = '1';
        const cur = opts.getValue();
        const inp = document.createElement('input');
        inp.type = 'text';
        inp.inputMode = 'decimal';
        inp.className = 'slider-val-input';
        inp.value = String(cur);
        inp.setAttribute('aria-label', opts.ariaLabel || '数値を入力');
        const prevText = valEl.textContent;
        const finish = (commit) => {
          if (valEl.dataset.editing !== '1') return;
          valEl.dataset.editing = '';
          if (inp.parentNode === valEl) inp.remove();
          valEl.textContent = prevText;
          if (commit) {
            const raw = inp.value.replace(/[^\d.\-]/g, '');
            const num = parseFloat(raw);
            if (Number.isFinite(num)) {
              const v = clamp(opts.round ? opts.round(num) : num, opts.min, opts.max);
              opts.apply(v);
            }
          }
        };
        inp.onkeydown = (ev) => {
          ev.stopPropagation();
          if (ev.key === 'Enter') {
            ev.preventDefault();
            finish(true);
          } else if (ev.key === 'Escape') {
            ev.preventDefault();
            finish(false);
          }
        };
        inp.onblur = () => finish(true);
        inp.onclick = (ev) => ev.stopPropagation();
        inp.onpointerdown = (ev) => ev.stopPropagation();
        valEl.textContent = '';
        valEl.appendChild(inp);
        inp.focus();
        inp.select();
      };
      valEl.addEventListener('click', (ev) => {
        ev.stopPropagation();
        startEdit();
      });
      valEl.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter' || ev.key === ' ') {
          ev.preventDefault();
          ev.stopPropagation();
          startEdit();
        }
      });
    };
    const applyWaterAmount = (val, maxVal = 3.0) => {
      const w = clamp(Number(val), 0, maxVal);
      state.waterAmount = w;
      const pct = Math.round(w * 100);
      if (el.waterAmount) el.waterAmount.value = String(clamp(pct, 0, 100));
      if (el.waterAmountVal) el.waterAmountVal.textContent = pct + '%';
      updateDeskToolsUI();
      document.querySelectorAll('.water-btn').forEach(b => {
        b.classList.toggle('active', Math.abs(Number(b.dataset.water) - w) < 0.04);
      });
      renderBrush3D();
    };
    if (el.waterAmount) {
      el.waterAmount.oninput = (e) => applyWaterAmount(Number(e.target.value) / 100, 1.0);
    }
    bindInlineValueInput(el.waterAmountVal, {
      getValue: () => Math.round((state.waterAmount != null ? state.waterAmount : 0.4) * 100),
      min: 0, max: 300, round: Math.round,
      ariaLabel: '水量を直接入力（%）',
      apply: (pct) => applyWaterAmount(pct / 100, 3.0),
    });
    bindInlineValueInput(el.inkDensityVal, {
      getValue: () => Math.round((state.inkDensity != null ? state.inkDensity : 1.0) * 100),
      min: 1, max: 100, round: Math.round,
      ariaLabel: '墨の濃さを直接入力（%）',
      apply: (pct) => {
        state.inkDensity = pct / 100;
        if (el.inkDensity) el.inkDensity.value = String(clamp(pct, 20, 100));
        if (el.inkDensityVal) el.inkDensityVal.textContent = pct + '%';
        updateDeskToolsUI();
      },
    });
    bindInlineValueInput(el.sheenStrengthVal, {
      getValue: () => Math.round((state.sheenStrength != null ? state.sheenStrength : 0.5) * 100),
      min: 0, max: 100, round: Math.round,
      ariaLabel: '光沢を直接入力（%）',
      apply: (pct) => {
        state.sheenStrength = pct / 100;
        if (el.sheenSlider) el.sheenSlider.value = String(pct);
        if (el.sheenStrengthVal) el.sheenStrengthVal.textContent = pct + '%';
        if (typeof window._syncSheenTip === 'function') window._syncSheenTip(pct);
      },
    });
    bindInlineValueInput(el.sizePopVal, {
      getValue: () => Math.round(state.brushSize),
      min: 1, max: 500, round: Math.round,
      ariaLabel: '筆の太さを直接入力（px）',
      apply: (px) => {
        state.brushSize = px;
        if (el.brushSize) el.brushSize.value = String(clamp(px, 6, 160));
        updateBrushSizeDot();
        renderBrush3D();
      },
    });
    // 硯・墨つぎ（純粋な墨つぎアクションボタン）
    if (el.inkstoneBtn) {
      el.inkstoneBtn.onclick = () => {
        refillInk();
        el.inkstoneBtn.classList.remove('pulse');
        void el.inkstoneBtn.offsetWidth;
        el.inkstoneBtn.classList.add('pulse');
      };
    }
    // 穂先の余分な墨を落とす（しごき）
    if (el.wipeInkBtn && wipeInk) {
      el.wipeInkBtn.onclick = () => {
        wipeInk();
        el.wipeInkBtn.classList.remove('pulse');
        void el.wipeInkBtn.offsetWidth;
        el.wipeInkBtn.classList.add('pulse');
      };
    }

    if (el.btnHairType) {
      el.btnHairType.onwheel = (e) => {
        e.preventDefault();
        applyHairSoftness(clamp(state.hairSoftness + (e.deltaY < 0 ? 0.05 : -0.05), 0, 1));
      };
    }
    if (el.btnTipLength) {
      el.btnTipLength.onwheel = (e) => {
        e.preventDefault();
        applyTipLengthRatio(clamp(state.tipLengthRatio + (e.deltaY < 0 ? 0.05 : -0.05), 0, 1));
      };
    }
    document.querySelectorAll('.water-btn[data-water]').forEach(btn => {
      btn.onclick = () => {
        applyWaterAmount(btn.dataset.water);
      };
    });

    const toggleBrush3D = (show) => {
      state.showBrush3D = show;
      if (el.btnBrush3D) el.btnBrush3D.classList.toggle('active', show);
      renderBrush3D();
    };
    if (el.btnBrush3D) {
      el.btnBrush3D.onclick = () => toggleBrush3D(!state.showBrush3D);
    }

    el.dryStrength.oninput = (e) => {
      state.dryStrength = Number(e.target.value) / 100;
      el.dryStrengthVal.textContent = e.target.value + '%';
    };
    if (el.splatterStrength) {
      el.splatterStrength.oninput = (e) => {
        state.splatterStrength = Number(e.target.value) / 100;
        if (el.splatterStrengthVal) el.splatterStrengthVal.textContent = e.target.value + '%';
      };
    }
    el.smoothLevel.oninput = (e) => {
      state.smoothLevel = Number(e.target.value) / 100;
      el.smoothLevelVal.textContent = e.target.value + '%';
    };
    if (el.speedSens) {
      el.speedSens.oninput = (e) => {
        state.speedSens = Number(e.target.value) / 100;
        if (el.speedSensVal) el.speedSensVal.textContent = e.target.value + '%';
      };
    }
    el.tiltSens.oninput = (e) => {
      state.tiltSens = Number(e.target.value) / 100;
      el.tiltSensVal.textContent = e.target.value + '%';
    };
    if (el.twistSens) {
      el.twistSens.oninput = (e) => {
        state.twistSens = Number(e.target.value) / 100;
        if (el.twistSensVal) el.twistSensVal.textContent = e.target.value + '%';
      };
    }
    if (el.btnCalTilt) el.btnCalTilt.onclick = calibrateTiltNow;
    if (el.btnResetTilt) el.btnResetTilt.onclick = resetTiltCal;
    loadTiltCal();
    const PAPER_SIZE_PRESETS = {
      default: [1600, 1131],
      hanshi: [1350, 1800],
      hansetsu: [700, 2400],
      tanzaku: [420, 2040],
      shikishi: [1440, 1620],
      square: [1500, 1500]
    };
    const syncSheetSizeInputs = () => {
      if (el.customSheetW) el.customSheetW.value = String(state.sheetW);
      if (el.customSheetH) el.customSheetH.value = String(state.sheetH);
    };
    const applySheetDimensions = (nw, nh, presetKey = 'custom', opts = {}) => {
      const rawWStr = String(nw ?? '').trim();
      const rawHStr = String(nh ?? '').trim();
      const rawW = Number(rawWStr);
      const rawH = Number(rawHStr);
      const invalidInput = rawWStr === '' || rawHStr === '' || !Number.isFinite(rawW) || !Number.isFinite(rawH);
      const w = invalidInput ? state.sheetW : clamp(Math.round(rawW), 200, 4000);
      const h = invalidInput ? state.sheetH : clamp(Math.round(rawH), 200, 4000);
      if (invalidInput) {
        syncSheetSizeInputs();
        showToast('サイズは200〜4000pxの数値で入力してください', 2800);
        return;
      }
      const wasAdjusted = rawW !== w || rawH !== h;
      const prevW = state.sheetW;
      const prevH = state.sheetH;
      if (w === prevW && h === prevH && state.paperSizePreset === presetKey) {
        if (el.paperSizePreset) el.paperSizePreset.value = presetKey;
        if (typeof syncCustomSizeRow === 'function') syncCustomSizeRow();
        syncSheetSizeInputs();
        if (wasAdjusted) {
          showToast(`サイズを範囲内（200〜4000px）に補正しました（${w}×${h}）`, 2800);
        }
        return;
      }
      const hasArtwork = state.layers.some(l => l.hasInk || (l.vectorStrokes && l.vectorStrokes.length > 0));
      const isShrinking = w < prevW || h < prevH;
      let fitMode = opts.fitMode || 'center';
      if (hasArtwork && isShrinking && !opts.skipConfirm) {
        const msg = `サイズを縮小します（${prevW}×${prevH} → ${w}×${h}）。\n\nOK：作品全体を縮小して収める（切れません）\nキャンセル：サイズ変更を中止`;
        if (!window.confirm(msg)) {
          if (el.paperSizePreset) el.paperSizePreset.value = state.paperSizePreset || 'default';
          if (typeof syncCustomSizeRow === 'function') syncCustomSizeRow();
          syncSheetSizeInputs();
          return;
        }
        fitMode = 'fit';
      }
      pushHistory(true);
      stopAllWetDiffusion();
      const prevOrient = state.orientation;
      state.paperSizePreset = presetKey;
      state.sheetW = w;
      state.sheetH = h;
      state.orientation = w >= h ? 'landscape' : 'portrait';
      if (prevOrient !== state.orientation) {
        const tmpCols = state.guideCols;
        state.guideCols = state.guideRows;
        state.guideRows = tmpCols;
        if (state.guideMode === 'keishi-v') state.guideMode = 'keishi-h';
        else if (state.guideMode === 'keishi-h') state.guideMode = 'keishi-v';
        if (el.guideMode) el.guideMode.value = state.guideMode;
        if (typeof syncGuideOptionsUI === 'function') syncGuideOptionsUI();
      }
      updateOrientIcon();
      ensureBufferSizes();
      const scale = fitMode === 'fit' ? Math.min(w / prevW, h / prevH) : 1;
      const drawW = Math.round(prevW * scale);
      const drawH = Math.round(prevH * scale);
      const ox = Math.round((w - drawW) / 2);
      const oy = Math.round((h - drawH) / 2);
      for (const l of state.layers) {
        const c = document.createElement('canvas');
        c.width = state.sheetW;
        c.height = state.sheetH;
        const cx = c.getContext('2d');
        if (l.hasInk) {
          cx.imageSmoothingEnabled = true;
          if ('imageSmoothingQuality' in cx) cx.imageSmoothingQuality = 'high';
          cx.drawImage(l.canvas, 0, 0, prevW, prevH, ox, oy, drawW, drawH);
        }
        l.canvas = c;
        l.ctx = cx;
        if (l.vectorStrokes) {
          l.vectorStrokes = l.vectorStrokes.map(s => ({
            ...s,
            points: s.points.map(p => ({ ...p, x: Number((p.x * scale + ox).toFixed(2)), y: Number((p.y * scale + oy).toFixed(2)) }))
          }));
        }
      }
      if (el.paperSizePreset) el.paperSizePreset.value = presetKey;
      if (typeof syncCustomSizeRow === 'function') syncCustomSizeRow();
      syncSheetSizeInputs();
      renderPaper();
      fitCanvas();
      renderLayerList();
      compositeDisplay(false);
      showToast(
        wasAdjusted
          ? `サイズを範囲内（200〜4000px）に補正しました（${state.sheetW}×${state.sheetH}）`
          : t('toastCanvasResized', { w: state.sheetW, h: state.sheetH }),
        wasAdjusted ? 3000 : undefined
      );
    };
    const syncCustomSizeRow = () => {
      if (!el.customSheetSizeRow) return;
      el.customSheetSizeRow.style.display = state.paperSizePreset === 'custom' ? 'flex' : 'none';
    };
    const applyPaperSizePreset = (presetKey) => {
      if (presetKey === 'custom') {
        state.paperSizePreset = 'custom';
        syncSheetSizeInputs();
        syncCustomSizeRow();
        return;
      }
      const base = PAPER_SIZE_PRESETS[presetKey];
      if (!base) return;
      // 用紙プリセットは固有の向き（半紙・半切・短冊は縦、デフォルトは横）をそのまま反映
      applySheetDimensions(base[0], base[1], presetKey);
    };
    if (el.paperSizePreset) {
      el.paperSizePreset.onchange = (e) => applyPaperSizePreset(e.target.value);
    }
    if (el.btnApplySheetSize && el.customSheetW && el.customSheetH) {
      const commitCustomSize = () => applySheetDimensions(el.customSheetW.value, el.customSheetH.value, 'custom');
      el.btnApplySheetSize.onclick = commitCustomSize;
      [el.customSheetW, el.customSheetH].forEach(inp => {
        inp.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            commitCustomSize();
          }
        });
      });
    }
    syncSheetSizeInputs();
    if (el.btnLoadGuideImg && el.guideImgInput) {
      el.btnLoadGuideImg.onclick = () => el.guideImgInput.click();
      el.guideImgInput.onchange = (e) => {
        const file = e.target.files && e.target.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = () => {
          const img = new Image();
          img.onload = () => {
            state.guideImg = img;
            if (el.btnClearGuideImg) el.btnClearGuideImg.style.display = '';
            if (el.guideImgOpacityRow) el.guideImgOpacityRow.style.display = '';
            renderPaper();
            compositeDisplay(false);
            showToast('罫紙画像を読み込みました');
          };
          img.src = reader.result;
        };
        reader.readAsDataURL(file);
        e.target.value = '';
      };
    }
    if (el.btnClearGuideImg) {
      el.btnClearGuideImg.onclick = () => {
        state.guideImg = null;
        el.btnClearGuideImg.style.display = 'none';
        if (el.guideImgOpacityRow) el.guideImgOpacityRow.style.display = 'none';
        renderPaper();
        compositeDisplay(false);
        showToast('罫紙画像を解除しました');
      };
    }
    if (el.guideImgOpacity) {
      el.guideImgOpacity.oninput = (e) => {
        const pct = clamp(Number(e.target.value), 10, 100);
        state.guideImgOpacity = pct / 100;
        if (el.guideImgOpacityVal) el.guideImgOpacityVal.textContent = pct + '%';
        renderPaper();
        compositeDisplay(false);
      };
    }
    const syncGuideOptionsUI = () => {
      const mode = state.guideMode || 'none';
      if (el.guideOptionsBox) {
        el.guideOptionsBox.style.display = mode === 'none' ? 'none' : 'flex';
      }
      if (el.guideGridRow) {
        const hasGrid = ['keishi-v', 'keishi-h', 'mizige', 'jiugong'].includes(mode);
        el.guideGridRow.style.display = hasGrid ? 'flex' : 'none';
      }
      if (el.guideCols) {
        el.guideCols.value = state.guideCols;
        el.guideCols.disabled = (mode === 'keishi-h');
      }
      if (el.guideRows) {
        el.guideRows.value = state.guideRows;
        el.guideRows.disabled = (mode === 'keishi-v');
      }
      if (el.guideMargin) {
        const pct = Math.round((state.guideMargin != null ? state.guideMargin : 0.06) * 100);
        el.guideMargin.value = pct;
        if (el.guideMarginVal) el.guideMarginVal.textContent = pct + '%';
      }
      if (el.guideOpacity) {
        const op = Math.round((state.guideOpacity != null ? state.guideOpacity : 0.50) * 100);
        el.guideOpacity.value = op;
        if (el.guideOpacityVal) el.guideOpacityVal.textContent = op + '%';
      }
      if (el.guideColorMode) el.guideColorMode.value = state.guideColorMode || 'auto';
    };
    const applyGuideRedraw = () => { renderPaper(); compositeDisplay(false); };
    el.guideMode.onchange = (e) => {
      state.guideMode = e.target.value;
      // モードに応じた自然な初期列×行
      if (state.guideMode === 'keishi-v' && state.guideCols < 4) state.guideCols = 8;
      if (state.guideMode === 'keishi-h' && state.guideRows < 4) state.guideRows = 6;
      syncGuideOptionsUI();
      applyGuideRedraw();
    };
    if (el.guideCols) {
      el.guideCols.onchange = () => {
        state.guideCols = clamp(parseInt(el.guideCols.value, 10) || 1, 1, 24);
        el.guideCols.value = state.guideCols;
        applyGuideRedraw();
      };
    }
    if (el.guideRows) {
      el.guideRows.onchange = () => {
        state.guideRows = clamp(parseInt(el.guideRows.value, 10) || 1, 1, 24);
        el.guideRows.value = state.guideRows;
        applyGuideRedraw();
      };
    }
    if (el.guideMargin) {
      el.guideMargin.oninput = () => {
        const pct = clamp(parseInt(el.guideMargin.value, 10) || 0, 0, 20);
        state.guideMargin = pct / 100;
        if (el.guideMarginVal) el.guideMarginVal.textContent = pct + '%';
        applyGuideRedraw();
      };
    }
    if (el.guideOpacity) {
      el.guideOpacity.oninput = () => {
        const op = clamp(parseInt(el.guideOpacity.value, 10) || 50, 10, 100);
        state.guideOpacity = op / 100;
        if (el.guideOpacityVal) el.guideOpacityVal.textContent = op + '%';
        applyGuideRedraw();
      };
    }
    if (el.guideColorMode) {
      el.guideColorMode.onchange = () => {
        state.guideColorMode = el.guideColorMode.value;
        applyGuideRedraw();
      };
    }
    syncGuideOptionsUI();

    // Unified dynamic popover positioning & toggle
    ctrl.syncSheetSizeInputs = syncSheetSizeInputs;
    ctrl.applySheetDimensions = applySheetDimensions;
    ctrl.syncGuideOptionsUI = syncGuideOptionsUI;
  }

  function bindPopoverAndToolControls(ctrl) {
    const { updateHairTipRailUI, applySheetDimensions, syncGuideOptionsUI } = ctrl;
    const positionPopover = (popEl, anchorEl) => {
      if (!popEl || !anchorEl || window.innerWidth <= 720) return;
      const aRect = anchorEl.getBoundingClientRect();
      const pRect = popEl.getBoundingClientRect();
      popEl.style.bottom = 'auto';
      if (anchorEl.closest('.top-bar')) {
        const targetLeft = clamp(aRect.right - pRect.width, 8, Math.max(8, window.innerWidth - pRect.width - 8));
        popEl.style.left = Math.round(targetLeft) + 'px';
        popEl.style.top = Math.round(aRect.bottom + 6) + 'px';
        return;
      }
      popEl.style.left = Math.round(aRect.right + 10) + 'px';
      const maxTop = Math.max(46, window.innerHeight - pRect.height - 10);
      const targetTop = clamp(aRect.top, 46, maxTop);
      popEl.style.top = Math.round(targetTop) + 'px';
    };

    let activePopEl = null;
    let activePopAnchor = null;
    const togglePopover = (popEl, anchorEl) => {
      if (!popEl) return;
      const willOpen = !popEl.classList.contains('open');
      closeAllPopovers();
      if (willOpen) {
        popEl.classList.add('open');
        if (anchorEl) anchorEl.classList.add('open');
        activePopEl = popEl;
        activePopAnchor = anchorEl || null;
        positionPopover(popEl, anchorEl);
      }
    };
    window.addEventListener('resize', () => {
      if (activePopEl && activePopEl.classList.contains('open') && activePopAnchor) {
        positionPopover(activePopEl, activePopAnchor);
      }
    });

    // Rail & popovers
    el.toolBrush.onclick = () => {
      closeAllPopovers();
      setTool('brush');
    };
    el.toolEraser.onclick = () => {
      closeAllPopovers();
      setTool('eraser');
    };
    if (el.toolWaterBrush) {
      el.toolWaterBrush.onclick = () => {
        closeAllPopovers();
        setTool('waterBrush');
      };
    }
    const toolSealEl = el.toolSeal;
    const sealPopEl = el.sealPopover;
    if (toolSealEl && sealPopEl) {
      toolSealEl.onclick = (e) => {
        e.stopPropagation();
        if (state.tool === 'seal') {
          togglePopover(sealPopEl, toolSealEl);
        } else {
          setTool('seal');
          togglePopover(sealPopEl, toolSealEl);
        }
      };
      const sealTextEl = el.sealText;
      const sealShapeEl = el.sealShape;
      const sealStyleEl = el.sealStyle;
      const sealSizeEl = el.sealSize;
      const sealSizeValEl = el.sealSizeVal;
      if (sealTextEl) sealTextEl.oninput = (e) => { state.sealText = e.target.value; };
      if (sealShapeEl) sealShapeEl.onchange = (e) => { state.sealShape = e.target.value; };
      if (sealStyleEl) sealStyleEl.onchange = (e) => { state.sealStyle = e.target.value; };
      if (sealSizeEl) sealSizeEl.oninput = (e) => {
        state.sealSize = clamp(Number(e.target.value), 36, 240);
        if (sealSizeValEl) sealSizeValEl.textContent = state.sealSize + 'px';
      };
      const sealChipEl = el.sealChip;
      const sealChipValEl = el.sealChipVal;
      if (sealChipEl) sealChipEl.oninput = (e) => {
        const pct = clamp(Number(e.target.value), 0, 100);
        state.sealChip = pct / 100;
        if (sealChipValEl) sealChipValEl.textContent = pct + '%';
      };
      const btnLoadSealImgEl = el.btnLoadSealImg;
      const btnClearSealImgEl = el.btnClearSealImg;
      const sealImgInputEl = el.sealImgInput;
      const toggleSealTextRows = (hasImg) => {
        ['sealTextRow', 'sealShapeRow', 'sealStyleRow'].forEach(id => {
          const r = document.getElementById(id);
          if (r) r.style.display = hasImg ? 'none' : '';
        });
        if (btnClearSealImgEl) btnClearSealImgEl.style.display = hasImg ? '' : 'none';
      };
      if (btnLoadSealImgEl && sealImgInputEl) {
        btnLoadSealImgEl.onclick = () => sealImgInputEl.click();
        sealImgInputEl.onchange = (e) => {
          const file = e.target.files && e.target.files[0];
          if (!file) return;
          const reader = new FileReader();
          reader.onload = () => {
            const img = new Image();
            img.onload = () => {
              state.sealImg = img;
              toggleSealTextRows(true);
              showToast('印画像を読み込みました');
            };
            img.src = reader.result;
          };
          reader.readAsDataURL(file);
          e.target.value = '';
        };
      }
      if (btnClearSealImgEl) {
        btnClearSealImgEl.onclick = () => {
          state.sealImg = null;
          toggleSealTextRows(false);
          showToast('印画像を解除しました');
        };
      }
    }
    // JSON 環境プリセット 書き出し・読込（v2: 落款・印画像・背景画像・下敷き画像・マイ筆リスト対応）
    const CUSTOM_BRUSHES_KEY = 'bokuseki_custom_brushes_v2';
    const imgToDataUrl = (img) => {
      if (!img) return null;
      if (typeof img.src === 'string' && img.src.startsWith('data:')) return img.src;
      try {
        const w = img.naturalWidth || img.width;
        const h = img.naturalHeight || img.height;
        if (!w || !h) return null;
        const c = document.createElement('canvas');
        c.width = w;
        c.height = h;
        c.getContext('2d').drawImage(img, 0, 0);
        return c.toDataURL('image/png');
      } catch (_) {
        return null;
      }
    };
    const loadImgFromDataUrl = (src, cb) => {
      if (typeof src !== 'string' || !src.startsWith('data:image/')) return;
      const img = new Image();
      img.onload = () => cb(img);
      img.src = src;
    };
    const syncSealImgRows = (hasImg) => {
      ['sealTextRow', 'sealShapeRow', 'sealStyleRow'].forEach(id => {
        const r = document.getElementById(id);
        if (r) r.style.display = hasImg ? 'none' : '';
      });
      if (el.btnClearSealImg) el.btnClearSealImg.style.display = hasImg ? '' : 'none';
    };

    const btnExportPresetEl = el.btnExportPreset;
    const btnImportPresetEl = el.btnImportPreset;
    const presetFileInputEl = el.presetFileInput;
    if (btnExportPresetEl) {
      btnExportPresetEl.onclick = () => {
        let customBrushes = [];
        try {
          const parsed = JSON.parse(localStorage.getItem(CUSTOM_BRUSHES_KEY) || '[]');
          if (Array.isArray(parsed)) customBrushes = parsed;
        } catch (_) {}
        const preset = {
          app: 'bokuseki',
          version: 2,
          colors: COLORS.map(c => ({ name: c.name, hex: c.hex })),
          paper: {
            paperId: state.paperId,
            paperBleed: getPaperAbsorb(),
            customBg: state.customBg || null,
            customPaperImgData: imgToDataUrl(state.customPaperImg),
            paperSizePreset: state.paperSizePreset || 'default',
            sheetW: state.sheetW,
            sheetH: state.sheetH,
            orientation: state.orientation,
            guideMode: state.guideMode,
            guideCols: state.guideCols,
            guideRows: state.guideRows,
            guideMargin: state.guideMargin,
            guideOpacity: state.guideOpacity,
            guideColorMode: state.guideColorMode,
            guideImgData: imgToDataUrl(state.guideImg),
            guideImgOpacity: state.guideImgOpacity
          },
          brush: {
            brushSize: state.brushSize,
            inkDensity: state.inkDensity,
            waterAmount: state.waterAmount,
            hairSoftness: state.hairSoftness,
            tipLengthRatio: state.tipLengthRatio,
            splitStrength: state.splitStrength,
            sheenStrength: state.sheenStrength,
            metallic: !!state.metallic,
            inkCapacity: state.inkCapacity,
            dryStrength: state.dryStrength,
            splatterStrength: state.splatterStrength,
            smoothLevel: state.smoothLevel,
            tiltSens: state.tiltSens,
            twistSens: state.twistSens,
            entryStyle: state.entryStyle,
            infiniteInk: !!state.infiniteInk,
            curvePreset: state.curvePreset,
            pressureCurve: state.pressureCurve,
            pressureCal: state.pressureCal
          },
          seal: {
            sealText: state.sealText,
            sealShape: state.sealShape,
            sealStyle: state.sealStyle,
            sealSize: state.sealSize,
            sealChip: state.sealChip,
            sealImgData: imgToDataUrl(state.sealImg)
          },
          customBrushes
        };
        const blob = new Blob([JSON.stringify(preset, null, 2)], { type: 'application/json;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.download = 'bokuseki-preset.json';
        a.href = url;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        showToast('環境プリセット(JSON)を保存しました');
      };
    }
    const applyImportedPreset = (data, opts) => {
      const applied = [];
      if (opts.colors && Array.isArray(data.colors)) {
        data.colors.forEach((c, idx) => {
          if (idx < COLORS.length && c && typeof c.hex === 'string') {
            if (typeof c.name === 'string' && c.name.trim()) {
              COLORS[idx].name = c.name.trim().slice(0, 24);
            }
            applyPaletteSlotColor(idx, c.hex);
          }
        });
        applied.push('パレット');
      }
      if ((opts.brush || opts.penCal) && data.brush && typeof data.brush === 'object') {
        const b = data.brush;
        if (opts.brush) {
              if (Number.isFinite(b.brushSize)) {
                state.brushSize = clamp(b.brushSize, 1, 500);
                if (el.brushSize) el.brushSize.value = String(clamp(state.brushSize, 6, 160));
                updateBrushSizeDot();
              }
              if (Number.isFinite(b.inkDensity)) {
                state.inkDensity = clamp(b.inkDensity, 0.01, 1.0);
                if (el.inkDensity) el.inkDensity.value = String(clamp(Math.round(state.inkDensity * 100), 20, 100));
                if (el.inkDensityVal) el.inkDensityVal.textContent = Math.round(state.inkDensity * 100) + '%';
              }
              if (Number.isFinite(b.waterAmount)) {
                state.waterAmount = clamp(b.waterAmount, 0, 3.0);
                if (el.waterAmount) el.waterAmount.value = String(clamp(Math.round(state.waterAmount * 100), 0, 100));
                if (el.waterAmountVal) el.waterAmountVal.textContent = Math.round(state.waterAmount * 100) + '%';
              }
              if (Number.isFinite(b.hairSoftness)) {
                state.hairSoftness = clamp(b.hairSoftness, 0, 1);
                if (el.hairSlider) el.hairSlider.value = String(Math.round(state.hairSoftness * 100));
                if (el.hairSoftnessVal) el.hairSoftnessVal.textContent = Math.round(state.hairSoftness * 100) + '%';
              }
              if (Number.isFinite(b.tipLengthRatio)) {
                state.tipLengthRatio = clamp(b.tipLengthRatio, 0, 1);
                if (el.tipSlider) el.tipSlider.value = String(Math.round(state.tipLengthRatio * 100));
                if (el.tipLengthVal) el.tipLengthVal.textContent = Math.round(state.tipLengthRatio * 100) + '%';
              }
              if (Number.isFinite(b.splitStrength)) {
                state.splitStrength = clamp(b.splitStrength, 0, 1);
                const sEl = el.splitSlider;
                const svEl = el.splitStrengthVal;
                if (sEl) sEl.value = String(Math.round(state.splitStrength * 100));
                if (svEl) svEl.textContent = Math.round(state.splitStrength * 100) + '%';
              }
              if (Number.isFinite(b.sheenStrength)) {
                state.sheenStrength = clamp(b.sheenStrength, 0, 1);
                const gEl = el.sheenSlider;
                const gvEl = el.sheenStrengthVal;
                if (gEl) gEl.value = String(Math.round(state.sheenStrength * 100));
                if (gvEl) gvEl.textContent = Math.round(state.sheenStrength * 100) + '%';
              }
              if (typeof b.metallic === 'boolean') {
                state.metallic = b.metallic;
                if (el.metallicToggle) el.metallicToggle.checked = b.metallic;
                if (el.inkFoilBadge) el.inkFoilBadge.hidden = !b.metallic;
              }
              if (Number.isFinite(b.inkCapacity)) {
                state.inkCapacity = clamp(b.inkCapacity, 0.3, 2.5);
                if (el.inkCap) el.inkCap.value = String(Math.round(state.inkCapacity * 100));
                if (el.inkCapVal) el.inkCapVal.textContent = state.inkCapacity.toFixed(1) + 'x';
              }
              if (Number.isFinite(b.dryStrength)) {
                state.dryStrength = clamp(b.dryStrength, 0, 1);
                if (el.dryStrength) el.dryStrength.value = String(Math.round(state.dryStrength * 100));
                if (el.dryStrengthVal) el.dryStrengthVal.textContent = Math.round(state.dryStrength * 100) + '%';
              }
              if (Number.isFinite(b.splatterStrength)) {
                state.splatterStrength = clamp(b.splatterStrength, 0, 1);
                if (el.splatterStrength) el.splatterStrength.value = String(Math.round(state.splatterStrength * 100));
                if (el.splatterStrengthVal) el.splatterStrengthVal.textContent = Math.round(state.splatterStrength * 100) + '%';
              }
              if (Number.isFinite(b.smoothLevel)) {
                state.smoothLevel = clamp(b.smoothLevel, 0, 1);
                if (el.smoothLevel) el.smoothLevel.value = String(Math.round(state.smoothLevel * 100));
                if (el.smoothLevelVal) el.smoothLevelVal.textContent = Math.round(state.smoothLevel * 100) + '%';
              }
              if (Number.isFinite(b.tiltSens)) {
                state.tiltSens = clamp(b.tiltSens, 0, 1);
                if (el.tiltSens) el.tiltSens.value = String(Math.round(state.tiltSens * 100));
                if (el.tiltSensVal) el.tiltSensVal.textContent = Math.round(state.tiltSens * 100) + '%';
              }
              if (Number.isFinite(b.twistSens)) {
                state.twistSens = clamp(b.twistSens, 0, 1);
                if (el.twistSens) el.twistSens.value = String(Math.round(state.twistSens * 100));
                if (el.twistSensVal) el.twistSensVal.textContent = Math.round(state.twistSens * 100) + '%';
              }
              if (typeof b.entryStyle === 'string') state.entryStyle = b.entryStyle;
              if (typeof b.infiniteInk === 'boolean') state.infiniteInk = b.infiniteInk;
              document.querySelectorAll('.ink-shade-btn').forEach(btn => {
                btn.classList.toggle('active', Math.abs(parseFloat(btn.dataset.density) - state.inkDensity) < 0.005);
              });
              document.querySelectorAll('.water-btn').forEach(btn => {
                btn.classList.toggle('active', Math.abs(parseFloat(btn.dataset.water) - state.waterAmount) < 0.005);
              });
              document.querySelectorAll('[data-curve]').forEach(btn => {
                const target = btn.dataset.curve === 'langhao' ? 0 : btn.dataset.curve === 'jianhao' ? 0.5 : 1;
                btn.classList.toggle('active', state.curvePreset !== 'custom' && Math.abs(state.hairSoftness - target) <= 0.08);
              });
              applied.push('筆設定');
        }
        if (opts.penCal) {
              let didCal = false;
              if (typeof b.curvePreset === 'string') { state.curvePreset = b.curvePreset; didCal = true; }
              if (Array.isArray(b.pressureCurve) && b.pressureCurve.length >= 2 && b.pressureCurve.length <= 9) {
                state.pressureCurve = b.pressureCurve;
                drawPressureCurve();
                didCal = true;
              }
              if (b.pressureCal !== undefined) {
                state.pressureCal = sanitizePressureCal(b.pressureCal);
                savePressureCal();
                drawPressureCurve();
                updateHardwareAdaptiveUI();
                didCal = true;
              }
              if (didCal) applied.push('筆圧補正');
        }
              if (typeof updateDeskToolsUI === 'function') updateDeskToolsUI();
              if (typeof drawPressureCurve === 'function') drawPressureCurve();
              if (typeof renderBrush3D === 'function') renderBrush3D();
              bus.emit('brush:changed');
            }
            if (opts.paper && data.paper && typeof data.paper === 'object') {
              const p = data.paper;
              applied.push('用紙・補助線');
              if (p.paperId) state.paperId = p.paperId;
              if (Number.isFinite(p.paperBleed)) { state.paperBleed = clamp(p.paperBleed, 0, 3); syncPaperBleedUI(); }
              if (p.customBg !== undefined) state.customBg = p.customBg;
              if (el.paperGrid) {
                const chips = el.paperGrid.querySelectorAll('.paper-chip');
                PAPERS.forEach((paperDef, i) => {
                  if (chips[i]) chips[i].classList.toggle('active', paperDef.id === state.paperId);
                });
              }
              if (el.customPaperBg) {
                const activePaper = PAPERS.find(paperDef => paperDef.id === state.paperId);
                el.customPaperBg.value = state.customBg || (activePaper ? activePaper.bg : el.customPaperBg.value);
              }
              if (p.guideMode) {
                state.guideMode = p.guideMode;
                if (el.guideMode) el.guideMode.value = p.guideMode;
              }
              if (Number.isFinite(p.guideCols)) state.guideCols = clamp(Math.round(p.guideCols), 1, 24);
              if (Number.isFinite(p.guideRows)) state.guideRows = clamp(Math.round(p.guideRows), 1, 24);
              if (Number.isFinite(p.guideMargin)) state.guideMargin = clamp(p.guideMargin, 0, 0.22);
              if (Number.isFinite(p.guideOpacity)) state.guideOpacity = clamp(p.guideOpacity, 0.08, 1.0);
              if (p.guideColorMode) state.guideColorMode = p.guideColorMode;
              if (Number.isFinite(p.guideImgOpacity)) state.guideImgOpacity = clamp(p.guideImgOpacity, 0.05, 1.0);
              if (typeof syncGuideOptionsUI === 'function') syncGuideOptionsUI();
              if (p.customPaperImgData === null) {
                state.customPaperImg = null;
                if (el.btnClearPaperTex) el.btnClearPaperTex.style.display = 'none';
              } else if (typeof p.customPaperImgData === 'string') {
                loadImgFromDataUrl(p.customPaperImgData, (img) => {
                  state.customPaperImg = img;
                  if (el.btnClearPaperTex) el.btnClearPaperTex.style.display = '';
                  renderPaper();
                  compositeDisplay(false);
                });
              }
              if (p.guideImgData === null) {
                state.guideImg = null;
                if (el.btnClearGuideImg) el.btnClearGuideImg.style.display = 'none';
              } else if (typeof p.guideImgData === 'string') {
                loadImgFromDataUrl(p.guideImgData, (img) => {
                  state.guideImg = img;
                  if (el.btnClearGuideImg) el.btnClearGuideImg.style.display = '';
                  renderPaper();
                  compositeDisplay(false);
                });
              }
              if (Number.isFinite(p.sheetW) && Number.isFinite(p.sheetH)) {
                applySheetDimensions(p.sheetW, p.sheetH, p.paperSizePreset || 'custom');
              } else {
                renderPaper();
                compositeDisplay(false);
              }
            }
            if (opts.seal && data.seal && typeof data.seal === 'object') {
              const s = data.seal;
              applied.push('落款');
              if (typeof s.sealText === 'string') {
                state.sealText = s.sealText;
                if (el.sealText) el.sealText.value = s.sealText;
              }
              if (typeof s.sealShape === 'string') {
                state.sealShape = s.sealShape;
                if (el.sealShape) el.sealShape.value = s.sealShape;
              }
              if (typeof s.sealStyle === 'string') {
                state.sealStyle = s.sealStyle;
                if (el.sealStyle) el.sealStyle.value = s.sealStyle;
              }
              if (Number.isFinite(s.sealSize)) {
                state.sealSize = clamp(Math.round(s.sealSize), 36, 240);
                if (el.sealSize) el.sealSize.value = String(state.sealSize);
                if (el.sealSizeVal) el.sealSizeVal.textContent = state.sealSize + 'px';
              }
              if (Number.isFinite(s.sealChip)) {
                state.sealChip = clamp(s.sealChip, 0, 1);
                const pct = Math.round(state.sealChip * 100);
                if (el.sealChip) el.sealChip.value = String(pct);
                if (el.sealChipVal) el.sealChipVal.textContent = pct + '%';
              }
              if (s.sealImgData === null) {
                state.sealImg = null;
                syncSealImgRows(false);
              } else if (typeof s.sealImgData === 'string') {
                loadImgFromDataUrl(s.sealImgData, (img) => {
                  state.sealImg = img;
                  syncSealImgRows(true);
                });
              }
            }
            if (opts.customBrushes && Array.isArray(data.customBrushes)) {
              const valid = data.customBrushes.filter(it => it && it.id && it.name && it.data);
              let nextList = valid;
              if (opts.customBrushMode !== 'replace') {
                let existing = [];
                try {
                  const parsed = JSON.parse(localStorage.getItem(CUSTOM_BRUSHES_KEY) || '[]');
                  if (Array.isArray(parsed)) existing = parsed;
                } catch (_) {}
                const existingIds = new Set(existing.map(it => it.id));
                const existingSig = new Set(existing.map(it => `${it.name}|${JSON.stringify(it.data)}`));
                const added = [];
                valid.forEach((it, idx) => {
                  const sig = `${it.name}|${JSON.stringify(it.data)}`;
                  if (existingSig.has(sig)) return;
                  const id = existingIds.has(it.id) ? `${it.id}_imp_${Date.now()}_${idx}` : it.id;
                  existingIds.add(id);
                  existingSig.add(sig);
                  added.push({ ...it, id });
                });
                nextList = [...existing, ...added];
                applied.push(added.length > 0 ? `マイ筆(+${added.length})` : 'マイ筆(追加なし)');
              } else {
                applied.push(`マイ筆(置換${valid.length})`);
              }
              try {
                localStorage.setItem(CUSTOM_BRUSHES_KEY, JSON.stringify(nextList));
              } catch (_) {}
              bus.emit('customBrushes:changed');
            }
            if (!opts.silentToast) {
              showToast(applied.length > 0 ? `取り込み完了：${applied.join('・')}` : '適用する項目が選択されていません');
            }
    };

    // 設定スロット（初期は空・自由に追加／名前変更／削除）
    const ENV_SLOTS_KEY = 'bokuseki_env_slots_v1';
    const ENV_SLOTS_ACTIVE_KEY = 'bokuseki_env_slot_active_v1';
    const captureEnvSnapshot = () => ({
      app: 'bokuseki',
      version: 2,
      colors: COLORS.map(c => ({ name: c.name, hex: c.hex })),
      paper: {
        paperId: state.paperId,
        paperBleed: getPaperAbsorb(),
        customBg: state.customBg || null,
        paperSizePreset: state.paperSizePreset || 'default',
        sheetW: state.sheetW,
        sheetH: state.sheetH,
        orientation: state.orientation,
        guideMode: state.guideMode,
        guideCols: state.guideCols,
        guideRows: state.guideRows,
        guideMargin: state.guideMargin,
        guideOpacity: state.guideOpacity,
        guideColorMode: state.guideColorMode,
        guideImgOpacity: state.guideImgOpacity
      },
      brush: {
        brushSize: state.brushSize,
        inkDensity: state.inkDensity,
        waterAmount: state.waterAmount,
        hairSoftness: state.hairSoftness,
        tipLengthRatio: state.tipLengthRatio,
        splitStrength: state.splitStrength,
        sheenStrength: state.sheenStrength,
        metallic: !!state.metallic,
        inkCapacity: state.inkCapacity,
        dryStrength: state.dryStrength,
        splatterStrength: state.splatterStrength,
        smoothLevel: state.smoothLevel,
        tiltSens: state.tiltSens,
        twistSens: state.twistSens,
        entryStyle: state.entryStyle,
        infiniteInk: !!state.infiniteInk,
        curvePreset: state.curvePreset,
        pressureCurve: Array.isArray(state.pressureCurve)
          ? state.pressureCurve.map(pt => ({ x: Number(pt.x), y: Number(pt.y) }))
          : undefined
      },
      seal: {
        sealText: state.sealText,
        sealShape: state.sealShape,
        sealStyle: state.sealStyle,
        sealSize: state.sealSize,
        sealChip: state.sealChip
      }
    });
    const loadEnvSlots = () => {
      try {
        const raw = localStorage.getItem(ENV_SLOTS_KEY);
        if (raw) {
          const arr = JSON.parse(raw);
          if (Array.isArray(arr)) {
            return arr
              .filter(it => it && typeof it === 'object' && it.data && typeof it.data === 'object')
              .map((it, idx) => ({
                id: it.id ? String(it.id) : `slot_${Date.now()}_${idx}`,
                name: (typeof it.name === 'string' && it.name.trim()) ? it.name.trim().slice(0, 14) : `設定 ${idx + 1}`,
                data: it.data
              }));
          }
        }
      } catch (_) {}
      return [];
    };
    const saveEnvSlots = (slots) => {
      try { localStorage.setItem(ENV_SLOTS_KEY, JSON.stringify(slots)); } catch (_) {}
    };
    let activeEnvSlotId = (() => {
      try { return localStorage.getItem(ENV_SLOTS_ACTIVE_KEY) || ''; } catch (_) { return ''; }
    })();
    const setActiveEnvSlot = (id) => {
      activeEnvSlotId = id || '';
      try { localStorage.setItem(ENV_SLOTS_ACTIVE_KEY, activeEnvSlotId); } catch (_) {}
    };
    const envSlotsListEl = document.getElementById('envSlotsList');
    const btnAddEnvSlotEl = document.getElementById('btnAddEnvSlot');
    const renderEnvSlots = () => {
      if (!envSlotsListEl) return;
      const slots = loadEnvSlots();
      envSlotsListEl.innerHTML = '';
      slots.forEach((slot) => {
        const row = document.createElement('div');
        row.className = 'env-slot-row'
          + (slot.id === activeEnvSlotId && slot.data ? ' is-active' : '');

        const nameEl = document.createElement('span');
        nameEl.className = 'env-slot-name';
        nameEl.textContent = slot.name;
        nameEl.title = `${slot.name}（ダブルクリックで名前変更）`;
        nameEl.ondblclick = (ev) => {
          ev.preventDefault();
          ev.stopPropagation();
          const inp = document.createElement('input');
          inp.type = 'text';
          inp.className = 'env-slot-name-input';
          inp.maxLength = 14;
          inp.value = slot.name;
          row.replaceChild(inp, nameEl);
          let committed = false;
          const finish = (save) => {
            if (committed) return;
            committed = true;
            if (save) {
              const nextName = inp.value.trim().slice(0, 14) || slot.name;
              const cur = loadEnvSlots();
              const target = cur.find(s => s.id === slot.id);
              if (target) target.name = nextName;
              saveEnvSlots(cur);
            }
            renderEnvSlots();
          };
          inp.onblur = () => finish(true);
          inp.onkeydown = (ke) => {
            if (ke.key === 'Enter') finish(true);
            else if (ke.key === 'Escape') finish(false);
          };
          inp.focus();
          inp.select();
        };
        row.appendChild(nameEl);

        if (slot.data && slot.data.paper && Number.isFinite(slot.data.paper.sheetW) && Number.isFinite(slot.data.paper.sheetH)) {
          const meta = document.createElement('span');
          meta.className = 'env-slot-meta';
          meta.textContent = `${slot.data.paper.sheetW}×${slot.data.paper.sheetH}`;
          row.appendChild(meta);
        }

        const loadBtn = document.createElement('button');
        loadBtn.type = 'button';
        loadBtn.className = 'env-slot-btn';
        loadBtn.textContent = '呼出';
        loadBtn.title = `「${slot.name}」の設定を呼び出す`;
        loadBtn.onclick = () => {
          if (!slot.data) return;
          applyImportedPreset(slot.data, {
            brush: true, penCal: false, colors: true, paper: true, seal: true, customBrushes: false, silentToast: true
          });
          setActiveEnvSlot(slot.id);
          renderEnvSlots();
          showToast(`設定スロット「${slot.name}」を呼び出しました`);
        };
        row.appendChild(loadBtn);

        const saveBtn = document.createElement('button');
        saveBtn.type = 'button';
        saveBtn.className = 'env-slot-btn';
        saveBtn.textContent = '上書';
        saveBtn.title = `現在の設定で「${slot.name}」を上書き保存`;
        saveBtn.onclick = () => {
          const cur = loadEnvSlots();
          const target = cur.find(s => s.id === slot.id);
          if (!target) return;
          target.data = captureEnvSnapshot();
          saveEnvSlots(cur);
          setActiveEnvSlot(slot.id);
          renderEnvSlots();
          showToast(`「${slot.name}」を上書き保存しました`);
        };
        row.appendChild(saveBtn);

        const delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'env-slot-btn is-clear';
        delBtn.textContent = '×';
        delBtn.title = `「${slot.name}」を削除`;
        delBtn.setAttribute('aria-label', `${slot.name}を削除`);
        delBtn.onclick = (ev) => {
          ev.stopPropagation();
          const next = loadEnvSlots().filter(s => s.id !== slot.id);
          saveEnvSlots(next);
          if (activeEnvSlotId === slot.id) setActiveEnvSlot('');
          renderEnvSlots();
          showToast(`「${slot.name}」を削除しました`);
        };
        row.appendChild(delBtn);

        envSlotsListEl.appendChild(row);
      });
    };
    if (btnAddEnvSlotEl) {
      btnAddEnvSlotEl.onclick = () => {
        const cur = loadEnvSlots();
        const name = `設定 ${cur.length + 1}`;
        const id = `slot_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        cur.push({ id, name, data: captureEnvSnapshot() });
        saveEnvSlots(cur);
        setActiveEnvSlot(id);
        renderEnvSlots();
        showToast(`「${name}」を追加しました（ダブルクリックで名前変更）`);
      };
    }
    renderEnvSlots();

    const openPresetImportModal = (data) => {
      const modal = document.getElementById('presetImportModal');
      if (!modal) {
        applyImportedPreset(data, {
          brush: true, customBrushes: true, customBrushMode: 'append',
          colors: false, paper: false, seal: false, penCal: false
        });
        return;
      }
      const hasBrush = !!(data.brush && typeof data.brush === 'object');
      const hasPenCal = hasBrush && (
        typeof data.brush.curvePreset === 'string' ||
        Array.isArray(data.brush.pressureCurve) ||
        data.brush.pressureCal !== undefined
      );
      const validCustomBrushes = Array.isArray(data.customBrushes)
        ? data.customBrushes.filter(it => it && it.id && it.name && it.data)
        : [];
      const hasCustom = validCustomBrushes.length > 0;
      const hasColors = Array.isArray(data.colors) && data.colors.length > 0;
      const hasPaper = !!(data.paper && typeof data.paper === 'object');
      const hasSeal = !!(data.seal && typeof data.seal === 'object');

      const setRow = (rowId, chkId, show, defChecked) => {
        const row = document.getElementById(rowId);
        const chk = document.getElementById(chkId);
        if (row) row.hidden = !show;
        if (chk) { chk.checked = show && defChecked; chk.disabled = !show; }
      };
      setRow('piRowBrush', 'piChkBrush', hasBrush, true);
      setRow('piRowCustomBrushes', 'piChkCustomBrushes', hasCustom, true);
      setRow('piRowColors', 'piChkColors', hasColors, false);
      setRow('piRowPaper', 'piChkPaper', hasPaper, false);
      setRow('piRowSeal', 'piChkSeal', hasSeal, false);
      setRow('piRowPenCal', 'piChkPenCal', hasPenCal, false);

      const metaCustom = document.getElementById('piMetaCustomBrushes');
      if (metaCustom) metaCustom.textContent = hasCustom ? `（${validCustomBrushes.length}本）` : '';
      const metaColors = document.getElementById('piMetaColors');
      if (metaColors) metaColors.textContent = hasColors ? `（${data.colors.length}色）` : '';
      const subCustom = document.getElementById('piSubCustomBrushes');
      const chkCustom = document.getElementById('piChkCustomBrushes');
      const syncSubCustom = () => {
        if (subCustom) subCustom.hidden = !(hasCustom && chkCustom && chkCustom.checked);
      };
      syncSubCustom();
      if (chkCustom) chkCustom.onchange = syncSubCustom;

      const appendRadio = modal.querySelector('input[name="piCustomBrushMode"][value="append"]');
      if (appendRadio) appendRadio.checked = true;

      const closeModal = () => {
        modal.hidden = true;
        document.removeEventListener('keydown', onEsc);
      };
      const onEsc = (ev) => {
        if (ev.key === 'Escape') closeModal();
      };
      document.addEventListener('keydown', onEsc);
      modal.hidden = false;
      modal.onclick = (ev) => { if (ev.target === modal) closeModal(); };
      const btnClose = document.getElementById('btnPresetImportClose');
      const btnCancel = document.getElementById('btnPresetImportCancel');
      const btnApply = document.getElementById('btnPresetImportApply');
      const btnToggleAll = document.getElementById('btnPresetImportToggleAll');
      if (btnClose) btnClose.onclick = closeModal;
      if (btnCancel) btnCancel.onclick = closeModal;
      if (btnToggleAll) {
        const chks = () => Array.from(modal.querySelectorAll('.preset-import-row:not([hidden]) input[type="checkbox"]'));
        const syncLbl = () => {
          const allOn = chks().every(c => c.checked);
          btnToggleAll.textContent = allOn ? 'すべて解除' : 'すべて選択';
        };
        syncLbl();
        btnToggleAll.onclick = () => {
          const list = chks();
          const allOn = list.every(c => c.checked);
          list.forEach(c => { c.checked = !allOn; });
          syncSubCustom();
          syncLbl();
        };
      }
      if (btnApply) {
        btnApply.onclick = () => {
          const modeEl = modal.querySelector('input[name="piCustomBrushMode"]:checked');
          applyImportedPreset(data, {
            brush: !!(document.getElementById('piChkBrush')?.checked),
            customBrushes: !!(document.getElementById('piChkCustomBrushes')?.checked),
            customBrushMode: modeEl ? modeEl.value : 'append',
            colors: !!(document.getElementById('piChkColors')?.checked),
            paper: !!(document.getElementById('piChkPaper')?.checked),
            seal: !!(document.getElementById('piChkSeal')?.checked),
            penCal: !!(document.getElementById('piChkPenCal')?.checked)
          });
          closeModal();
        };
      }
    };

    if (btnImportPresetEl && presetFileInputEl) {
      btnImportPresetEl.onclick = () => presetFileInputEl.click();
      presetFileInputEl.onchange = (e) => {
        const file = e.target.files && e.target.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = () => {
          try {
            const data = JSON.parse(String(reader.result || '{}'));
            if (!data || data.app !== 'bokuseki' || data.version !== 2) {
              showToast('非対応のJSON形式です');
              return;
            }
            openPresetImportModal(data);
          } catch (err) {
            showToast('JSONの読み込みに失敗しました');
          }
        };
        reader.readAsText(file);
        e.target.value = '';
      };
    }
    const btnOpenHelpEl = document.getElementById('btnOpenHelp');
    const helpModalEl = document.getElementById('helpModal');
    if (btnOpenHelpEl && helpModalEl) {
      const btnHelpClose = document.getElementById('btnHelpClose');
      const tabGuide = document.getElementById('helpTabGuide');
      const tabVersion = document.getElementById('helpTabVersion');
      const paneGuide = document.getElementById('helpPaneGuide');
      const paneVersion = document.getElementById('helpPaneVersion');
      const setHelpTab = (which) => {
        const isGuide = which !== 'version';
        if (tabGuide) { tabGuide.classList.toggle('active', isGuide); tabGuide.setAttribute('aria-selected', String(isGuide)); }
        if (tabVersion) { tabVersion.classList.toggle('active', !isGuide); tabVersion.setAttribute('aria-selected', String(!isGuide)); }
        if (paneGuide) paneGuide.hidden = !isGuide;
        if (paneVersion) paneVersion.hidden = isGuide;
      };
      const onHelpEsc = (ev) => {
        if (ev.key === 'Escape') closeHelp();
      };
      const closeHelp = () => {
        helpModalEl.hidden = true;
        document.removeEventListener('keydown', onHelpEsc);
      };
      btnOpenHelpEl.onclick = () => {
        setHelpTab('guide');
        helpModalEl.hidden = false;
        document.addEventListener('keydown', onHelpEsc);
      };
      if (btnHelpClose) btnHelpClose.onclick = closeHelp;
      helpModalEl.onclick = (ev) => { if (ev.target === helpModalEl) closeHelp(); };
      if (tabGuide) tabGuide.onclick = () => setHelpTab('guide');
      if (tabVersion) tabVersion.onclick = () => setHelpTab('version');
    }

    el.toolPenOnly.onclick = () => {
      state.penOnly = !state.penOnly;
      el.toolPenOnly.classList.toggle('active', state.penOnly);
      showToast(state.penOnly ? 'ペン専用モード' : 'タッチ／マウス許可');
    };

    const applyInkDensity = (val) => {
      const num = Number(val);
      if (!Number.isFinite(num)) return;
      const d = clamp(num, 0.2, 1.0);
      state.inkDensity = d;
      const pct = Math.round(d * 100);
      if (el.inkDensity) el.inkDensity.value = String(pct);
      if (el.inkDensityVal) el.inkDensityVal.textContent = pct + '%';
      updateDeskToolsUI();
    };

    document.querySelectorAll('.ink-shade-btn[data-density]').forEach(btn => {
      btn.onclick = () => {
        applyInkDensity(btn.dataset.density);
      };
    });

    const closeAllPopovers = () => {
      [
        el.inkPopover,
        el.hairTipPopover, el.sizePopover, el.paperPopover, el.exportPopover, el.sealPopover, el.langPopover,
        el.toolBrush, el.toolEraser, el.btnInkShade,
        el.btnHairTip, el.btnBrushSize, el.toolPaper, el.btnExport, el.toolSeal, el.btnLang
      ].forEach(node => { if (node) node.classList.remove('open'); });
      activePopEl = null;
      activePopAnchor = null;
    };

    if (el.btnInkShade && el.inkPopover) {
      el.btnInkShade.onclick = (e) => { e.stopPropagation(); togglePopover(el.inkPopover, el.btnInkShade); };
      el.btnInkShade.addEventListener('wheel', (e) => {
        e.preventDefault();
        const step = e.deltaY < 0 ? 0.05 : -0.05;
        if (e.shiftKey) {
          state.waterAmount = clamp(Math.round((state.waterAmount + step) * 20) / 20, 0.0, 1.0);
          const wp = Math.round(state.waterAmount * 100);
          if (el.waterAmount) el.waterAmount.value = String(wp);
          if (el.waterAmountVal) el.waterAmountVal.textContent = wp + '%';
        } else {
          state.inkDensity = clamp(Math.round((state.inkDensity + step) * 20) / 20, 0.20, 1.0);
          const ip = Math.round(state.inkDensity * 100);
          if (el.inkDensity) el.inkDensity.value = String(ip);
          if (el.inkDensityVal) el.inkDensityVal.textContent = ip + '%';
        }
        updateInkUI();
      }, { passive: false });
    }
    if (el.btnHairTip && el.hairTipPopover) {
      el.btnHairTip.onclick = (e) => { e.stopPropagation(); togglePopover(el.hairTipPopover, el.btnHairTip); };
    }
    if (el.btnBrushSize && el.sizePopover) {
      el.btnBrushSize.onclick = (e) => { e.stopPropagation(); togglePopover(el.sizePopover, el.btnBrushSize); };
      el.btnBrushSize.onwheel = (e) => {
        e.preventDefault();
        const step = state.brushSize >= 80 ? 8 : 4;
        state.brushSize = clamp(state.brushSize + (e.deltaY < 0 ? step : -step), 6, 160);
        if (el.brushSize) el.brushSize.value = String(state.brushSize);
        updateBrushSizeDot();
        renderBrush3D();
      };
      el.sizePopover.querySelectorAll('.size-preset-btn[data-size]').forEach(btn => {
        btn.onclick = () => {
          state.brushSize = clamp(Number(btn.dataset.size), 6, 160);
          if (el.brushSize) el.brushSize.value = String(state.brushSize);
          updateBrushSizeDot();
          renderBrush3D();
        };
      });
    }
    if (el.toolPaper && el.paperPopover) {
      el.toolPaper.onclick = (e) => { e.stopPropagation(); togglePopover(el.paperPopover, el.toolPaper); };
      const pTabTex = document.getElementById('paperTabTex');
      const pTabPage = document.getElementById('paperTabPage');
      const pPaneTex = document.getElementById('paperPaneTex');
      const pPanePage = document.getElementById('paperPanePage');
      const setPaperTab = (which) => {
        const isTex = which === 'tex';
        if (pTabTex) {
          pTabTex.classList.toggle('active', isTex);
          pTabTex.setAttribute('aria-selected', String(isTex));
        }
        if (pTabPage) {
          pTabPage.classList.toggle('active', !isTex);
          pTabPage.setAttribute('aria-selected', String(!isTex));
        }
        if (pPaneTex) pPaneTex.style.display = isTex ? 'flex' : 'none';
        if (pPanePage) pPanePage.style.display = isTex ? 'none' : 'flex';
      };
      if (pTabTex) pTabTex.onclick = () => setPaperTab('tex');
      if (pTabPage) pTabPage.onclick = () => setPaperTab('page');
    }

    updateHairTipRailUI();

    const RACK_STORAGE_KEY = 'bokuseki_brush_rack_v1';
    const MAX_RACK_SLOTS = 8;
    const DEFAULT_RACK_SLOTS = [
      { id: 'chufude', label: '条幅', isDefault: true, size: 200, density: 1.00, water: 0.45, hair: 0.50, tip: 0.50, split: 0.45, sheen: 0.50, inkCap: 1.0,  dry: 0.65, splatter: 0.55, dunbi: 0.50 },
      { id: 'kofude',  label: '小楷', isDefault: true, size: 10, density: 1.00, water: 0.28, hair: 0.00, tip: 0.00, split: 0.15, sheen: 0.40, inkCap: 1.15, dry: 0.35, splatter: 0.25, dunbi: 0.42 },
      { id: 'kana',    label: '仮名', isDefault: true, size: 22, density: 1.00, water: 0.45, hair: 0.00, tip: 1.00, split: 0.22, sheen: 0.48, inkCap: 1.35, dry: 0.30, splatter: 0.18, dunbi: 0.28 },
      { id: 'tenrei',  label: '篆隷', isDefault: true, size: 84, density: 1.00, water: 0.45, hair: 1.00, tip: 0.00, split: 0.18, sheen: 0.55, inkCap: 0.90, dry: 0.58, splatter: 0.35, dunbi: 0.68 }
    ];
    const LEGACY_RACK_DEFAULTS = {
      chufude: { size: 38, hair: 0.46, tip: 0.50 },
      kofude:  { size: 14, hair: 0.08, tip: 0.12 },
      kana:    { size: 18, hair: 0.10, tip: 0.92 },
      tenrei:  { size: 44, hair: 0.90, tip: 0.10 }
    };
    const cloneDefaultRack = () => DEFAULT_RACK_SLOTS.map(s => ({ ...s }));
    const loadRackSlots = () => {
      try {
        const raw = localStorage.getItem(RACK_STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed && Array.isArray(parsed.slots) && parsed.slots.length > 0) {
            return {
              slots: parsed.slots.slice(0, MAX_RACK_SLOTS).map((s, i) => {
                const base = cloneDefaultRack()[Math.min(i, 3)];
                const merged = {
                  ...base,
                  ...s,
                  id: s.id || `slot_${Date.now()}_${i}`,
                  label: String(s.label || `筆 ${i + 1}`).slice(0, 12)
                };
                const legacy = LEGACY_RACK_DEFAULTS[merged.id];
                const def = DEFAULT_RACK_SLOTS.find(d => d.id === merged.id);
                if (legacy && def) {
                  if (merged.size === legacy.size) merged.size = def.size;
                  if (Math.abs((merged.hair ?? -1) - legacy.hair) < 0.001) merged.hair = def.hair;
                  if (Math.abs((merged.tip ?? -1) - legacy.tip) < 0.001) merged.tip = def.tip;
                }
                return merged;
              }),
              activeId: parsed.activeId || parsed.slots[0].id
            };
          }
        }
      } catch (_) {}
      return { slots: cloneDefaultRack(), activeId: 'chufude' };
    };
    let rackData = loadRackSlots();
    let rackSlots = rackData.slots;
    let activeRackId = rackSlots.some(s => s.id === rackData.activeId) ? rackData.activeId : rackSlots[0].id;
    let isApplyingRack = false;
    let rackSaveTimer = null;

    const saveRackSlots = () => {
      try {
        localStorage.setItem(RACK_STORAGE_KEY, JSON.stringify({ slots: rackSlots, activeId: activeRackId }));
      } catch (_) {}
    };
    const captureIntoActiveRack = () => {
      if (isApplyingRack) return;
      const cur = rackSlots.find(s => s.id === activeRackId);
      if (!cur) return;
      cur.size = state.brushSize;
      cur.hair = state.hairSoftness;
      cur.tip = state.tipLengthRatio;
      cur.split = state.splitStrength;
      cur.sheen = state.sheenStrength;
      cur.inkCap = state.inkCapacity;
      cur.dry = state.dryStrength;
      cur.splatter = state.splatterStrength;
      cur.dunbi = state.dunbiStrength;
      clearTimeout(rackSaveTimer);
      rackSaveTimer = setTimeout(saveRackSlots, 180);
    };
    bus.on('brush:changed', captureIntoActiveRack);

    const applyBrushRackPreset = (rackId, notify = false) => {
      const p = rackSlots.find(s => s.id === rackId);
      if (!p) return;
      isApplyingRack = true;
      activeRackId = p.id;
      state.brushSize = p.size;
      state.hairSoftness = p.hair;
      state.tipLengthRatio = p.tip;
      state.splitStrength = p.split;
      state.sheenStrength = p.sheen;
      if (Number.isFinite(p.inkCap)) state.inkCapacity = p.inkCap;
      if (Number.isFinite(p.dry)) state.dryStrength = p.dry;
      if (Number.isFinite(p.splatter)) state.splatterStrength = p.splatter;
      if (Number.isFinite(p.dunbi)) state.dunbiStrength = p.dunbi;
      // 毛質に連動して表現カーブを更新（入力段の state.pressureCal と墨濃さ・水量は保持）
      const hs = clamp(p.hair, 0, 1);
      const tl = clamp(p.tip, 0, 1);
      const a = hs <= 0.5 ? CURVE_PRESETS.langhao : CURVE_PRESETS.jianhao;
      const b = hs <= 0.5 ? CURVE_PRESETS.jianhao : CURVE_PRESETS.yanghao;
      const k = hs <= 0.5 ? hs * 2 : (hs - 0.5) * 2;
      state.pressureCurve = [
        { x: lerp(a[0].x, b[0].x, k), y: lerp(a[0].y, b[0].y, k) },
        { x: lerp(a[1].x, b[1].x, k), y: lerp(a[1].y, b[1].y, k) }
      ];
      state.curvePreset = hs < 0.34 ? 'langhao' : hs < 0.67 ? 'jianhao' : 'yanghao';
      state.tipLength = tl < 0.34 ? 'short' : tl < 0.67 ? 'medium' : 'long';
      document.querySelectorAll('[data-curve]').forEach(btn => {
        const target = btn.dataset.curve === 'langhao' ? 0 : btn.dataset.curve === 'jianhao' ? 0.5 : 1;
        btn.classList.toggle('active', Math.abs(hs - target) <= 0.08);
      });
      document.querySelectorAll('.tip-len-btn').forEach(btn => {
        const target = btn.dataset.tiplen === 'short' ? 0 : btn.dataset.tiplen === 'medium' ? 0.5 : 1;
        btn.classList.toggle('active', Math.abs(tl - target) <= 0.08);
      });
      if (el.brushSize) el.brushSize.value = String(p.size);
      updateBrushSizeDot();
      if (el.inkCap) el.inkCap.value = String(Math.round(state.inkCapacity * 100));
      if (el.inkCapVal) el.inkCapVal.textContent = state.inkCapacity.toFixed(1) + 'x';
      if (el.dryStrength) el.dryStrength.value = String(Math.round(state.dryStrength * 100));
      if (el.dryStrengthVal) el.dryStrengthVal.textContent = Math.round(state.dryStrength * 100) + '%';
      if (el.splatterStrength) el.splatterStrength.value = String(Math.round(state.splatterStrength * 100));
      if (el.splatterStrengthVal) el.splatterStrengthVal.textContent = Math.round(state.splatterStrength * 100) + '%';
      if (el.splitSlider) el.splitSlider.value = String(Math.round(p.split * 100));
      if (el.splitStrengthVal) el.splitStrengthVal.textContent = Math.round(p.split * 100) + '%';
      if (el.sheenSlider) el.sheenSlider.value = String(Math.round(p.sheen * 100));
      if (el.sheenStrengthVal) el.sheenStrengthVal.textContent = Math.round(p.sheen * 100) + '%';
      updateHairTipRailUI();
      drawPressureCurve();
      renderBrushRack();
      saveRackSlots();
      isApplyingRack = false;
      bus.emit('brush:changed');
      if (notify) {
        showToast(t('toastSwitchedBrush', { label: p.label }));
      }
    };

    const startRenameRackSlot = (slot, wrap) => {
      const inp = document.createElement('input');
      inp.type = 'text';
      inp.className = 'brush-rack-rename-input';
      inp.maxLength = 12;
      inp.value = slot.label;
      let done = false;
      const finish = (commit) => {
        if (done) return;
        done = true;
        if (commit) {
          const next = inp.value.trim().slice(0, 12);
          if (next) {
            slot.label = next;
            saveRackSlots();
          }
        }
        renderBrushRack();
      };
      inp.onkeydown = (e) => {
        e.stopPropagation();
        if (e.key === 'Enter') finish(true);
        else if (e.key === 'Escape') finish(false);
      };
      inp.onblur = () => finish(true);
      wrap.innerHTML = '';
      wrap.appendChild(inp);
      inp.focus();
      inp.select();
    };

    const renderBrushRack = () => {
      const grid = el.brushRackGrid;
      if (!grid) return;
      grid.innerHTML = '';
      rackSlots.forEach((slot, idx) => {
        const wrap = document.createElement('div');
        wrap.className = 'brush-rack-slot';
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'brush-rack-btn' + (slot.id === activeRackId ? ' active' : '');
        btn.dataset.rack = slot.id;
        btn.textContent = slot.label;
        const keyHint = idx < 4 ? `（${idx + 1}）` : '';
        btn.title = `${slot.label}${keyHint} — ${Math.round(slot.size)}px（ダブルクリックで名前変更）`;
        btn.onclick = () => {
          if (slot.id === activeRackId) return;
          applyBrushRackPreset(slot.id, true);
        };
        btn.ondblclick = (e) => {
          e.preventDefault();
          e.stopPropagation();
          startRenameRackSlot(slot, wrap);
        };
        wrap.appendChild(btn);
        if (!slot.isDefault && rackSlots.length > 1) {
          const del = document.createElement('button');
          del.type = 'button';
          del.className = 'brush-rack-del';
          del.textContent = '×';
          del.title = 'この枠を削除';
          del.onclick = (e) => {
            e.stopPropagation();
            const wasActive = slot.id === activeRackId;
            rackSlots = rackSlots.filter(s => s.id !== slot.id);
            if (wasActive) {
              applyBrushRackPreset(rackSlots[0].id, false);
            } else {
              saveRackSlots();
              renderBrushRack();
            }
          };
          wrap.appendChild(del);
        }
        grid.appendChild(wrap);
      });
      // 左レールの筆ボタン下部にも現在の枠位置をミニマルに表示（文字なし・アイコン迷子なし）
      const pipsEl = document.getElementById('brushSlotPips');
      if (pipsEl) {
        pipsEl.innerHTML = '';
        pipsEl.classList.toggle('is-dense', rackSlots.length > 5);
        rackSlots.forEach((slot) => {
          const pip = document.createElement('span');
          pip.className = 'brush-slot-pip' + (slot.id === activeRackId ? ' active' : '');
          pipsEl.appendChild(pip);
        });
      }
      const activeIdx = rackSlots.findIndex(s => s.id === activeRackId);
      if (el.btnHairTip && activeIdx >= 0) {
        const s = rackSlots[activeIdx];
        const keyHint = activeIdx < 4 ? ` (${activeIdx + 1})` : '';
        el.btnHairTip.title = `${s.label}${keyHint} — 筆プリセット・毛質・穂長`;
      }
    };

    if (el.btnBrushRackAdd) {
      el.btnBrushRackAdd.onclick = () => {
        if (rackSlots.length >= MAX_RACK_SLOTS) {
          showToast(`筆枠は最大${MAX_RACK_SLOTS}枠までです`);
          return;
        }
        const nextNum = rackSlots.length + 1;
        const newSlot = {
          id: `custom_${Date.now()}`,
          label: `筆 ${nextNum}`,
          isDefault: false,
          size: state.brushSize,
          density: state.inkDensity,
          water: state.waterAmount,
          hair: state.hairSoftness,
          tip: state.tipLengthRatio,
          split: state.splitStrength,
          sheen: state.sheenStrength,
          inkCap: state.inkCapacity,
          dry: state.dryStrength,
          splatter: state.splatterStrength,
          dunbi: state.dunbiStrength
        };
        rackSlots.push(newSlot);
        activeRackId = newSlot.id;
        saveRackSlots();
        renderBrushRack();
        showToast(`「${newSlot.label}」を追加しました`);
      };
    }
    if (el.btnBrushRackReset) {
      el.btnBrushRackReset.onclick = () => {
        rackSlots = cloneDefaultRack();
        applyBrushRackPreset('chufude', false);
        showToast('筆枠を既定の4枠に戻しました');
      };
    }
    if (!location.hash || !location.hash.startsWith('#brush=')) {
      applyBrushRackPreset(activeRackId, false);
    } else {
      renderBrushRack();
    }

    // Close popovers on outside click
    document.addEventListener('pointerdown', (e) => {
      if (el.inkPopover && !el.inkPopover.contains(e.target) && !el.btnInkShade.contains(e.target)) {
        el.inkPopover.classList.remove('open');
        el.btnInkShade.classList.remove('open');
      }
      if (el.hairTipPopover && el.btnHairTip && !el.hairTipPopover.contains(e.target) && !el.btnHairTip.contains(e.target)) {
        el.hairTipPopover.classList.remove('open');
        el.btnHairTip.classList.remove('open');
      }
      if (el.exportPopover && el.btnExport && !el.exportPopover.contains(e.target) && !el.btnExport.contains(e.target)) {
        el.exportPopover.classList.remove('open');
        el.btnExport.classList.remove('open');
      }
      const sealPopChk = el.sealPopover;
      const toolSealChk = el.toolSeal;
      if (sealPopChk && toolSealChk && !sealPopChk.contains(e.target) && !toolSealChk.contains(e.target)) {
        sealPopChk.classList.remove('open');
        toolSealChk.classList.remove('open');
      }
      if (el.sizePopover && !el.sizePopover.contains(e.target) && !el.btnBrushSize.contains(e.target)) {
        el.sizePopover.classList.remove('open');
        el.btnBrushSize.classList.remove('open');
      }
      if (el.paperPopover && !el.paperPopover.contains(e.target) && !el.toolPaper.contains(e.target)) {
        el.paperPopover.classList.remove('open');
        el.toolPaper.classList.remove('open');
      }
    });

    // Escape key closes open popovers or drawer cleanly
    const platePopoverEl = el.platePopover;
    const railLayersBtnEl = el.railLayersBtn;
    const pinPlateBtnEl = el.btnPinPlatePop;
    const togglePlatePopover = (force) => {
      if (!platePopoverEl) return;
      const next = (typeof force === 'boolean') ? force : !platePopoverEl.classList.contains('open');
      platePopoverEl.classList.toggle('open', next);
      if (railLayersBtnEl) railLayersBtnEl.classList.toggle('active', next);
    };
    const railAddColorBtnEl = el.railAddColorBtn;
    if (railLayersBtnEl) {
      railLayersBtnEl.onclick = (e) => {
        e.stopPropagation();
        togglePlatePopover();
      };
    }
    if (railAddColorBtnEl) {
      railAddColorBtnEl.onclick = (e) => {
        e.stopPropagation();
        state.newLayerArmed = true;
        selectPaletteSlot(state.activePaletteIdx != null ? state.activePaletteIdx : 0, false);
        renderLayerList();
        togglePlatePopover(true);
      };
    }
    if (pinPlateBtnEl) {
      pinPlateBtnEl.onclick = (e) => {
        e.stopPropagation();
        window._platePopPinned = !window._platePopPinned;
        pinPlateBtnEl.classList.toggle('active', !!window._platePopPinned);
      };
    }
    document.addEventListener('pointerdown', (e) => {
      if (!platePopoverEl || !platePopoverEl.classList.contains('open')) return;
      if (window._platePopPinned) return;
      const stackEl = el.railPlateStack;
      if (
        platePopoverEl.contains(e.target) ||
        (railLayersBtnEl && railLayersBtnEl.contains(e.target)) ||
        (railAddColorBtnEl && railAddColorBtnEl.contains(e.target)) ||
        (stackEl && stackEl.contains(e.target))
      ) {
        return;
      }
      togglePlatePopover(false);
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (typeof disarmNewDoc === 'function') disarmNewDoc();
        closeAllPopovers();
        togglePlatePopover(false);
        if (el.drawer.classList.contains('open')) {
          el.drawer.classList.remove('open');
          el.btnSettings.classList.remove('active');
          fitCanvas();
        }
      }
    });

    // Right drawer is now Settings-only; Layers live in bottom-left #platePopover
    const syncDrawerTopBtns = () => {
      const isOpen = el.drawer.classList.contains('open');
      if (el.btnSettings) el.btnSettings.classList.toggle('active', isOpen);
    };
    const openDrawer = (tab) => {
      if (tab === 'layers') {
        togglePlatePopover(true);
        return;
      }
      el.drawer.classList.add('open');
      el.drawerSettings.style.display = 'flex';
      syncDrawerTopBtns();
      fitCanvas();
    };
    el.btnSettings.onclick = () => {
      if (el.drawer.classList.contains('open')) {
        el.drawer.classList.remove('open');
        syncDrawerTopBtns();
        fitCanvas();
      } else {
        openDrawer('settings');
      }
    };

    // Layers
    ctrl.togglePopover = togglePopover;
    ctrl.closeAllPopovers = closeAllPopovers;
    ctrl.applyBrushRackPreset = applyBrushRackPreset;
  }

  function bindLayerAndTopActions(ctrl) {
    const { syncSheetSizeInputs, syncGuideOptionsUI, togglePopover, closeAllPopovers } = ctrl;
    const addNewLayer = () => {
      pushHistory(true);
      const curIdx = state.activePaletteIdx != null ? state.activePaletteIdx : 0;
      const slotDef = COLORS[curIdx] || COLORS[0];
      const baseName = (slotDef && slotDef.name) ? slotDef.name : `色 ${curIdx + 1}`;
      const sameCount = state.layers.filter(l => (l.paletteIdx != null ? l.paletteIdx : 0) === curIdx).length;
      const l = createLayer(sameCount > 0 ? `${baseName} ${sameCount + 1}` : baseName);
      l.paletteIdx = curIdx;
      l.paletteColor = (slotDef && slotDef.hex) || state.color;
      l.hasInk = false;
      const activeIdx = state.layers.findIndex(x => x.id === state.activeLayerId);
      const insertAt = activeIdx >= 0 ? activeIdx + 1 : state.layers.length;
      state.layers.splice(insertAt, 0, l);
      state.activeLayerId = l.id;
      state.newLayerArmed = false;
      renderLayerList();
      if (el.layerList) el.layerList.scrollTop = 0;
      compositeDisplay(false);
      if (typeof scheduleAutosave === 'function') scheduleAutosave();
      showToast('レイヤーを追加しました');
      return true;
    };
    ctrl.addNewLayer = addNewLayer;
    el.btnAddLayer.onclick = addNewLayer;
    if (el.btnDupLayer) {
      el.btnDupLayer.onclick = () => {
        const idx = state.layers.findIndex(l => l.id === state.activeLayerId);
        if (idx < 0) return;
        pushHistory(true);
        const src = state.layers[idx];
        const copy = createLayer(src.name + ' コピー');
        copy.opacity = src.opacity;
        copy.blend = src.blend;
        copy.visible = src.visible;
        copy.paletteIdx = src.paletteIdx;
        copy.paletteColor = src.paletteColor;
        copy.ctx.drawImage(src.canvas, 0, 0);
        state.layers.splice(idx + 1, 0, copy);
        state.activeLayerId = copy.id;
        renderLayerList();
        compositeDisplay(false);
        if (typeof scheduleAutosave === 'function') scheduleAutosave();
      };
    }
    el.btnMergeLayer.onclick = () => {
      const idx = state.layers.findIndex(l => l.id === state.activeLayerId);
      if (idx <= 0) return;
      pushHistory(true);
      const upper = state.layers[idx];
      const lower = state.layers[idx - 1];
      const upperHex = (COLORS[upper.paletteIdx != null ? upper.paletteIdx : 0]?.hex) || upper.paletteColor || state.color;
      mergeLayersPigment(lower.ctx, upper.canvas, upper.opacity, {
        blend: upper.blend || 'multiply',
        isOpaque: isOpaqueLightColor(upperHex, getCurrentPaper().dark),
      });
      state.layers.splice(idx, 1);
      state.activeLayerId = lower.id;
      renderLayerList();
      compositeDisplay(false);
    };
    const deleteLayerById = (targetId) => {
      if (state.layers.length <= 1) {
        showToast('最後のレイヤーは削除できません');
        return false;
      }
      let idx = state.layers.findIndex(l => l.id === targetId);
      if (idx === -1) idx = state.layers.findIndex(l => l.id === state.activeLayerId);
      if (idx === -1) idx = state.layers.length - 1;
      pushHistory(true);
      state.layers.splice(idx, 1);
      const nextLayer = state.layers[Math.max(0, idx - 1)];
      state.activeLayerId = nextLayer.id;
      selectPaletteSlot(nextLayer.paletteIdx != null ? nextLayer.paletteIdx : 0, false);
      renderLayerList();
      compositeDisplay(false);
      if (typeof scheduleAutosave === 'function') scheduleAutosave();
      showToast('レイヤーを削除しました');
      return true;
    };
    ctrl.deleteLayerById = deleteLayerById;
    el.btnDelLayer.onclick = () => deleteLayerById(state.activeLayerId);
    let opacityRaf = 0;
    el.layerOpacity.oninput = (e) => {
      const l = getActiveLayer();
      if (!l) return;
      l.opacity = Number(e.target.value) / 100;
      el.layerOpacityVal.textContent = e.target.value + '%';
      if (opacityRaf) return;
      opacityRaf = requestAnimationFrame(() => {
        opacityRaf = 0;
        compositeDisplay(false);
      });
    };
    el.layerBlend.onchange = (e) => {
      const l = getActiveLayer();
      if (!l) return;
      l.blend = e.target.value;
      compositeDisplay(false);
    };

    // Top actions: preserve aspect ratio by centering instead of stretching
    el.btnOrient.onclick = () => {
      pushHistory(true);
      const prevW = state.sheetW;
      const prevH = state.sheetH;
      state.orientation = state.orientation === 'landscape' ? 'portrait' : 'landscape';
      state.sheetW = prevH;
      state.sheetH = prevW;
      // 紙の向きに合わせて補助線の行列（および縦横罫）を反転連動
      const tmpCols = state.guideCols;
      state.guideCols = state.guideRows;
      state.guideRows = tmpCols;
      if (state.guideMode === 'keishi-v') state.guideMode = 'keishi-h';
      else if (state.guideMode === 'keishi-h') state.guideMode = 'keishi-v';
      if (el.guideMode) el.guideMode.value = state.guideMode;
      if (typeof syncGuideOptionsUI === 'function') syncGuideOptionsUI();
      if (typeof syncSheetSizeInputs === 'function') syncSheetSizeInputs();
      updateOrientIcon();
      const oldLayers = state.layers;
      renderPaper();
      state.layers = oldLayers.map(l => {
        const c = document.createElement('canvas');
        c.width = state.sheetW;
        c.height = state.sheetH;
        const ctx = c.getContext('2d');
        const ox = Math.round((state.sheetW - prevW) / 2);
        const oy = Math.round((state.sheetH - prevH) / 2);
        ctx.drawImage(l.canvas, ox, oy);
        return { ...l, canvas: c, ctx };
      });
      fitCanvas();
      renderLayerList();
    };

    el.btnUndo.onclick = undo;
    el.btnRedo.onclick = redo;
    let clearArmTimer = null;
    el.btnClear.onclick = () => {
      const l = getActiveLayer();
      if (!l) return;
      if (!el.btnClear.classList.contains('armed')) {
        el.btnClear.classList.add('armed');
        showToast('もう一度押すと現在レイヤーを消去します', 2600);
        if (clearArmTimer) clearTimeout(clearArmTimer);
        clearArmTimer = setTimeout(() => {
          el.btnClear.classList.remove('armed');
          clearArmTimer = null;
        }, 2800);
        return;
      }
      if (clearArmTimer) { clearTimeout(clearArmTimer); clearArmTimer = null; }
      el.btnClear.classList.remove('armed');
      pushHistory(false);
      l.ctx.clearRect(0, 0, state.sheetW, state.sheetH);
      l.vectorStrokes = [];
      l.hasInk = false;
      renderLayerList();
      compositeDisplay(false);
      if (typeof scheduleAutosave === 'function') scheduleAutosave();
      showToast('現在のレイヤーを消去しました');
    };
    const exportPNG = () => {
      const out = document.createElement('canvas');
      out.width = state.sheetW;
      out.height = state.sheetH;
      const octx = out.getContext('2d');
      compositeSheetPigment(octx, paperCanvas, state.layers, {
        isDarkPaper: getCurrentPaper().dark,
        resolveLayerHex: (l) => (COLORS[l.paletteIdx != null ? l.paletteIdx : 0]?.hex) || l.paletteColor || state.color,
      });
      const a = document.createElement('a');
      a.download = 'bokuseki.png';
      a.href = out.toDataURL('image/png');
      a.click();
      showToast('PNGを保存しました');
    };

    const buildStrokeRibbonPath = (rawPts) => {
      if (!rawPts || !rawPts.length) return '';
      // 1) 重複・極近接点を間引いて法線の暴れを防ぐ
      const pts = [];
      for (let i = 0; i < rawPts.length; i++) {
        const p = rawPts[i];
        if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
        if (!pts.length) {
          pts.push({ x: p.x, y: p.y, w: Math.max(0.8, Number(p.w) || 2) });
        } else {
          const prev = pts[pts.length - 1];
          if (Math.hypot(p.x - prev.x, p.y - prev.y) >= 0.8 || i === rawPts.length - 1) {
            pts.push({ x: p.x, y: p.y, w: Math.max(0.8, Number(p.w) || 2) });
          }
        }
      }
      if (!pts.length) return '';
      if (pts.length === 1) {
        const p = pts[0];
        const r = Math.max(0.6, p.w * 0.5);
        return `M ${(p.x - r).toFixed(2)} ${p.y.toFixed(2)} A ${r.toFixed(2)} ${r.toFixed(2)} 0 1 0 ${(p.x + r).toFixed(2)} ${p.y.toFixed(2)} A ${r.toFixed(2)} ${r.toFixed(2)} 0 1 0 ${(p.x - r).toFixed(2)} ${p.y.toFixed(2)} Z`;
      }

      // 2) 太さ（筆圧）の2パス平滑化（起筆・収筆の端点は保持）
      let widths = pts.map((p) => p.w);
      if (pts.length >= 3) {
        for (let pass = 0; pass < 2; pass++) {
          const nextW = widths.slice();
          for (let i = 1; i < pts.length - 1; i++) {
            nextW[i] = widths[i - 1] * 0.22 + widths[i] * 0.56 + widths[i + 1] * 0.22;
          }
          widths = nextW;
        }
      }

      // 3) 単位ベクトル平均による滑らかな接線・法線算出（転折で潰れにくい）
      const tangents = [];
      const left = [];
      const right = [];
      let lastNx = 0, lastNy = -1;
      let lastTx = 1, lastTy = 0;
      for (let i = 0; i < pts.length; i++) {
        let tx = 0, ty = 0;
        if (i > 0) {
          const dx0 = pts[i].x - pts[i - 1].x;
          const dy0 = pts[i].y - pts[i - 1].y;
          const l0 = Math.hypot(dx0, dy0);
          if (l0 > 0.001) { tx += dx0 / l0; ty += dy0 / l0; }
        }
        if (i < pts.length - 1) {
          const dx1 = pts[i + 1].x - pts[i].x;
          const dy1 = pts[i + 1].y - pts[i].y;
          const l1 = Math.hypot(dx1, dy1);
          if (l1 > 0.001) { tx += dx1 / l1; ty += dy1 / l1; }
        }
        const tLen = Math.hypot(tx, ty);
        let nx = lastNx, ny = lastNy;
        if (tLen > 0.001) {
          tx /= tLen;
          ty /= tLen;
          lastTx = tx;
          lastTy = ty;
          nx = -ty;
          ny = tx;
          lastNx = nx;
          lastNy = ny;
        } else {
          tx = lastTx;
          ty = lastTy;
        }
        tangents.push({ x: tx, y: ty });
        const r = Math.max(0.4, widths[i] * 0.5);
        left.push({ x: pts[i].x + nx * r, y: pts[i].y + ny * r });
        right.push({ x: pts[i].x - nx * r, y: pts[i].y - ny * r });
      }

      const fmt = (p) => `${p.x.toFixed(2)} ${p.y.toFixed(2)}`;
      const appendCubicChain = (arr) => {
        let seg = '';
        const n = arr.length;
        for (let i = 0; i < n - 1; i++) {
          const p0 = arr[Math.max(0, i - 1)];
          const p1 = arr[i];
          const p2 = arr[i + 1];
          const p3 = arr[Math.min(n - 1, i + 2)];
          const c1 = { x: p1.x + (p2.x - p0.x) / 6, y: p1.y + (p2.y - p0.y) / 6 };
          const c2 = { x: p2.x - (p3.x - p1.x) / 6, y: p2.y - (p3.y - p1.y) / 6 };
          seg += ` C ${fmt(c1)} ${fmt(c2)} ${fmt(p2)}`;
        }
        return seg;
      };

      // 4) Catmull-Rom → 3次ベジェ（C）で左右の輪郭を滑らかに接続し、細い入り抜きは鋭く収束させる
      const maxW = Math.max(...widths);
      const r0 = Math.max(0.25, widths[0] * 0.5);
      const rEnd = Math.max(0.25, widths[widths.length - 1] * 0.5);
      const t0 = tangents[0];
      const tEnd = tangents[tangents.length - 1];
      const startSharp = r0 < maxW * 0.22;
      const endSharp = rEnd < maxW * 0.22;
      const capStart = startSharp ? r0 * 0.2 : r0 * 0.65;
      const capEnd = endSharp ? rEnd * 0.2 : rEnd * 0.68;

      const rightRev = right.slice().reverse();
      let d = `M ${fmt(left[0])}`;
      d += appendCubicChain(left);
      // 収筆キャップ（細ければ鋭く尖らせ、太ければ自然な丸みに）
      const lLast = left[left.length - 1];
      const rLast = right[right.length - 1];
      if (endSharp) {
        const endTipX = pts[pts.length - 1].x + tEnd.x * Math.max(1.2, rEnd * 1.4);
        const endTipY = pts[pts.length - 1].y + tEnd.y * Math.max(1.2, rEnd * 1.4);
        d += ` L ${endTipX.toFixed(2)} ${endTipY.toFixed(2)} L ${fmt(rLast)}`;
      } else {
        d += ` C ${(lLast.x + tEnd.x * capEnd).toFixed(2)} ${(lLast.y + tEnd.y * capEnd).toFixed(2)} ${(rLast.x + tEnd.x * capEnd).toFixed(2)} ${(rLast.y + tEnd.y * capEnd).toFixed(2)} ${fmt(rLast)}`;
      }
      d += appendCubicChain(rightRev);
      // 起筆キャップ
      const rFirst = right[0];
      const lFirst = left[0];
      if (startSharp) {
        const startTipX = pts[0].x - t0.x * Math.max(1.0, r0 * 1.2);
        const startTipY = pts[0].y - t0.y * Math.max(1.0, r0 * 1.2);
        d += ` L ${startTipX.toFixed(2)} ${startTipY.toFixed(2)} L ${fmt(lFirst)} Z`;
      } else {
        d += ` C ${(rFirst.x - t0.x * capStart).toFixed(2)} ${(rFirst.y - t0.y * capStart).toFixed(2)} ${(lFirst.x - t0.x * capStart).toFixed(2)} ${(lFirst.y - t0.y * capStart).toFixed(2)} ${fmt(lFirst)} Z`;
      }
      return d;
    };

    const layerGroupOpenTag = (safeName, lOp, blend) => {
      const styleAttr = (blend && blend !== 'source-over') ? ` style="mix-blend-mode:${blend};"` : '';
      return `  <g id="${safeName}" opacity="${lOp}"${styleAttr}>\n`;
    };

    const resolveExportLayerColor = (l) => (
      l.isSeal
        ? (l.paletteColor || '#CF3A2C')
        : ((COLORS[l.paletteIdx != null ? l.paletteIdx : 0]?.hex) || l.paletteColor || state.color)
    );

    const appendLayerSvgPaths = (l) => {
      const strokes = l.vectorStrokes || [];
      const layerHex = resolveExportLayerColor(l);
      let body = '';
      let count = 0;
      const hasPerStrokeTraced = !l.isSeal && strokes.some(s => s && s.d);
      if (hasPerStrokeTraced) {
        for (const s of strokes) {
          const d = s.d || (s.points && s.points.length ? buildStrokeRibbonPath(s.points) : '');
          if (!d) continue;
          const op = Number.isFinite(s.opacity) ? s.opacity : 1;
          body += `    <path d="${d}" fill="${layerHex}" fill-opacity="${op}" fill-rule="evenodd" stroke="none"/>\n`;
          count++;
        }
        return { body, count };
      }
      const traced = traceCanvasToSvgPath(l.canvas);
      if (traced.d) {
        body += `    <path d="${traced.d}" fill="${layerHex}" fill-rule="evenodd" stroke="none"/>\n`;
        return { body, count: traced.loops };
      }
      if (strokes.length) {
        for (const s of strokes) {
          const d = buildStrokeRibbonPath(s.points);
          if (!d) continue;
          body += `    <path d="${d}" fill="${layerHex}" fill-opacity="${s.opacity}" fill-rule="nonzero" stroke="none"/>\n`;
          count++;
        }
      }
      return { body, count };
    };

    const exportSVG = () => {
      if (typeof flushPendingSvgTraces === 'function') flushPendingSvgTraces();
      const w = state.sheetW;
      const h = state.sheetH;
      let svg = `<?xml version="1.0" encoding="UTF-8"?>\n`;
      svg += `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" shape-rendering="geometricPrecision">\n`;
      let totalPaths = 0;
      for (const l of state.layers) {
        if (!l.visible) continue;
        const lOp = Number(clamp(l.opacity != null ? l.opacity : 1, 0, 1).toFixed(3));
        const safeName = String(l.name || 'layer').replace(/[<>&"']/g, '');
        const res = appendLayerSvgPaths(l);
        if (res.count > 0) {
          svg += layerGroupOpenTag(safeName, lOp, l.blend);
          svg += res.body;
          svg += `  </g>\n`;
          totalPaths += res.count;
        }
      }
      svg += `</svg>\n`;
      if (totalPaths === 0) {
        showToast('書き出すストロークがありません');
        return;
      }
      const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.download = 'bokuseki.svg';
      a.href = url;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      showToast(t('toastSvgSaved', { count: totalPaths }));
    };

    el.btnExport.onclick = (e) => {
      e.stopPropagation();
      if (el.btnExportSplitSVG) {
        const activeLayers = state.layers.filter(l => l.visible && (l.hasInk || (l.vectorStrokes && l.vectorStrokes.length > 0))).length;
        el.btnExportSplitSVG.style.display = activeLayers >= 2 ? 'flex' : 'none';
      }
      togglePopover(el.exportPopover, el.btnExport);
    };
    if (el.btnExportPNG) {
      el.btnExportPNG.onclick = () => {
        closeAllPopovers();
        exportPNG();
      };
    }
    const exportSeparatedSVGs = () => {
      if (typeof flushPendingSvgTraces === 'function') flushPendingSvgTraces();
      const w = state.sheetW;
      const h = state.sheetH;
      let fileCount = 0;
      state.layers.forEach((l, idx) => {
        if (!l.visible) return;
        const lOp = Number(clamp(l.opacity != null ? l.opacity : 1, 0, 1).toFixed(3));
        const safeName = String(l.name || `layer${idx + 1}`).replace(/[<>&"'\\/:*?]/g, '_');
        const res = appendLayerSvgPaths(l);
        if (res.count === 0) return;
        let svg = `<?xml version="1.0" encoding="UTF-8"?>\n`;
        svg += `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" shape-rendering="geometricPrecision">\n`;
        svg += layerGroupOpenTag(safeName, lOp, l.blend);
        svg += res.body;
        svg += `  </g>\n</svg>\n`;
        const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.download = `bokuseki-${String(idx + 1).padStart(2, '0')}-${safeName}.svg`;
        a.href = url;
        setTimeout(() => {
          a.click();
          setTimeout(() => URL.revokeObjectURL(url), 1000);
        }, fileCount * 160);
        fileCount++;
      });
      if (fileCount === 0) {
        showToast('書き出すストロークのある表示レイヤーがありません');
        return;
      }
      showToast(t('toastSplitSvgSaved', { count: fileCount }));
    };
    if (el.btnExportSVG) {
      el.btnExportSVG.onclick = () => {
        closeAllPopovers();
        exportSVG();
      };
    }
    if (el.btnExportSplitSVG) {
      el.btnExportSplitSVG.onclick = () => {
        closeAllPopovers();
        exportSeparatedSVGs();
      };
    }

    // Keyboard shortcuts (avoid stealing Ctrl+R reload or typing inside inputs)
  }

  function bindGlobalEvents(ctrl) {
    const { closeAllPopovers, applyBrushRackPreset } = ctrl;
    window.addEventListener('keydown', (e) => {
      const tag = (e.target && e.target.tagName) ? e.target.tagName.toLowerCase() : '';
      if (tag === 'input' || tag === 'select' || tag === 'textarea') return;
      const k = e.key.toLowerCase();
      if ((e.metaKey || e.ctrlKey) && k === 'z') {
        e.preventDefault();
        if (e.shiftKey) redo(); else undo();
      } else if ((e.metaKey || e.ctrlKey) && k === 'y') {
        e.preventDefault();
        redo();
      } else if (!e.metaKey && !e.ctrlKey && !e.altKey && k === 'b') {
        closeAllPopovers();
        setTool('brush');
      } else if (!e.metaKey && !e.ctrlKey && !e.altKey && k === 'w') {
        closeAllPopovers();
        setTool('water');
      } else if (!e.metaKey && !e.ctrlKey && !e.altKey && k === 's') {
        closeAllPopovers();
        setTool('seal');
      } else if (!e.metaKey && !e.ctrlKey && !e.altKey && k === 'e') {
        closeAllPopovers();
        setTool('eraser');
      } else if (!e.metaKey && !e.ctrlKey && !e.altKey && k === 'r') {
        refillInk();
      } else if (!e.metaKey && !e.ctrlKey && !e.altKey && k === 'c') {
        calibrateTiltNow();
      } else if (!e.metaKey && !e.ctrlKey && !e.altKey && k === '1') {
        applyBrushRackPreset('chufude', true);
      } else if (!e.metaKey && !e.ctrlKey && !e.altKey && k === '2') {
        applyBrushRackPreset('kofude', true);
      } else if (!e.metaKey && !e.ctrlKey && !e.altKey && k === '3') {
        applyBrushRackPreset('kana', true);
      } else if (!e.metaKey && !e.ctrlKey && !e.altKey && k === '4') {
        applyBrushRackPreset('tenrei', true);
      } else if (k === 'escape') {
        closeAllPopovers();
        if (el.drawer && el.drawer.classList.contains('open')) {
          el.drawer.classList.remove('open');
          if (el.btnSettings) el.btnSettings.classList.remove('active');
        }
      }
    });

    // Pointer events on canvas (move/up/cancel on window so lost pointer capture never drops a stroke)
    el.displayCanvas.addEventListener('pointerdown', (e) => {
      updateBrush3DCursorFromEvent(e);
      onPointerDown(e);
    }, { passive: false });
    el.displayCanvas.addEventListener('contextmenu', (e) => {
      e.preventDefault();
    });
    el.displayCanvas.addEventListener('pointermove', (e) => {
      if (!isDrawing()) updateBrush3DCursorFromEvent(e);
    }, { passive: true });
    el.displayCanvas.addEventListener('pointerleave', () => {
      if (!isDrawing()) {
        brush3dState.visible = false;
        renderBrush3D();
      }
    });
    window.addEventListener('pointermove', (e) => {
      if (!isDrawing()) return;
      onPointerMove(e);
    }, { passive: false });
    window.addEventListener('pointerup', finishStroke, { passive: false });
    window.addEventListener('pointercancel', finishStroke, { passive: false });

    window.addEventListener('resize', () => {
      fitCanvas();
      renderBrush3D();
    });
  }

  function bindEditableSliderValues() {
    const SPECIAL = {
      inkCapVal: { scale: 0.01, step: '0.1' },
      paperBleedVal: { scale: 100, step: '5' },
    };
    const targets = document.querySelectorAll(
      '.slider-val, #paperBleedVal, #guideImgOpacityVal, #guideMarginVal, #guideOpacityVal'
    );
    targets.forEach((span) => {
      if (span.dataset.editableInit === '1') return;
      const parent = span.parentElement;
      if (!parent) return;
      const slider = parent.querySelector('input[type="range"]');
      if (!slider) return;
      span.dataset.editableInit = '1';
      span.classList.add('slider-val-editable');
      span.setAttribute('role', 'button');
      span.setAttribute('tabindex', '0');
      span.title = span.title || 'クリックして直接入力';

      const startEdit = (e) => {
        if (e) {
          e.preventDefault();
          e.stopPropagation();
        }
        if (span.dataset.editing === '1') return;
        span.dataset.editing = '1';

        const spec = SPECIAL[span.id] || { scale: 1, step: slider.step || '1' };
        const scale = spec.scale;
        const sliderVal = Number(slider.value);
        const min = slider.min !== '' ? Number(slider.min) : -Infinity;
        const max = slider.max !== '' ? Number(slider.max) : Infinity;
        const displayVal = Number.isFinite(sliderVal)
          ? (scale < 1 ? Number((sliderVal * scale).toFixed(2)) : Math.round(sliderVal * scale))
          : parseFloat(span.textContent) || 0;

        const input = document.createElement('input');
        input.type = 'number';
        input.className = 'slider-val-input';
        input.value = String(displayVal);
        if (Number.isFinite(min)) input.min = String(scale < 1 ? Number((min * scale).toFixed(2)) : Math.round(min * scale));
        if (Number.isFinite(max)) input.max = String(scale < 1 ? Number((max * scale).toFixed(2)) : Math.round(max * scale));
        input.step = spec.step;
        input.style.width = Math.max(span.offsetWidth + 8, 42) + 'px';
        input.setAttribute('aria-label', slider.getAttribute('aria-label') || '数値入力');

        let finished = false;
        const cleanup = () => {
          span.style.display = '';
          span.dataset.editing = '';
          if (input.parentNode) input.parentNode.removeChild(input);
        };

        const commit = () => {
          if (finished) return;
          finished = true;
          const parsed = Number(input.value);
          if (Number.isFinite(parsed) && input.value.trim() !== '') {
            let nextSlider = parsed / scale;
            nextSlider = clamp(nextSlider, min, max);
            const sStep = slider.step && slider.step !== 'any' ? Number(slider.step) : 1;
            if (Number.isFinite(sStep) && sStep > 0) {
              nextSlider = Math.round(nextSlider / sStep) * sStep;
              const dec = (String(sStep).split('.')[1] || '').length;
              nextSlider = Number(nextSlider.toFixed(dec));
            }
            slider.value = String(nextSlider);
            slider.dispatchEvent(new Event('input', { bubbles: true }));
            slider.dispatchEvent(new Event('change', { bubbles: true }));
          }
          cleanup();
        };

        const cancel = () => {
          if (finished) return;
          finished = true;
          cleanup();
        };

        input.addEventListener('pointerdown', (ev) => ev.stopPropagation());
        input.addEventListener('mousedown', (ev) => ev.stopPropagation());
        input.addEventListener('click', (ev) => ev.stopPropagation());
        input.addEventListener('keydown', (ev) => {
          ev.stopPropagation();
          if (ev.key === 'Enter') {
            ev.preventDefault();
            commit();
          } else if (ev.key === 'Escape') {
            ev.preventDefault();
            cancel();
          }
        });
        input.addEventListener('blur', commit);

        span.style.display = 'none';
        span.insertAdjacentElement('afterend', input);
        input.focus();
        input.select();
      };

      span.addEventListener('pointerdown', (e) => e.stopPropagation());
      span.addEventListener('click', startEdit);
      span.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          startEdit(e);
        }
      });
    });
  }

  function initControls() {
    const ctrl = {};
    bindPaletteControls();
    bindPaperControls();
    bindBrushPhysicsControls(ctrl);
    bindBrushSliders(ctrl);
    bindPopoverAndToolControls(ctrl);
    bindLayerAndTopActions(ctrl);
    bindGlobalEvents(ctrl);
    bindEditableSliderValues();
  }


    return initControls;
  }

export { createControlsBinder };
