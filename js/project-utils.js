// プロジェクト管理の純粋ヘルパー（メタデータ永続化・日付/タイトル整形・ファイル書き出し）
import { readStorageJSON, writeStorageJSON } from './utils.js';
import { downloadBlob } from './ui-helpers.js';

export const ACTIVE_PROJECT_LS_KEY = 'bokuseki_active_project_v1';

export function loadActiveProjectMeta(storage = undefined) {
  const parsed = readStorageJSON(ACTIVE_PROJECT_LS_KEY, null, storage);
  if (parsed && typeof parsed.id === 'string' && parsed.id) {
    return { id: parsed.id, title: String(parsed.title || '') };
  }
  return null;
}

export function saveActiveProjectMeta(id, title = '', storage = undefined) {
  if (id) {
    const meta = { id, title: String(title || '').trim() };
    writeStorageJSON(ACTIVE_PROJECT_LS_KEY, meta, storage);
    return meta;
  }
  writeStorageJSON(ACTIVE_PROJECT_LS_KEY, null, storage);
  return null;
}

export function formatProjectDate(ts) {
  if (!Number.isFinite(ts)) return '';
  const d = new Date(ts);
  if (!Number.isFinite(d.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}/${pad(d.getMonth() + 1)}/${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function makeDefaultProjectTitle(t, now = Date.now()) {
  const d = new Date(now);
  const pad = (n) => String(n).padStart(2, '0');
  const label = (typeof t === 'function' ? t('projectUntitled') : '') || '無題';
  return `${label} ${d.getMonth() + 1}/${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function downloadProjectFile(projectObj, serializeProjectFile, sanitizeProjectFilename) {
  const json = serializeProjectFile(projectObj);
  const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
  downloadBlob(blob, sanitizeProjectFilename(projectObj.title), 1000);
}
