// 再利用可能なUI・イベント共通ヘルパー
import { clamp } from './utils.js';

/**
 * 数値または文字列の data-* 属性を持つボタングループの active 状態を同期する。
 * opts.mode = 'nearest' で最も近い数値ボタン1つだけを選択できる。
 */
export function setActiveByDataAttr(buttons, attr, value, tolerance = 0.001, opts = {}) {
  if (!buttons) return;
  const list = Array.from(buttons);
  if (!list.length) return;
  const { mode = 'exact', valueMap = null, active = true } = opts;
  if (!active) {
    list.forEach((btn) => btn.classList.toggle('active', false));
    return;
  }
  const toNum = (raw) => {
    if (valueMap && raw != null && Object.prototype.hasOwnProperty.call(valueMap, raw)) {
      return valueMap[raw];
    }
    return parseFloat(raw);
  };
  const isNum = typeof value === 'number' && Number.isFinite(value);
  if (isNum && mode === 'nearest') {
    let bestBtn = null;
    let bestDiff = Infinity;
    for (const btn of list) {
      const raw = btn.dataset ? btn.dataset[attr] : undefined;
      const n = toNum(raw);
      if (!Number.isFinite(n)) continue;
      const diff = Math.abs(n - value);
      if (diff < bestDiff) {
        bestDiff = diff;
        bestBtn = btn;
      }
    }
    if (bestBtn && Number.isFinite(tolerance) && tolerance > 0 && opts.requireTolerance && bestDiff > tolerance) {
      bestBtn = null;
    }
    list.forEach((btn) => btn.classList.toggle('active', btn === bestBtn));
    return;
  }
  list.forEach((btn) => {
    const raw = btn.dataset ? btn.dataset[attr] : undefined;
    const matched = isNum
      ? Math.abs(toNum(raw) - value) < tolerance
      : raw === String(value);
    btn.classList.toggle('active', matched);
  });
}

/**
 * プリセットボタングループにクリックハンドラを配線し、active 同期関数を返す。
 */
export function bindButtonGroup({
  buttons,
  attr,
  onSelect,
  parse = (raw) => raw,
  tolerance = 0.001,
  mode = 'exact',
  valueMap = null,
}) {
  const list = Array.from(buttons || []);
  const sync = (value, opts = {}) => setActiveByDataAttr(list, attr, value, tolerance, { mode, valueMap, ...opts });
  list.forEach((btn) => {
    btn.addEventListener('click', () => {
      const raw = btn.dataset ? btn.dataset[attr] : undefined;
      if (raw == null) return;
      const val = parse(raw, btn);
      if (typeof onSelect === 'function') onSelect(val, btn);
      sync(val);
    });
  });
  return { sync };
}

/**
 * スライダー数値表示のクリック/キーボード直接入力を単一ガードで統一配線する。
 * overrides[span.id] = { getValue, min, max, round?, ariaLabel?, titleHint?, apply }
 * specialScales[span.id] = { scale }
 */
function countStepDecimals(step) {
  const str = String(step).toLowerCase();
  const [mantissa, expPart] = str.split('e');
  const fracLen = (mantissa.split('.')[1] || '').length;
  const exp = expPart ? parseInt(expPart, 10) : 0;
  return clamp(Math.max(0, fracLen - exp), 0, 20);
}

export function bindEditableSliderValues({
  root = document,
  selector = '.slider-val, #paperBleedVal, #guideImgOpacityVal, #guideMarginVal, #guideOpacityVal',
  overrides = {},
  specialScales = {},
  onCommit = null,
} = {}) {
  if (!root || typeof root.querySelectorAll !== 'function') return;
  const targets = root.querySelectorAll(selector);
  targets.forEach((span) => {
    if (!span || !span.dataset || span.dataset.editableInit === '1') return;
    const ov = span.id && Object.prototype.hasOwnProperty.call(overrides, span.id) ? overrides[span.id] : null;
    const parent = span.parentElement;
    const slider = parent && typeof parent.querySelector === 'function'
      ? parent.querySelector('input[type="range"]')
      : null;
    if (!ov && !slider) return;

    span.dataset.editableInit = '1';
    span.classList.add('slider-val-editable');
    span.setAttribute('role', 'button');
    span.tabIndex = 0;
    const hint = (ov && ov.titleHint) || 'クリックして直接入力';
    if (!span.title) {
      span.title = hint;
    } else if (ov && !span.title.includes(hint)) {
      span.title = `${span.title} / ${hint}`;
    }

    const startEdit = (e) => {
      if (e) {
        if (typeof e.preventDefault === 'function') e.preventDefault();
        if (typeof e.stopPropagation === 'function') e.stopPropagation();
      }
      if (span.dataset.editing === '1') return;
      span.dataset.editing = '1';

      const doc = span.ownerDocument || (typeof document !== 'undefined' ? document : null);
      if (!doc) {
        span.dataset.editing = '';
        return;
      }

      const spec = (span.id && Object.prototype.hasOwnProperty.call(specialScales, span.id))
        ? specialScales[span.id]
        : { scale: 1 };
      const scale = spec.scale;
      const min = (slider && slider.min !== '') ? Number(slider.min) : -Infinity;
      const max = (slider && slider.max !== '') ? Number(slider.max) : Infinity;

      let initialVal;
      if (ov) {
        initialVal = ov.getValue();
      } else {
        const sliderVal = Number(slider.value);
        initialVal = Number.isFinite(sliderVal)
          ? (scale < 1 ? Number((sliderVal * scale).toFixed(2)) : Math.round(sliderVal * scale))
          : parseFloat(span.textContent) || 0;
      }

      const input = doc.createElement('input');
      input.type = 'text';
      input.inputMode = 'decimal';
      input.className = 'slider-val-input';
      input.value = String(initialVal);
      if (span.offsetWidth) {
        input.style.width = Math.max(span.offsetWidth + 8, 42) + 'px';
      }
      input.setAttribute(
        'aria-label',
        (ov && ov.ariaLabel) || (slider && typeof slider.getAttribute === 'function' && slider.getAttribute('aria-label')) || '数値を入力'
      );

      let finished = false;
      const cleanup = () => {
        span.style.display = '';
        span.dataset.editing = '';
        if (input.parentNode && typeof input.parentNode.removeChild === 'function') {
          input.parentNode.removeChild(input);
        }
      };

      const finish = (commit) => {
        if (finished) return;
        finished = true;
        if (commit) {
          const trimmed = String(input.value ?? '').trim();
          const numMatch = trimmed.match(/^([+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)(?:\s*(?:%|px|x))?$/i);
          const parsed = numMatch ? Number(numMatch[1]) : NaN;
          if (Number.isFinite(parsed)) {
            if (ov) {
              const v = clamp(ov.round ? ov.round(parsed) : parsed, ov.min, ov.max);
              ov.apply(v);
              if (typeof onCommit === 'function') onCommit(span, v);
            } else {
              let nextSlider = clamp(parsed / scale, min, max);
              const rawStep = slider.step != null ? String(slider.step).trim() : '';
              if (rawStep.toLowerCase() !== 'any') {
                const sStep = rawStep !== '' ? Number(rawStep) : 1;
                if (Number.isFinite(sStep) && sStep > 0) {
                  const base = Number.isFinite(min) ? min : 0;
                  nextSlider = base + Math.round((nextSlider - base) / sStep) * sStep;
                  nextSlider = clamp(nextSlider, min, max);
                  const dec = Math.max(
                    countStepDecimals(sStep),
                    Number.isFinite(min) ? countStepDecimals(min) : 0
                  );
                  nextSlider = clamp(Number(nextSlider.toFixed(dec)), min, max);
                }
              }
              slider.value = String(nextSlider);
              if (typeof slider.dispatchEvent === 'function' && typeof Event !== 'undefined') {
                slider.dispatchEvent(new Event('input', { bubbles: true }));
                slider.dispatchEvent(new Event('change', { bubbles: true }));
              }
              if (typeof onCommit === 'function') onCommit(span, nextSlider);
            }
          }
        }
        cleanup();
      };

      const stopEv = (ev) => {
        if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
      };
      input.addEventListener('pointerdown', stopEv);
      input.addEventListener('mousedown', stopEv);
      input.addEventListener('click', stopEv);
      input.addEventListener('keydown', (ev) => {
        stopEv(ev);
        if (ev.key === 'Enter') {
          if (typeof ev.preventDefault === 'function') ev.preventDefault();
          finish(true);
        } else if (ev.key === 'Escape') {
          if (typeof ev.preventDefault === 'function') ev.preventDefault();
          finish(false);
        }
      });
      input.addEventListener('blur', () => finish(true));

      span.style.display = 'none';
      span.insertAdjacentElement('afterend', input);
      if (typeof input.focus === 'function') input.focus();
      if (typeof input.select === 'function') input.select();
    };

    const stopEv = (ev) => {
      if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
    };
    span.addEventListener('pointerdown', stopEv);
    span.addEventListener('mousedown', stopEv);
    span.addEventListener('click', startEdit);
    span.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        startEdit(e);
      } else {
        stopEv(e);
      }
    });
  });
}

/**
 * 2タブ切り替えUI（activeクラス・aria-selected・表示切替）を共通化する。
 */
export function bindTabPair({
  tabA,
  tabB,
  paneA,
  paneB,
  keyA = 'a',
  keyB = 'b',
  displayMode = 'hidden',
  flexDisplay = 'flex',
  onChange = null,
}) {
  const setTab = (which) => {
    const isA = which !== keyB;
    if (tabA) {
      tabA.classList.toggle('active', isA);
      tabA.setAttribute('aria-selected', String(isA));
    }
    if (tabB) {
      tabB.classList.toggle('active', !isA);
      tabB.setAttribute('aria-selected', String(!isA));
    }
    if (displayMode === 'display') {
      if (paneA) paneA.style.display = isA ? flexDisplay : 'none';
      if (paneB) paneB.style.display = isA ? 'none' : flexDisplay;
    } else {
      if (paneA) paneA.hidden = !isA;
      if (paneB) paneB.hidden = isA;
    }
    if (typeof onChange === 'function') onChange(isA ? keyA : keyB);
  };
  if (tabA) tabA.onclick = () => setTab(keyA);
  if (tabB) tabB.onclick = () => setTab(keyB);
  return setTab;
}

/**
 * モーダルのバックドロップクリック・Escapeキー・閉じるボタンを統一管理する。
 */
const modalCloseDisposeMap = new WeakMap();

export function bindModalClose({ modal, closeButtons = [], onClose = null, doc = (typeof document !== 'undefined' ? document : null) }) {
  if (!modal) return { open: () => {}, close: () => {}, dispose: () => {} };
  const prevDispose = modalCloseDisposeMap.get(modal);
  if (typeof prevDispose === 'function') prevDispose();

  let escBound = false;
  const removeEsc = () => {
    if (escBound && doc && typeof doc.removeEventListener === 'function') {
      doc.removeEventListener('keydown', onEsc);
      escBound = false;
    }
  };
  const onEsc = (ev) => {
    if (!ev || ev.key !== 'Escape') return;
    if (ev.defaultPrevented || ev.isComposing) return;
    const target = ev.target;
    if (target) {
      const tag = typeof target.tagName === 'string' ? target.tagName.toUpperCase() : '';
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable) return;
    }
    close();
  };
  const close = () => {
    const wasHidden = modal.hidden === true;
    modal.hidden = true;
    removeEsc();
    if (!wasHidden && typeof onClose === 'function') onClose();
  };
  const open = () => {
    modal.hidden = false;
    if (!escBound && doc && typeof doc.addEventListener === 'function') {
      doc.addEventListener('keydown', onEsc);
      escBound = true;
    }
  };
  const onBackdropClick = (ev) => {
    if (ev && ev.target === modal) close();
  };
  const dispose = () => {
    removeEsc();
    if (modal.onclick === onBackdropClick) modal.onclick = null;
    closeButtons.forEach((btn) => {
      if (btn && btn.onclick === close) btn.onclick = null;
    });
    if (modalCloseDisposeMap.get(modal) === dispose) {
      modalCloseDisposeMap.delete(modal);
    }
  };
  modal.onclick = onBackdropClick;
  closeButtons.forEach((btn) => {
    if (btn) btn.onclick = close;
  });
  modalCloseDisposeMap.set(modal, dispose);
  return { open, close, dispose };
}

/**
 * インライン名前編集入力を生成する（常に stopPropagation し、親ショートカット誤爆を防ぐ）。
 */
export function bindInlineRename({
  container,
  replaceEl = null,
  initialValue = '',
  className = '',
  maxLength = 20,
  onCommit = null,
  onDone = null,
}) {
  if (!container) return null;
  const doc = container.ownerDocument || (typeof document !== 'undefined' ? document : null);
  if (!doc) return null;
  const inp = doc.createElement('input');
  inp.type = 'text';
  if (className) inp.className = className;
  if (maxLength > 0) inp.maxLength = maxLength;
  inp.value = String(initialValue ?? '');

  let finished = false;
  const finish = (commit) => {
    if (finished) return;
    finished = true;
    if (commit && typeof onCommit === 'function') {
      const limit = maxLength > 0 ? maxLength : 200;
      const next = String(inp.value || '').trim().slice(0, limit);
      onCommit(next);
    }
    if (typeof onDone === 'function') onDone();
  };

  const stopEv = (ev) => {
    if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
  };
  inp.addEventListener('pointerdown', stopEv);
  inp.addEventListener('mousedown', stopEv);
  inp.addEventListener('click', stopEv);
  inp.addEventListener('keydown', (ev) => {
    stopEv(ev);
    if (ev.key === 'Enter') {
      if (typeof ev.preventDefault === 'function') ev.preventDefault();
      finish(true);
    } else if (ev.key === 'Escape') {
      if (typeof ev.preventDefault === 'function') ev.preventDefault();
      finish(false);
    }
  });
  inp.addEventListener('blur', () => finish(true));

  if (replaceEl && typeof container.replaceChild === 'function') {
    container.replaceChild(inp, replaceEl);
  } else {
    container.innerHTML = '';
    container.appendChild(inp);
  }
  if (typeof inp.focus === 'function') inp.focus();
  if (typeof inp.select === 'function') inp.select();
  return inp;
}

/**
 * 複数の要素 ID の表示/非表示を一括で切り替える。
 */
export function syncElementsDisplay(ids, visible, hiddenValue = 'none', visibleValue = '') {
  ids.forEach((id) => {
    const node = document.getElementById(id);
    if (node) node.style.display = visible ? visibleValue : hiddenValue;
  });
}

/**
 * URL または Blob をファイル名付きでダウンロードする。
 */
export function downloadUrl(url, filename, { revokeAfterMs = 0 } = {}) {
  const a = document.createElement('a');
  a.download = filename;
  a.href = url;
  a.click();
  if (revokeAfterMs > 0) {
    setTimeout(() => URL.revokeObjectURL(url), revokeAfterMs);
  }
}

export function downloadBlob(blob, filename, revokeAfterMs = 1000) {
  const url = URL.createObjectURL(blob);
  downloadUrl(url, filename, { revokeAfterMs });
}

/**
 * スライダー input と数値表示ラベルをまとめて同期する。
 */
export function syncSlider(inputEl, valEl, value, { scale = 100, min = null, max = null, format = null } = {}) {
  const scaled = Math.round(value * scale);
  const clamped = (min != null || max != null)
    ? Math.max(min != null ? min : -Infinity, Math.min(max != null ? max : Infinity, scaled))
    : scaled;
  if (inputEl) inputEl.value = String(clamped);
  if (valEl) valEl.textContent = format ? format(value, clamped) : `${scaled}%`;
  return clamped;
}
