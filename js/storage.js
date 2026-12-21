// ワークスペース自動保存（IndexedDB）とURL共有コーデック
  const IDB_NAME = 'bokuseki_db_v1';
  const IDB_STORE = 'workspace';
  const IDB_KEY = 'current';
  const LEGACY_LS_KEY = 'bokuseki_autosave_v1';

  const openWorkspaceDB = () => new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') { resolve(null); return; }
    try {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) db.createObjectStore(IDB_STORE);
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch (_) { resolve(null); }
  });

  const idbPutWorkspace = async (payload) => {
    const db = await openWorkspaceDB();
    if (!db) return false;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(IDB_STORE, 'readwrite');
        tx.objectStore(IDB_STORE).put(payload, IDB_KEY);
        tx.oncomplete = () => { db.close(); resolve(true); };
        tx.onerror = () => { db.close(); resolve(false); };
      } catch (_) { db.close(); resolve(false); }
    });
  };

  const idbGetWorkspace = async () => {
    const db = await openWorkspaceDB();
    if (!db) return null;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(IDB_STORE, 'readonly');
        const req = tx.objectStore(IDB_STORE).get(IDB_KEY);
        req.onsuccess = () => { db.close(); resolve(req.result || null); };
        req.onerror = () => { db.close(); resolve(null); };
      } catch (_) { db.close(); resolve(null); }
    });
  };

  const idbClearWorkspace = async () => {
    try { localStorage.removeItem(LEGACY_LS_KEY); } catch (_) {}
    const db = await openWorkspaceDB();
    if (!db) return;
    await new Promise((resolve) => {
      try {
        const tx = db.transaction(IDB_STORE, 'readwrite');
        tx.objectStore(IDB_STORE).delete(IDB_KEY);
        tx.oncomplete = () => { db.close(); resolve(); };
        tx.onerror = () => { db.close(); resolve(); };
      } catch (_) { db.close(); resolve(); }
    });
  };

  function encodeBase64Url(str) {
    const bytes = new TextEncoder().encode(str);
    let bin = '';
    for (let k = 0; k < bytes.length; k++) bin += String.fromCharCode(bytes[k]);
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function decodeBase64Url(b64) {
    const norm = b64.replace(/-/g, '+').replace(/_/g, '/');
    const pad = norm.length % 4 === 0 ? '' : '='.repeat(4 - (norm.length % 4));
    const bin = atob(norm + pad);
    const bytes = new Uint8Array(bin.length);
    for (let k = 0; k < bin.length; k++) bytes[k] = bin.charCodeAt(k);
    return new TextDecoder().decode(bytes);
  }

  function encodeBrushHash(payload) {
    return '#brush=' + encodeBase64Url(JSON.stringify(payload));
  }

  function decodeBrushHash(hash) {
    if (!hash || !hash.startsWith('#brush=')) return null;
    return JSON.parse(decodeBase64Url(hash.slice(7)));
  }

  function encodePaletteHash(payload) {
    return '#palette=' + encodeBase64Url(JSON.stringify(payload));
  }

  function decodePaletteHash(hash) {
    if (!hash || !hash.startsWith('#palette=')) return null;
    return JSON.parse(decodeBase64Url(hash.slice(9)));
  }

export { LEGACY_LS_KEY, openWorkspaceDB, idbPutWorkspace, idbGetWorkspace, idbClearWorkspace, encodeBase64Url, decodeBase64Url, encodeBrushHash, decodeBrushHash, encodePaletteHash, decodePaletteHash };
