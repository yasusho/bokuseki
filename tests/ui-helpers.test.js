import test from 'node:test';
import assert from 'node:assert/strict';
import {
  setActiveByDataAttr,
  bindButtonGroup,
  bindEditableSliderValues,
  bindInlineRename,
  bindTabPair,
  bindModalClose,
} from '../js/ui-helpers.js';

function createMockElement(tag = 'div', { id = '', dataset = {}, attrs = {}, parent = null } = {}) {
  const classes = new Set();
  const listeners = new Map();
  const attrMap = new Map(Object.entries(attrs));
  const children = [];
  const el = {
    tagName: tag.toUpperCase(),
    id,
    dataset: { ...dataset },
    style: {},
    value: '',
    textContent: '',
    title: '',
    hidden: false,
    offsetWidth: 36,
    parentElement: parent,
    parentNode: parent,
    children,
    ownerDocument: null,
    classList: {
      add: (...names) => names.forEach((n) => classes.add(n)),
      remove: (...names) => names.forEach((n) => classes.delete(n)),
      toggle: (name, force) => {
        if (force === undefined) {
          if (classes.has(name)) classes.delete(name);
          else classes.add(name);
        } else if (force) classes.add(name);
        else classes.delete(name);
      },
      contains: (name) => classes.has(name),
    },
    setAttribute: (k, v) => attrMap.set(k, String(v)),
    getAttribute: (k) => (attrMap.has(k) ? attrMap.get(k) : null),
    addEventListener: (type, fn) => {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    removeEventListener: (type, fn) => {
      const list = listeners.get(type);
      if (!list) return;
      const idx = list.indexOf(fn);
      if (idx >= 0) list.splice(idx, 1);
    },
    listenerCount: (type) => (listeners.get(type) || []).length,
    dispatch: (type, eventObj = {}) => {
      const list = (listeners.get(type) || []).slice();
      list.forEach((fn) => fn(eventObj));
    },
    dispatchEvent: (ev) => {
      const list = (listeners.get(ev.type) || []).slice();
      list.forEach((fn) => fn(ev));
      return true;
    },
    click: () => el.dispatch('click', { preventDefault() {}, stopPropagation() {} }),
    focus: () => {},
    select: () => {},
    appendChild: (child) => {
      child.parentNode = el;
      child.parentElement = el;
      children.push(child);
      return child;
    },
    replaceChild: (next, prev) => {
      const idx = children.indexOf(prev);
      if (idx >= 0) children[idx] = next;
      else children.push(next);
      next.parentNode = el;
      next.parentElement = el;
      prev.parentNode = null;
      return prev;
    },
    removeChild: (child) => {
      const idx = children.indexOf(child);
      if (idx >= 0) children.splice(idx, 1);
      child.parentNode = null;
      child.parentElement = null;
      return child;
    },
    insertAdjacentElement: (_pos, node) => {
      if (el.parentElement) el.parentElement.appendChild(node);
      else node.parentNode = el;
      return node;
    },
    querySelector: () => null,
    querySelectorAll: () => [],
  };
  return el;
}

function createMockDoc() {
  const listeners = new Map();
  const doc = {
    createElement: (tag) => {
      const node = createMockElement(tag);
      node.ownerDocument = doc;
      return node;
    },
    addEventListener: (type, fn) => {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    removeEventListener: (type, fn) => {
      const list = listeners.get(type);
      if (!list) return;
      const idx = list.indexOf(fn);
      if (idx >= 0) list.splice(idx, 1);
    },
    dispatch: (type, ev = {}) => {
      (listeners.get(type) || []).slice().forEach((fn) => fn(ev));
    },
    listenerCount: (type) => (listeners.get(type) || []).length,
  };
  return doc;
}

test('setActiveByDataAttr matches string and numeric values with tolerance', () => {
  const b1 = createMockElement('button', { dataset: { sheen: '0.20' } });
  const b2 = createMockElement('button', { dataset: { sheen: '0.60' } });
  setActiveByDataAttr([b1, b2], 'sheen', 0.6, 0.005);
  assert.equal(b1.classList.contains('active'), false);
  assert.equal(b2.classList.contains('active'), true);

  const m1 = createMockElement('button', { dataset: { mode: 'ink' } });
  const m2 = createMockElement('button', { dataset: { mode: 'water' } });
  setActiveByDataAttr([m1, m2], 'mode', 'water');
  assert.equal(m1.classList.contains('active'), false);
  assert.equal(m2.classList.contains('active'), true);
});

test('setActiveByDataAttr supports nearest mode, valueMap, and active=false clearing', () => {
  const s1 = createMockElement('button', { dataset: { sheen: '0.00' } });
  const s2 = createMockElement('button', { dataset: { sheen: '0.40' } });
  const s3 = createMockElement('button', { dataset: { sheen: '1.00' } });
  setActiveByDataAttr([s1, s2, s3], 'sheen', 0.52, 0.001, { mode: 'nearest' });
  assert.equal(s1.classList.contains('active'), false);
  assert.equal(s2.classList.contains('active'), true);
  assert.equal(s3.classList.contains('active'), false);

  const c1 = createMockElement('button', { dataset: { curve: 'langhao' } });
  const c2 = createMockElement('button', { dataset: { curve: 'jianhao' } });
  const c3 = createMockElement('button', { dataset: { curve: 'yanghao' } });
  const map = { langhao: 0, jianhao: 0.5, yanghao: 1 };
  setActiveByDataAttr([c1, c2, c3], 'curve', 0.55, 0.081, { valueMap: map });
  assert.equal(c2.classList.contains('active'), true);
  assert.equal(c1.classList.contains('active'), false);

  setActiveByDataAttr([c1, c2, c3], 'curve', 0.55, 0.081, { valueMap: map, active: false });
  assert.equal(c2.classList.contains('active'), false);
});

test('bindButtonGroup parses value, calls onSelect, and syncs active class', () => {
  const b1 = createMockElement('button', { dataset: { water: '0.20' } });
  const b2 = createMockElement('button', { dataset: { water: '0.80' } });
  let selected = null;
  const { sync } = bindButtonGroup({
    buttons: [b1, b2],
    attr: 'water',
    parse: parseFloat,
    onSelect: (v) => { selected = v; },
  });

  b2.click();
  assert.equal(selected, 0.8);
  assert.equal(b1.classList.contains('active'), false);
  assert.equal(b2.classList.contains('active'), true);

  sync(0.2);
  assert.equal(b1.classList.contains('active'), true);
  assert.equal(b2.classList.contains('active'), false);

  const n1 = createMockElement('button', { dataset: { sheen: '0.0' } });
  const n2 = createMockElement('button', { dataset: { sheen: '0.6' } });
  const nearest = bindButtonGroup({ buttons: [n1, n2], attr: 'sheen', parse: parseFloat, mode: 'nearest' });
  nearest.sync(0.55);
  assert.equal(n1.classList.contains('active'), false);
  assert.equal(n2.classList.contains('active'), true);
});

test('bindEditableSliderValues supports extended override bounds, single-init guard, and stopPropagation', () => {
  const doc = createMockDoc();
  const makeSpan = (id) => {
    const parent = createMockElement('div');
    const slider = createMockElement('input', { attrs: { type: 'range' }, parent });
    slider.min = '0';
    slider.max = '100';
    slider.step = '1';
    slider.value = '50';
    parent.querySelector = () => slider;
    const span = createMockElement('span', { id, parent });
    span.ownerDocument = doc;
    parent.appendChild(span);
    return { parent, slider, span };
  };

  const water = makeSpan('waterAmountVal');
  const ink = makeSpan('inkDensityVal');
  const size = makeSpan('sizePopVal');
  const spans = [water.span, ink.span, size.span];
  const root = { querySelectorAll: () => spans };

  let waterApplied = null;
  let inkApplied = null;
  let sizeApplied = null;
  let committed = [];
  const opts = {
    root,
    overrides: {
      waterAmountVal: { getValue: () => 40, min: 0, max: 300, round: Math.round, apply: (v) => { waterApplied = v; } },
      inkDensityVal: { getValue: () => 80, min: 1, max: 100, round: Math.round, apply: (v) => { inkApplied = v; } },
      sizePopVal: { getValue: () => 30, min: 1, max: 500, round: Math.round, apply: (v) => { sizeApplied = v; } },
    },
    onCommit: (span, val) => committed.push([span.id, val]),
  };

  bindEditableSliderValues(opts);
  bindEditableSliderValues(opts); // second bind must be ignored by dataset.editableInit guard

  assert.equal(water.span.dataset.editableInit, '1');
  assert.equal(water.span.getAttribute('role'), 'button');
  assert.equal(water.span.tabIndex, 0);
  assert.equal(water.span.listenerCount('click'), 1);

  let stopped = 0;
  water.span.dispatch('click', { preventDefault() {}, stopPropagation() { stopped++; } });
  assert.equal(stopped, 1);
  const wInp = water.parent.children.find((c) => c.tagName === 'INPUT');
  assert.ok(wInp);
  assert.equal(wInp.inputMode, 'decimal');
  wInp.value = '250%';
  let keyStopped = 0;
  wInp.dispatch('keydown', { key: 'Enter', preventDefault() {}, stopPropagation() { keyStopped++; } });
  assert.equal(keyStopped, 1);
  assert.equal(waterApplied, 250);
  assert.equal(water.span.dataset.editing, '');

  // Out-of-range clamp on ink (min 1) and size (max 500)
  ink.span.dispatch('click', { preventDefault() {}, stopPropagation() {} });
  const iInp = ink.parent.children.find((c) => c.tagName === 'INPUT');
  iInp.value = '0';
  iInp.dispatch('keydown', { key: 'Enter', preventDefault() {}, stopPropagation() {} });
  assert.equal(inkApplied, 1);

  size.span.dispatch('click', { preventDefault() {}, stopPropagation() {} });
  const sInp = size.parent.children.find((c) => c.tagName === 'INPUT');
  sInp.value = '999px';
  sInp.dispatch('keydown', { key: 'Enter', preventDefault() {}, stopPropagation() {} });
  assert.equal(sizeApplied, 500);

  // Escape cancels without applying
  waterApplied = null;
  water.span.dispatch('click', { preventDefault() {}, stopPropagation() {} });
  const escInp = water.parent.children.find((c) => c.tagName === 'INPUT');
  escInp.value = '123';
  escInp.dispatch('keydown', { key: 'Escape', preventDefault() {}, stopPropagation() {} });
  assert.equal(waterApplied, null);

  assert.deepEqual(committed, [
    ['waterAmountVal', 250],
    ['inkDensityVal', 1],
    ['sizePopVal', 500],
  ]);
});

test('bindEditableSliderValues scales, clamps, snaps, and dispatches input/change for standard sliders', () => {
  const doc = createMockDoc();
  const parent = createMockElement('div');
  const slider = createMockElement('input', { attrs: { type: 'range' }, parent });
  slider.min = '0';
  slider.max = '3';
  slider.step = '0.05';
  slider.value = '0.9';
  const dispatched = [];
  slider.dispatchEvent = (ev) => {
    dispatched.push([ev.type, ev.bubbles, slider.value]);
    return true;
  };
  parent.querySelector = () => slider;
  const span = createMockElement('span', { id: 'paperBleedVal', parent });
  span.ownerDocument = doc;
  parent.appendChild(span);

  bindEditableSliderValues({
    root: { querySelectorAll: () => [span] },
    specialScales: { paperBleedVal: { scale: 100 } },
  });

  span.dispatch('click', { preventDefault() {}, stopPropagation() {} });
  const inp = parent.children.find((c) => c.tagName === 'INPUT');
  assert.equal(inp.value, '90');
  inp.value = '133'; // -> 1.33 snapped to 0.05 => 1.35
  inp.dispatch('keydown', { key: 'Enter', preventDefault() {}, stopPropagation() {} });

  assert.deepEqual(dispatched, [
    ['input', true, '1.35'],
    ['change', true, '1.35'],
  ]);
});

test('bindEditableSliderValues handles min-relative snapping, step="any", scientific steps/input, and rejects invalid strings', () => {
  const doc = createMockDoc();
  const makeField = (id, { min, max, step, value }) => {
    const parent = createMockElement('div');
    const slider = createMockElement('input', { attrs: { type: 'range' }, parent });
    slider.min = min;
    slider.max = max;
    slider.step = step;
    slider.value = value;
    parent.querySelector = () => slider;
    const span = createMockElement('span', { id, parent });
    span.ownerDocument = doc;
    parent.appendChild(span);
    return { parent, slider, span };
  };

  const minStep = makeField('minStepVal', { min: '6', max: '160', step: '5', value: '6' });
  const anyStep = makeField('anyStepVal', { min: '0', max: '10', step: 'any', value: '1' });
  const sciStep = makeField('sciStepVal', { min: '0', max: '1', step: '1e-7', value: '0' });
  const water = makeField('waterAmountVal', { min: '0', max: '100', step: '1', value: '40' });
  const applied = [];

  bindEditableSliderValues({
    root: { querySelectorAll: () => [minStep.span, anyStep.span, sciStep.span, water.span] },
    overrides: {
      waterAmountVal: { getValue: () => 40, min: 0, max: 300, round: Math.round, apply: (v) => applied.push(v) },
    },
  });

  const commit = (field, raw) => {
    field.span.dispatch('click', { preventDefault() {}, stopPropagation() {} });
    const inp = field.parent.children.find((c) => c.tagName === 'INPUT');
    inp.value = raw;
    inp.dispatch('keydown', { key: 'Enter', preventDefault() {}, stopPropagation() {} });
  };

  commit(minStep, '7');
  assert.ok(Number(minStep.slider.value) >= 6);
  assert.equal(minStep.slider.value, '6');

  commit(anyStep, '2.37');
  assert.equal(anyStep.slider.value, '2.37');

  commit(sciStep, '0.1234567');
  assert.equal(sciStep.slider.value, '0.1234567');

  commit(water, '1e2');
  assert.deepEqual(applied, [100]);

  commit(water, '1.5.2');
  assert.deepEqual(applied, [100]);
});

test('bindInlineRename stops keydown propagation, commits once on Enter/blur, and cancels on Escape', () => {
  const doc = createMockDoc();
  const container = createMockElement('div');
  container.ownerDocument = doc;
  const label = createMockElement('span');
  container.appendChild(label);

  let committed = [];
  let doneCount = 0;
  const inp = bindInlineRename({
    container,
    replaceEl: label,
    initialValue: '旧名',
    className: 'env-slot-name-input',
    maxLength: 8,
    onCommit: (v) => committed.push(v),
    onDone: () => { doneCount++; },
  });

  let stopped = 0;
  inp.value = '  新しい筆の名前超過  ';
  inp.dispatch('keydown', { key: 'Enter', preventDefault() {}, stopPropagation() { stopped++; } });
  inp.dispatch('blur', {}); // must not double-commit
  assert.equal(stopped, 1);
  assert.deepEqual(committed, ['新しい筆の名前超過'.slice(0, 8)]);
  assert.equal(doneCount, 1);

  const inp2 = bindInlineRename({
    container,
    initialValue: '元',
    onCommit: (v) => committed.push(v),
    onDone: () => { doneCount++; },
  });
  let escStopped = 0;
  inp2.value = '変更';
  inp2.dispatch('keydown', { key: 'Escape', preventDefault() {}, stopPropagation() { escStopped++; } });
  inp2.dispatch('blur', {});
  assert.equal(escStopped, 1);
  assert.equal(committed.length, 1);
  assert.equal(doneCount, 2);

  let negMaxCommitted = null;
  const inp3 = bindInlineRename({
    container,
    initialValue: 'abc',
    maxLength: -1,
    onCommit: (v) => { negMaxCommitted = v; },
  });
  inp3.value = 'abcdef';
  inp3.dispatch('keydown', { key: 'Enter', preventDefault() {}, stopPropagation() {} });
  assert.equal(negMaxCommitted, 'abcdef');
});

test('bindTabPair toggles active, aria-selected, and pane visibility in both hidden and display modes', () => {
  const tabA = createMockElement('button');
  const tabB = createMockElement('button');
  const paneA = createMockElement('div');
  const paneB = createMockElement('div');
  const setHiddenTab = bindTabPair({ tabA, tabB, paneA, paneB, keyA: 'guide', keyB: 'version', displayMode: 'hidden' });
  setHiddenTab('version');
  assert.equal(tabA.classList.contains('active'), false);
  assert.equal(tabB.classList.contains('active'), true);
  assert.equal(tabA.getAttribute('aria-selected'), 'false');
  assert.equal(tabB.getAttribute('aria-selected'), 'true');
  assert.equal(paneA.hidden, true);
  assert.equal(paneB.hidden, false);

  const pA = createMockElement('div');
  const pB = createMockElement('div');
  const setDisplayTab = bindTabPair({ tabA, tabB, paneA: pA, paneB: pB, keyA: 'tex', keyB: 'page', displayMode: 'display', flexDisplay: 'flex' });
  setDisplayTab('tex');
  assert.equal(pA.style.display, 'flex');
  assert.equal(pB.style.display, 'none');
});

test('bindModalClose handles open/close, Escape listener cleanup, backdrop click, and close button', () => {
  const doc = createMockDoc();
  const modal = createMockElement('div');
  modal.hidden = true;
  const closeBtn = createMockElement('button');
  let closeCalls = 0;
  const ctrl = bindModalClose({ modal, closeButtons: [closeBtn], onClose: () => { closeCalls++; }, doc });

  ctrl.open();
  ctrl.open(); // idempotent listener registration
  assert.equal(modal.hidden, false);
  assert.equal(doc.listenerCount('keydown'), 1);

  doc.dispatch('keydown', { key: 'Escape' });
  assert.equal(modal.hidden, true);
  assert.equal(doc.listenerCount('keydown'), 0);
  assert.equal(closeCalls, 1);

  ctrl.open();
  modal.onclick({ target: createMockElement('div') }); // inner click does not close
  assert.equal(modal.hidden, false);
  modal.onclick({ target: modal }); // backdrop click closes
  assert.equal(modal.hidden, true);
  assert.equal(closeCalls, 2);

  ctrl.open();
  closeBtn.onclick();
  assert.equal(modal.hidden, true);
  assert.equal(closeCalls, 3);
});

test('bindModalClose guards Escape inside inputs/IME/defaultPrevented, avoids double onClose, and prevents re-bind leaks', () => {
  const doc = createMockDoc();
  const modal = createMockElement('div');
  modal.hidden = true;
  let closeCalls = 0;
  const ctrl1 = bindModalClose({ modal, onClose: () => { closeCalls++; }, doc });
  ctrl1.open();

  doc.dispatch('keydown', { key: 'Escape', target: { tagName: 'INPUT' } });
  doc.dispatch('keydown', { key: 'Escape', target: { tagName: 'TEXTAREA' } });
  doc.dispatch('keydown', { key: 'Escape', target: { tagName: 'SELECT' } });
  doc.dispatch('keydown', { key: 'Escape', target: { tagName: 'DIV', isContentEditable: true } });
  doc.dispatch('keydown', { key: 'Escape', isComposing: true });
  doc.dispatch('keydown', { key: 'Escape', defaultPrevented: true });
  assert.equal(modal.hidden, false);
  assert.equal(closeCalls, 0);

  // Re-binding on the same modal must dispose the previous keydown listener
  const ctrl2 = bindModalClose({ modal, onClose: () => { closeCalls++; }, doc });
  ctrl2.open();
  assert.equal(doc.listenerCount('keydown'), 1);

  ctrl2.close();
  ctrl2.close();
  assert.equal(modal.hidden, true);
  assert.equal(doc.listenerCount('keydown'), 0);
  assert.equal(closeCalls, 1);
});
