// レイヤーの判定・命名・検索の純粋関数群

export function isAutoLayerName(name, colors = [], defaultColors = []) {
  if (!name) return true;
  if (/^紙層 \d+$/.test(name) || /^レイヤー \d+$/.test(name) || /^墨層 \d+$/.test(name) || /^自由色( \d+)?$/.test(name)) {
    return true;
  }
  const matchesList = (list) => Array.isArray(list) && list.some((c) => {
    const n = c && c.name;
    return n && (name === n || name.startsWith(n + ' '));
  });
  return matchesList(colors) || matchesList(defaultColors);
}

export function isLayerEmpty(l) {
  return !!l && !l.isSeal && !l.hasInk && (!l.vectorStrokes || l.vectorStrokes.length === 0);
}

/**
 * レイヤー一覧のドラッグ＆ドロップ並べ替えを配線するファクトリ。
 */
export function createLayerDragReorder({
  getLayers,
  pushHistory,
  renderLayerList,
  compositeDisplay,
  scheduleAutosave,
}) {
  return function bindLayerDragReorder({
    elTarget,
    layer,
    hitSelector,
    draggingClass = 'dragging',
    dropMode = 'midpoint',
    ignoreChildSelector = null,
    touchLongPress = false,
    stopPropagationOnDown = false,
    onClick,
  }) {
    elTarget.onpointerdown = (e) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      if (ignoreChildSelector && e.target.closest(ignoreChildSelector)) return;
      if (stopPropagationOnDown) e.stopPropagation();
      const startX = e.clientX;
      const startY = e.clientY;
      let dragging = false;
      let dropTargetId = null;
      let dropAbove = false;
      let lastOverEl = null;
      const isTouch = touchLongPress && e.pointerType === 'touch';
      let cancelled = false;
      let pressTimer = null;

      const clearLastOver = () => {
        if (!lastOverEl) return;
        lastOverEl.classList.remove('drag-over', 'drag-over-top', 'drag-over-bottom');
        lastOverEl = null;
      };
      const onTouchMove = (ev) => { if (dragging && ev.cancelable) ev.preventDefault(); };
      if (isTouch) {
        // タッチは長押しでドラッグ開始（通常のスワイプはリストのスクロールに使う）
        pressTimer = setTimeout(() => {
          dragging = true;
          elTarget.classList.add(draggingClass);
          if (navigator.vibrate) try { navigator.vibrate(10); } catch (_) {}
        }, 350);
        window.addEventListener('touchmove', onTouchMove, { passive: false });
      }
      const onMove = (ev) => {
        if (isTouch && !dragging) {
          if (Math.hypot(ev.clientX - startX, ev.clientY - startY) > 8) {
            clearTimeout(pressTimer);
            cancelled = true;
          }
          return;
        }
        if (!isTouch && !dragging && Math.hypot(ev.clientX - startX, ev.clientY - startY) > 5) {
          dragging = true;
          elTarget.classList.add(draggingClass);
        }
        if (!dragging) return;
        const hit = document.elementFromPoint(ev.clientX, ev.clientY);
        const overEl = hit && hit.closest ? hit.closest(hitSelector) : null;
        if (overEl && overEl !== elTarget && overEl.dataset.layerId) {
          if (lastOverEl && lastOverEl !== overEl) clearLastOver();
          lastOverEl = overEl;
          dropTargetId = overEl.dataset.layerId;
          if (dropMode === 'midpoint') {
            const rect = overEl.getBoundingClientRect();
            dropAbove = (ev.clientY - rect.top) < rect.height * 0.5;
            overEl.classList.toggle('drag-over-top', dropAbove);
            overEl.classList.toggle('drag-over-bottom', !dropAbove);
          } else {
            overEl.classList.add('drag-over');
          }
        } else {
          clearLastOver();
          dropTargetId = null;
        }
      };
      const onUp = (ev) => {
        clearTimeout(pressTimer);
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onUp);
        if (isTouch) window.removeEventListener('touchmove', onTouchMove);
        elTarget.classList.remove(draggingClass);
        clearLastOver();
        if (ev && ev.type === 'pointercancel' && !dragging) return;
        if (cancelled) return;
        if (dragging && dropTargetId && dropTargetId !== layer.id) {
          const layers = getLayers();
          const fromIdx = layers.findIndex((x) => x.id === layer.id);
          const toIdx = layers.findIndex((x) => x.id === dropTargetId);
          if (fromIdx >= 0 && toIdx >= 0) {
            let insertAt = toIdx;
            if (dropMode === 'midpoint') {
              insertAt = dropAbove ? toIdx + 1 : toIdx;
              if (fromIdx < insertAt) insertAt -= 1;
            }
            if (insertAt !== fromIdx) {
              pushHistory(true);
              const [moved] = layers.splice(fromIdx, 1);
              layers.splice(insertAt, 0, moved);
              renderLayerList();
              compositeDisplay(false);
              if (typeof scheduleAutosave === 'function') scheduleAutosave();
            }
          }
        } else if (!dragging && typeof onClick === 'function') {
          onClick(isTouch);
        }
      };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onUp);
    };
  };
}
