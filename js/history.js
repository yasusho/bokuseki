// 履歴スタック（Undo / Redo / maxHistory / メモリ解放）の純粋な管理モジュール

export function createHistoryController({
  getHistory,
  getRedoStack,
  getMaxHistory,
  releaseEntry,
  captureLayerSnapshot,
  captureFullSnapshot,
  applyEntry,
  beforeRestore,
  onChange,
}) {
  function pushHistory(full = false) {
    const history = getHistory();
    const redoStack = getRedoStack();
    const maxHistory = getMaxHistory();
    const entry = full ? captureFullSnapshot() : (captureLayerSnapshot() || captureFullSnapshot());
    history.push(entry);
    while (history.length > maxHistory) {
      releaseEntry(history.shift());
    }
    for (let i = 0; i < redoStack.length; i++) {
      releaseEntry(redoStack[i]);
    }
    redoStack.length = 0;
    if (typeof onChange === 'function') onChange('push');
  }

  function undo() {
    if (typeof beforeRestore === 'function') beforeRestore();
    const history = getHistory();
    const redoStack = getRedoStack();
    if (!history.length) return false;
    const entry = history.pop();
    const inv = applyEntry(entry);
    if (inv) redoStack.push(inv);
    if (typeof onChange === 'function') onChange('undo');
    return true;
  }

  function redo() {
    if (typeof beforeRestore === 'function') beforeRestore();
    const history = getHistory();
    const redoStack = getRedoStack();
    if (!redoStack.length) return false;
    const entry = redoStack.pop();
    const inv = applyEntry(entry);
    if (inv) history.push(inv);
    if (typeof onChange === 'function') onChange('redo');
    return true;
  }

  return { pushHistory, undo, redo };
}
