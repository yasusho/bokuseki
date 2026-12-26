// 筆ラック（既定4枠＋最大8枠カスタム・名前編集・永続化）モジュール
import { clamp, lerp, readStorageJSON, writeStorageJSON } from './utils.js';
import { CURVE_PRESETS } from './pressure.js';
import { setActiveByDataAttr, bindInlineRename, syncSlider } from './ui-helpers.js';

const RACK_STORAGE_KEY = 'bokuseki_brush_rack_v1';
const MAX_RACK_SLOTS = 8;
let customSlotSeq = 0;

const HAIR_CURVE_MAP = { langhao: 0, jianhao: 0.5, yanghao: 1 };
const TIP_LEN_MAP = { short: 0, medium: 0.5, long: 1 };

export const DEFAULT_RACK_SLOTS = [
  { id: 'chufude', label: '条幅', isDefault: true, size: 72, density: 1.00, water: 0.45, hair: 0.50, tip: 0.50, split: 0.45, sheen: 0.50, inkCap: 1.0,  dry: 0.65, splatter: 0.55, dunbi: 0.50 },
  { id: 'kofude',  label: '小楷', isDefault: true, size: 16, density: 1.00, water: 0.28, hair: 0.00, tip: 0.00, split: 0.15, sheen: 0.40, inkCap: 1.15, dry: 0.35, splatter: 0.25, dunbi: 0.42 },
  { id: 'kana',    label: '仮名', isDefault: true, size: 16, density: 1.00, water: 0.45, hair: 0.00, tip: 1.00, split: 0.22, sheen: 0.48, inkCap: 0.72, dry: 0.30, splatter: 0.18, dunbi: 0.28 },
  { id: 'tenrei',  label: '篆隷', isDefault: true, size: 72, density: 1.00, water: 0.45, hair: 1.00, tip: 0.00, split: 0.18, sheen: 0.55, inkCap: 0.90, dry: 0.58, splatter: 0.35, dunbi: 0.68 },
];

const RACK_PARAM_PAIRS = [
  ['size', 'brushSize'],
  ['hair', 'hairSoftness'],
  ['tip', 'tipLengthRatio'],
  ['split', 'splitStrength'],
  ['sheen', 'sheenStrength'],
  ['inkCap', 'inkCapacity'],
  ['dry', 'dryStrength'],
  ['splatter', 'splatterStrength'],
  ['dunbi', 'dunbiStrength'],
];

export function isBrushMatchingSlot(state, slot, eps = 1e-3) {
  if (!state || !slot) return false;
  for (const [slotKey, stateKey] of RACK_PARAM_PAIRS) {
    const slotVal = slot[slotKey];
    const stateVal = state[stateKey];
    if (Number.isFinite(slotVal) && Number.isFinite(stateVal)) {
      if (Math.abs(slotVal - stateVal) > eps) return false;
    }
  }
  return true;
}

export function createBrushRack({
  bus,
  state,
  el,
  t,
  showToast,
  updateBrushSizeDot,
  updateHairTipRailUI,
  drawPressureCurve,
  syncSheenTip,
}) {
  const cloneDefaultRack = () => DEFAULT_RACK_SLOTS.map((s) => ({ ...s }));
  const loadRackSlots = () => {
    const parsed = readStorageJSON(RACK_STORAGE_KEY, null);
    if (parsed && Array.isArray(parsed.slots) && parsed.slots.length > 0) {
      const defaults = cloneDefaultRack();
      const slots = parsed.slots
        .slice(0, MAX_RACK_SLOTS)
        .filter((s) => s && typeof s === 'object' && !Array.isArray(s))
        .map((s, i) => {
          const base = defaults[Math.min(i, 3)];
          return {
            ...base,
            ...s,
            id: s.id || `slot_${Date.now()}_${i}`,
            label: String(s.label || `筆 ${i + 1}`).slice(0, 12),
          };
        });
      if (slots.length > 0) {
        const activeId = parsed.activeId === null ? null : (parsed.activeId || slots[0].id);
        const lastId = parsed.lastId ?? activeId;
        return { slots, activeId, lastId };
      }
    }
    return { slots: cloneDefaultRack(), activeId: 'chufude', lastId: 'chufude' };
  };

  let rackData = loadRackSlots();
  let rackSlots = rackData.slots;
  let activeRackId =
    rackData.activeId === null
      ? null
      : (rackSlots.some((s) => s.id === rackData.activeId) ? rackData.activeId : rackSlots[0].id);
  let lastRackId =
    rackData.lastId && rackSlots.some((s) => s.id === rackData.lastId)
      ? rackData.lastId
      : activeRackId;
  let isApplyingRack = false;
  let rackSaveTimer = null;

  const saveRackSlots = () => writeStorageJSON(RACK_STORAGE_KEY, { slots: rackSlots, activeId: activeRackId, lastId: lastRackId });

  const syncCustomStateFromBrush = () => {
    if (isApplyingRack || activeRackId === null) return;
    const cur = rackSlots.find((s) => s.id === activeRackId);
    if (!cur) return;
    if (isBrushMatchingSlot(state, cur)) return;
    lastRackId = activeRackId;
    activeRackId = null;
    renderBrushRack();
    clearTimeout(rackSaveTimer);
    rackSaveTimer = setTimeout(saveRackSlots, 180);
  };
  bus.on('brush:changed', syncCustomStateFromBrush);

  const overwriteLastRackPreset = () => {
    const target = rackSlots.find((s) => s.id === lastRackId);
    if (!target) return;
    target.size = state.brushSize;
    target.hair = state.hairSoftness;
    target.tip = state.tipLengthRatio;
    target.split = state.splitStrength;
    target.sheen = state.sheenStrength;
    target.inkCap = state.inkCapacity;
    target.dry = state.dryStrength;
    target.splatter = state.splatterStrength;
    target.dunbi = state.dunbiStrength;
    activeRackId = target.id;
    lastRackId = target.id;
    clearTimeout(rackSaveTimer);
    saveRackSlots();
    renderBrushRack();
    showToast(`「${target.label}」を上書き保存しました`);
  };

  const applyBrushRackPreset = (rackId, notify = false) => {
    const p = rackSlots.find((s) => s.id === rackId);
    if (!p) return;
    isApplyingRack = true;
    activeRackId = p.id;
    lastRackId = p.id;
    const hs = Number.isFinite(p.hair) ? clamp(p.hair, 0, 1) : 0.5;
    const tl = Number.isFinite(p.tip) ? clamp(p.tip, 0, 1) : 0.5;
    const sp = Number.isFinite(p.split) ? clamp(p.split, 0, 1) : 0.45;
    const sh = Number.isFinite(p.sheen) ? clamp(p.sheen, 0, 1) : 0.5;
    if (Number.isFinite(p.size)) state.brushSize = p.size;
    state.hairSoftness = hs;
    state.tipLengthRatio = tl;
    state.splitStrength = sp;
    state.sheenStrength = sh;
    if (Number.isFinite(p.inkCap)) state.inkCapacity = p.inkCap;
    if (Number.isFinite(p.dry)) state.dryStrength = p.dry;
    if (Number.isFinite(p.splatter)) state.splatterStrength = p.splatter;
    if (Number.isFinite(p.dunbi)) state.dunbiStrength = p.dunbi;
    // 毛質に連動して表現カーブを更新（入力段の state.pressureCal と墨濃さ・水量は保持）
    const a = hs <= 0.5 ? CURVE_PRESETS.langhao : CURVE_PRESETS.jianhao;
    const b = hs <= 0.5 ? CURVE_PRESETS.jianhao : CURVE_PRESETS.yanghao;
    const k = hs <= 0.5 ? hs * 2 : (hs - 0.5) * 2;
    state.pressureCurve = [
      { x: lerp(a[0].x, b[0].x, k), y: lerp(a[0].y, b[0].y, k) },
      { x: lerp(a[1].x, b[1].x, k), y: lerp(a[1].y, b[1].y, k) },
    ];
    state.curvePreset = hs < 0.34 ? 'langhao' : hs < 0.67 ? 'jianhao' : 'yanghao';
    state.tipLength = tl < 0.34 ? 'short' : tl < 0.67 ? 'medium' : 'long';
    setActiveByDataAttr(document.querySelectorAll('[data-curve]'), 'curve', hs, 0.081, { valueMap: HAIR_CURVE_MAP });
    setActiveByDataAttr(document.querySelectorAll('.tip-len-btn'), 'tiplen', tl, 0.081, { valueMap: TIP_LEN_MAP });

    if (el.brushSize && Number.isFinite(state.brushSize)) el.brushSize.value = String(state.brushSize);
    updateBrushSizeDot();
    syncSlider(el.inkCap, el.inkCapVal, state.inkCapacity, { format: (v) => v.toFixed(1) + 'x' });
    syncSlider(el.dryStrength, el.dryStrengthVal, state.dryStrength);
    syncSlider(el.splatterStrength, el.splatterStrengthVal, state.splatterStrength);
    syncSlider(el.splitSlider, el.splitStrengthVal, sp);
    const sheenPct = syncSlider(el.sheenSlider, el.sheenStrengthVal, sh);
    if (typeof syncSheenTip === 'function') syncSheenTip(sheenPct);

    updateHairTipRailUI();
    drawPressureCurve();
    renderBrushRack();
    saveRackSlots();
    isApplyingRack = false;
    bus.emit('brush:changed');
    if (notify) {
      showToast(t('toastSwitchedBrush', { label: getSlotLabel(p) }));
    }
  };

  const getSlotLabel = (slot) => {
    if (slot && slot.isDefault) {
      const def = DEFAULT_RACK_SLOTS.find((d) => d.id === slot.id);
      if (def && slot.label === def.label) {
        const key = 'rack_' + slot.id;
        const translated = t(key);
        if (translated && translated !== key) return translated;
      }
    }
    return slot ? slot.label : '';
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
      const displayLabel = getSlotLabel(slot);
      const keyHint = idx < 4 ? `（${idx + 1}）` : '';
      const sizePx = Number.isFinite(slot.size) ? Math.round(slot.size) : Math.round(state.brushSize);
      const hairVal = Number.isFinite(slot.hair) ? clamp(slot.hair, 0, 1) : 0.5;
      const tipVal = Number.isFinite(slot.tip) ? clamp(slot.tip, 0, 1) : 0.5;
      const dotPx = sizePx <= 24 ? 5 : sizePx <= 64 ? 8 : 11;
      const hairLv = hairVal < 0.34 ? 1 : hairVal < 0.67 ? 2 : 3;
      const lenPct = tipVal < 0.34 ? 32 : tipVal < 0.67 ? 64 : 100;
      const curveD = hairLv === 1
        ? 'M 1.5 8 L 14.5 8'
        : hairLv === 2
          ? 'M 1.5 9.5 Q 8 3.5, 14.5 9.5'
          : 'M 1.5 9.5 Q 4.8 2.5, 8 8 T 14.5 6.5';

      const topRow = document.createElement('span');
      topRow.className = 'brush-rack-top';
      topRow.setAttribute('aria-hidden', 'true');
      const dotEl = document.createElement('span');
      dotEl.className = 'brush-rack-dot';
      dotEl.style.width = `${dotPx}px`;
      dotEl.style.height = `${dotPx}px`;
      const softEl = document.createElement('span');
      softEl.className = 'brush-rack-soft';
      softEl.innerHTML = `<svg width="16" height="16" viewBox="0 0 16 16" fill="none"><path d="${curveD}" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>`;
      topRow.appendChild(dotEl);
      topRow.appendChild(softEl);

      const lenTrack = document.createElement('span');
      lenTrack.className = 'brush-rack-len-track';
      lenTrack.setAttribute('aria-hidden', 'true');
      const lenFill = document.createElement('span');
      lenFill.className = 'brush-rack-len-fill';
      lenFill.style.width = `${lenPct}%`;
      lenTrack.appendChild(lenFill);

      const labelEl = document.createElement('span');
      labelEl.className = 'brush-rack-label';
      labelEl.textContent = displayLabel;

      btn.appendChild(topRow);
      btn.appendChild(lenTrack);
      btn.appendChild(labelEl);
      const rackTipKey = 'rackTip_' + slot.id;
      const translatedTip = slot.isDefault ? t(rackTipKey) : '';
      btn.title = (translatedTip && translatedTip !== rackTipKey)
        ? translatedTip
        : `${displayLabel}${keyHint} — ${sizePx}px（ダブルクリックで名前変更）`;
      btn.onclick = () => {
        if (slot.id === activeRackId) return;
        applyBrushRackPreset(slot.id, true);
      };
      btn.ondblclick = (e) => {
        e.preventDefault();
        e.stopPropagation();
        bindInlineRename({
          container: wrap,
          initialValue: slot.label,
          className: 'brush-rack-rename-input',
          maxLength: 12,
          onCommit: (next) => {
            if (next) {
              slot.label = next;
              saveRackSlots();
            }
          },
          onDone: () => renderBrushRack(),
        });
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
          const wasLast = slot.id === lastRackId;
          rackSlots = rackSlots.filter((s) => s.id !== slot.id);
          if (wasActive) {
            applyBrushRackPreset(rackSlots[0].id, false);
          } else {
            if (wasLast) lastRackId = activeRackId ?? (rackSlots[0]?.id ?? null);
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
    const activeIdx = rackSlots.findIndex((s) => s.id === activeRackId);
    const isCustom = activeIdx < 0;
    if (el.btnHairTip) {
      if (isCustom) {
        el.btnHairTip.title = 'カスタム — 筆プリセット・毛質・穂長';
      } else {
        const s = rackSlots[activeIdx];
        const keyHint = activeIdx < 4 ? ` (${activeIdx + 1})` : '';
        el.btnHairTip.title = `${s.label}${keyHint} — 筆プリセット・毛質・穂長`;
      }
    }
    const hintEl = document.querySelector('.brush-rack-hint');
    if (hintEl) {
      hintEl.textContent = isCustom
        ? (typeof t === 'function' ? t('brushRackCustomHint') : 'カスタム中')
        : (typeof t === 'function' ? t('brushRackHint') : 'ダブルクリックで名前変更');
    }
    const overwriteBtn = document.getElementById('btnBrushRackOverwrite');
    if (overwriteBtn) {
      const lastSlot = isCustom ? rackSlots.find((s) => s.id === lastRackId) : null;
      overwriteBtn.hidden = !lastSlot;
      if (lastSlot) {
        const tip = typeof t === 'function'
          ? t('rackOverwriteNamedTip', { label: lastSlot.label })
          : `現在の設定で「${lastSlot.label}」に上書き保存`;
        overwriteBtn.title = tip;
        overwriteBtn.setAttribute('aria-label', tip);
      }
    }
  };

  const overwriteBtnEl = document.getElementById('btnBrushRackOverwrite');
  if (overwriteBtnEl) {
    overwriteBtnEl.onclick = overwriteLastRackPreset;
  }

  if (el.btnBrushRackAdd) {
    el.btnBrushRackAdd.onclick = () => {
      if (rackSlots.length >= MAX_RACK_SLOTS) {
        showToast(`筆枠は最大${MAX_RACK_SLOTS}枠までです`);
        return;
      }
      const nextNum = rackSlots.length + 1;
      const newSlot = {
        id: `custom_${Date.now()}_${++customSlotSeq}`,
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
        dunbi: state.dunbiStrength,
      };
      rackSlots.push(newSlot);
      activeRackId = newSlot.id;
      lastRackId = newSlot.id;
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
  if ((!location.hash || !location.hash.startsWith('#brush=')) && activeRackId !== null) {
    applyBrushRackPreset(activeRackId, false);
  } else {
    renderBrushRack();
  }

  return {
    applyBrushRackPreset,
    renderBrushRack,
  };
}
