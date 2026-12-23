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
