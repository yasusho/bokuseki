// URLハッシュ（#brush=... / #palette=...）による筆・パレット設定のサーバーレス共有
import { clamp } from './utils.js';
import { encodeBrushHash, decodeBrushHash, encodePaletteHash, decodePaletteHash } from './storage.js';

export function initBrushUrlShare({
  bus,
  state,
  el,
  COLORS,
  ensureSplineCurve,
  syncBrushSlidersUI,
  updateDeskToolsUI,
  drawPressureCurve,
  renderBrush3D,
  applyPaletteSlotColor,
  selectPaletteSlot,
  showToast,
  loadCustomBrushes,
  saveCustomBrushes,
  captureCurrentBrushPreset,
  getActiveCustomBrushId,
  setActiveCustomBrushId,
  renderCustomBrushList,
  setCopyCustomBrushShareUrl,
}) {
  const btnShareBrush = el.btnShareBrushUrl;
  const r2 = (v) => Math.round(Number(v) * 100) / 100;
  const r3 = (v) => Math.round(Number(v) * 1000) / 1000;

  function resolveCurrentBrushName() {
    const activeId = typeof getActiveCustomBrushId === 'function' ? getActiveCustomBrushId() : null;
    if (activeId) {
      const hit = loadCustomBrushes().find((x) => x.id === activeId);
      if (hit && hit.name) return hit.name.slice(0, 20);
    }
    const rackBtn = document.querySelector('.brush-rack-btn.active');
    if (rackBtn && rackBtn.textContent && rackBtn.textContent.trim()) {
      return rackBtn.textContent.trim().slice(0, 20);
    }
    return '';
  }

  function buildBrushSharePayload(overrideData, overrideName) {
    if (overrideData && typeof overrideData === 'object') {
      const pc = Array.isArray(overrideData.pressureCurve)
        ? overrideData.pressureCurve.filter((pt) => pt && typeof pt === 'object').map((pt) => [r3(pt.x), r3(pt.y)])
        : undefined;
      const p = {
        bs: Math.round(Number.isFinite(overrideData.size) ? overrideData.size : state.brushSize),
        id: r2(Number.isFinite(overrideData.density) ? overrideData.density : state.inkDensity),
        wa: r2(Number.isFinite(overrideData.water) ? overrideData.water : state.waterAmount),
        hs: r2(Number.isFinite(overrideData.hair) ? overrideData.hair : state.hairSoftness),
        tl: r2(Number.isFinite(overrideData.tip) ? overrideData.tip : state.tipLengthRatio),
        sp: r2(Number.isFinite(overrideData.split) ? overrideData.split : state.splitStrength),
        sh: r2(Number.isFinite(overrideData.sheen) ? overrideData.sheen : state.sheenStrength),
        mt: overrideData.metallic ? 1 : 0,
        ic: r2(Number.isFinite(overrideData.inkCapacity) ? overrideData.inkCapacity : state.inkCapacity),
        dr: r2(Number.isFinite(overrideData.dryStrength) ? overrideData.dryStrength : state.dryStrength),
        sl: r2(Number.isFinite(overrideData.splatterStrength) ? overrideData.splatterStrength : state.splatterStrength),
        sm: r2(state.smoothLevel),
        ts: r2(state.tiltSens),
        tw: r2(state.twistSens),
        es: typeof overrideData.entryStyle === 'string' ? overrideData.entryStyle : 'auto',
        inf: overrideData.infiniteInk ? 1 : 0,
        cp: typeof overrideData.curvePreset === 'string' ? overrideData.curvePreset : 'jianhao',
        pc,
      };
      if (overrideName && String(overrideName).trim()) {
        p.n = String(overrideName).trim().slice(0, 20);
      }
      return p;
    }
    const pts = (typeof ensureSplineCurve === 'function') ? ensureSplineCurve() : state.pressureCurve;
    const p = {
      bs: Math.round(state.brushSize),
      id: r2(state.inkDensity),
      wa: r2(state.waterAmount),
      hs: r2(state.hairSoftness),
      tl: r2(state.tipLengthRatio),
      sp: r2(state.splitStrength),
      sh: r2(state.sheenStrength),
      mt: state.metallic ? 1 : 0,
      ic: r2(state.inkCapacity),
      dr: r2(state.dryStrength),
      sl: r2(state.splatterStrength),
      sm: r2(state.smoothLevel),
      ts: r2(state.tiltSens),
      tw: r2(state.twistSens),
      es: typeof state.entryStyle === 'string' ? state.entryStyle : 'auto',
      inf: state.infiniteInk ? 1 : 0,
      cp: typeof state.curvePreset === 'string' ? state.curvePreset : 'jianhao',
      pc: Array.isArray(pts) ? pts.map((pt) => [r3(pt.x), r3(pt.y)]) : undefined,
    };
    const curName = resolveCurrentBrushName();
    if (curName) p.n = curName;
    return p;
  }

  function applyBrushSharePayload(d) {
    if (!d || typeof d !== 'object') return false;
    if (Number.isFinite(d.bs)) state.brushSize = clamp(d.bs, 1, 500);
    if (Number.isFinite(d.id)) state.inkDensity = clamp(d.id, 0.01, 1.0);
    if (Number.isFinite(d.wa)) state.waterAmount = clamp(d.wa, 0, 3.0);
    if (Number.isFinite(d.hs)) state.hairSoftness = clamp(d.hs, 0, 1);
    if (Number.isFinite(d.tl)) state.tipLengthRatio = clamp(d.tl, 0, 1);
    if (Number.isFinite(d.sp)) state.splitStrength = clamp(d.sp, 0, 1);
    if (Number.isFinite(d.sh)) state.sheenStrength = clamp(d.sh, 0, 1);
    if (d.mt === 0 || d.mt === 1 || typeof d.mt === 'boolean') state.metallic = Boolean(d.mt);
    if (Number.isFinite(d.ic)) state.inkCapacity = clamp(d.ic, 0.3, 2.5);
    if (Number.isFinite(d.dr)) state.dryStrength = clamp(d.dr, 0, 1);
    if (Number.isFinite(d.sl)) state.splatterStrength = clamp(d.sl, 0, 1);
    if (Number.isFinite(d.sm)) state.smoothLevel = clamp(d.sm, 0, 1);
    if (Number.isFinite(d.ts)) state.tiltSens = clamp(d.ts, 0, 1);
    if (Number.isFinite(d.tw)) state.twistSens = clamp(d.tw, 0, 1);
    if (typeof d.es === 'string') state.entryStyle = d.es;
    if (d.inf === 0 || d.inf === 1 || typeof d.inf === 'boolean') state.infiniteInk = Boolean(d.inf);
    if (typeof d.cp === 'string') state.curvePreset = d.cp;
    if (Array.isArray(d.pc) && d.pc.length >= 2 && d.pc.length <= 9) {
      const parsed = d.pc
        .filter((pair) => Array.isArray(pair) && Number.isFinite(pair[0]) && Number.isFinite(pair[1]))
        .map((pair) => ({ x: clamp(pair[0], 0, 1), y: clamp(pair[1], 0, 1) }));
      if (parsed.length >= 2) state.pressureCurve = parsed;
    }

    syncBrushSlidersUI({ includeDynamics: true, includePresetButtons: true });
    if (typeof updateDeskToolsUI === 'function') updateDeskToolsUI();
    if (typeof drawPressureCurve === 'function') drawPressureCurve();
    if (typeof renderBrush3D === 'function') renderBrush3D();
    bus.emit('brush:changed');
    return true;
  }

  function buildPaletteSharePayload() {
    return {
      c: COLORS.map((c) => c.hex),
      n: COLORS.map((c) => c.name || ''),
      a: Number.isFinite(state.activePaletteIdx) ? state.activePaletteIdx : 0,
    };
  }

  function applyPaletteSharePayload(d) {
    if (!d || typeof d !== 'object' || !Array.isArray(d.c)) return false;
    let applied = false;
    d.c.forEach((hex, idx) => {
      if (idx >= COLORS.length || typeof hex !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(hex)) return;
      if (Array.isArray(d.n) && typeof d.n[idx] === 'string' && d.n[idx].trim()) {
        COLORS[idx].name = d.n[idx].trim().slice(0, 24);
      }
      applyPaletteSlotColor(idx, hex);
      applied = true;
    });
    if (applied && Number.isFinite(d.a)) {
      selectPaletteSlot(clamp(Math.round(d.a), 0, COLORS.length - 1), false);
    }
    return applied;
  }

  async function writeHashAndCopy(hash, toastOk) {
    try { history.replaceState(null, '', hash); } catch (_) { location.hash = hash; }
    const url = location.href.split('#')[0] + hash;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(url);
      } else {
        const ta = document.createElement('textarea');
        ta.value = url;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      }
      showToast(toastOk);
    } catch (_) {
      showToast('URLを更新しました（アドレスバーからコピーしてください）');
    }
  }

  const copyBrushShareUrl = () => {
    const payload = buildBrushSharePayload();
    const label = payload.n ? `「${payload.n}」の` : '筆の';
    return writeHashAndCopy(
      encodeBrushHash(payload),
      `${label}共有リンクをコピーしました`
    );
  };
  if (typeof setCopyCustomBrushShareUrl === 'function') {
    setCopyCustomBrushShareUrl((item) => {
      if (!item || !item.data) return;
      const payload = buildBrushSharePayload(item.data, item.name);
      return writeHashAndCopy(
        encodeBrushHash(payload),
        `「${item.name}」の共有リンクをコピーしました`
      );
    });
  }
  const copyPaletteShareUrl = () => writeHashAndCopy(
    encodePaletteHash(buildPaletteSharePayload()),
    'パレットの共有リンクをコピーしました'
  );

  if (btnShareBrush) btnShareBrush.onclick = copyBrushShareUrl;
  const btnSharePalette = el.btnSharePaletteUrl;
  if (btnSharePalette) btnSharePalette.onclick = copyPaletteShareUrl;

  const showSharedBrushSaveBar = (sharedName) => {
    const bar = document.getElementById('sharedBrushToast');
    const msgEl = document.getElementById('sharedBrushToastMsg');
    const btnSave = document.getElementById('btnSharedBrushSave');
    const btnDismiss = document.getElementById('btnSharedBrushDismiss');
    if (!bar || !btnSave) {
      showToast(sharedName ? `共有筆「${sharedName}」を読み込みました` : '共有された筆設定を読み込みました');
      return;
    }
    const displayName = sharedName ? `「${sharedName}」` : '共有された筆';
    if (msgEl) msgEl.textContent = `${displayName}を読み込みました`;
    bar.classList.add('show');
    const closeBar = () => bar.classList.remove('show');
    if (btnDismiss) btnDismiss.onclick = closeBar;
    btnSave.onclick = () => {
      const list = loadCustomBrushes();
      const name = (sharedName && sharedName.trim()) ? sharedName.trim().slice(0, 20) : `共有筆 ${list.length + 1}`;
      const data = captureCurrentBrushPreset();
      const sig = `${name}|${JSON.stringify(data)}`;
      const existing = list.find((it) => `${it.name}|${JSON.stringify(it.data)}` === sig);
      if (existing) {
        setActiveCustomBrushId(existing.id);
        renderCustomBrushList();
        showToast(`「${existing.name}」はすでにマイ筆にあります`);
      } else {
        const entry = { id: 'cb_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6), name, data };
        list.push(entry);
        saveCustomBrushes(list);
        setActiveCustomBrushId(entry.id);
        renderCustomBrushList();
        showToast(`マイ筆に「${name}」を追加しました`);
      }
      closeBar();
    };
  };

  // 起動時に共有ハッシュ（#brush=... または #palette=...）があれば自動復元
  if (location.hash && location.hash.startsWith('#brush=')) {
    let parsed = null;
    try {
      parsed = decodeBrushHash(location.hash);
    } catch (err) {
      console.warn('[bokuseki] Failed to parse shared brush hash:', err);
    }
    if (parsed && applyBrushSharePayload(parsed)) {
      const sharedName = (typeof parsed.n === 'string' && parsed.n.trim()) ? parsed.n.trim().slice(0, 20) : '';
      showSharedBrushSaveBar(sharedName);
    }
  } else if (location.hash && location.hash.startsWith('#palette=')) {
    let parsed = null;
    try {
      parsed = decodePaletteHash(location.hash);
    } catch (err) {
      console.warn('[bokuseki] Failed to parse shared palette hash:', err);
    }
    if (parsed && applyPaletteSharePayload(parsed)) {
      showToast('共有されたパレットを読み込みました');
    }
  }
}
