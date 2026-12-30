// ワークスペース自動保存（IndexedDB）・プロジェクト管理・URL共有コーデック
  const IDB_NAME = 'bokuseki_db_v1';
  const IDB_VERSION = 2;
  const IDB_STORE = 'workspace';
  const IDB_PROJECTS_STORE = 'projects';
  const IDB_KEY = 'current';

  const openWorkspaceDB = () => new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') { resolve(null); return; }
    try {
      const req = indexedDB.open(IDB_NAME, IDB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) db.createObjectStore(IDB_STORE);
        if (!db.objectStoreNames.contains(IDB_PROJECTS_STORE)) db.createObjectStore(IDB_PROJECTS_STORE, { keyPath: 'id' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch (_) { resolve(null); }
  });

  const withStore = async (storeName, mode, fn, fallback) => {
    const db = await openWorkspaceDB();
    if (!db) return fallback;
    return new Promise((resolve) => {
      let settled = false;
      const finish = (value) => {
        if (settled) return;
        settled = true;
        try {
          db.close();
        } catch (_) {
        } finally {
          resolve(value);
        }
      };
      try {
        const tx = db.transaction(storeName, mode);
        tx.oncomplete = () => finish(fallback);
        tx.onerror = () => finish(fallback);
        tx.onabort = () => finish(fallback);
        fn(tx.objectStore(storeName), tx, finish);
      } catch (_) {
        finish(fallback);
      }
    });
  };

  const idbPutWorkspace = (payload) => withStore(IDB_STORE, 'readwrite', (store, tx, finish) => {
    tx.oncomplete = () => finish(true);
    store.put(payload, IDB_KEY);
  }, false);

  const idbGetWorkspace = () => withStore(IDB_STORE, 'readonly', (store, _tx, finish) => {
    const req = store.get(IDB_KEY);
    req.onsuccess = () => finish(req.result || null);
    req.onerror = () => finish(null);
  }, null);

  const idbClearWorkspace = async () => {
    await withStore(IDB_STORE, 'readwrite', (store) => {
      store.delete(IDB_KEY);
    }, undefined);
  };

  const idbListProjects = () => withStore(IDB_PROJECTS_STORE, 'readonly', (store, _tx, finish) => {
    const req = store.getAll();
    req.onsuccess = () => {
      const list = Array.isArray(req.result) ? req.result : [];
      const toTs = (p) => {
        const n = p && typeof p.updatedAt !== 'symbol' ? Number(p.updatedAt) : 0;
        return Number.isFinite(n) ? n : 0;
      };
      list.sort((a, b) => toTs(b) - toTs(a));
      finish(list);
    };
    req.onerror = () => finish([]);
  }, []);

  const idbPutProject = async (project) => {
    if (!project || !project.id) return false;
    return withStore(IDB_PROJECTS_STORE, 'readwrite', (store, tx, finish) => {
      tx.oncomplete = () => finish(true);
      store.put(project);
    }, false);
  };

  const idbGetProject = async (id) => {
    if (!id) return null;
    return withStore(IDB_PROJECTS_STORE, 'readonly', (store, _tx, finish) => {
      const req = store.get(id);
      req.onsuccess = () => finish(req.result || null);
      req.onerror = () => finish(null);
    }, null);
  };

  const idbDeleteProject = async (id) => {
    if (!id) return false;
    return withStore(IDB_PROJECTS_STORE, 'readwrite', (store, tx, finish) => {
      tx.oncomplete = () => finish(true);
      store.delete(id);
    }, false);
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

  const PROJECT_FILE_FORMAT = 'bokuseki-project';
  const PROJECT_FILE_VERSION = 1;

  function serializeProjectFile(project) {
    if (!project || !project.workspace) {
      throw new Error('Invalid project payload');
    }
    const now = Date.now();
    return JSON.stringify({
      format: PROJECT_FILE_FORMAT,
      version: PROJECT_FILE_VERSION,
      title: String(project.title || '').trim().slice(0, 80) || 'Untitled',
      createdAt: Number.isFinite(project.createdAt) ? project.createdAt : now,
      updatedAt: Number.isFinite(project.updatedAt) ? project.updatedAt : now,
      thumbnail: typeof project.thumbnail === 'string' ? project.thumbnail : null,
      workspace: project.workspace
    });
  }

  function parseProjectFile(raw) {
    const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (!parsed || typeof parsed !== 'object') {
      throw new Error('Invalid project file');
    }
    if (parsed.format !== PROJECT_FILE_FORMAT) {
      throw new Error('Unsupported project format');
    }
    const ws = parsed.workspace;
    if (!ws || typeof ws !== 'object' || !Array.isArray(ws.layers) || ws.layers.length === 0) {
      throw new Error('Project contains no layers');
    }
    const now = Date.now();
    return {
      title: String(parsed.title || '').trim().slice(0, 80) || 'Untitled',
      createdAt: Number.isFinite(parsed.createdAt) ? parsed.createdAt : now,
      updatedAt: Number.isFinite(parsed.updatedAt) ? parsed.updatedAt : now,
      thumbnail: typeof parsed.thumbnail === 'string' ? parsed.thumbnail : null,
      workspace: ws
    };
  }

  function sanitizeProjectFilename(title) {
    const base = String(title || 'bokuseki-project')
      .trim()
      .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '_')
      .replace(/\s+/g, '_')
      .slice(0, 60) || 'bokuseki-project';
    return `${base}.bokuseki.json`;
  }

export {
  PROJECT_FILE_FORMAT,
  idbPutWorkspace,
  idbGetWorkspace,
  idbClearWorkspace,
  idbListProjects,
  idbPutProject,
  idbGetProject,
  idbDeleteProject,
  encodeBrushHash,
  decodeBrushHash,
  encodePaletteHash,
  decodePaletteHash,
  serializeProjectFile,
  parseProjectFile,
  sanitizeProjectFilename
};
