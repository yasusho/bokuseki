// ワークスペース自動保存（IndexedDB）・プロジェクト管理・URL共有コーデック
  const IDB_NAME = 'bokuseki_db_v1';
  const IDB_VERSION = 2;
  const IDB_STORE = 'workspace';
  const IDB_PROJECTS_STORE = 'projects';
  const IDB_KEY = 'current';
  const LEGACY_LS_KEY = 'bokuseki_autosave_v1';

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

  const idbListProjects = async () => {
    const db = await openWorkspaceDB();
    if (!db) return [];
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(IDB_PROJECTS_STORE, 'readonly');
        const req = tx.objectStore(IDB_PROJECTS_STORE).getAll();
        req.onsuccess = () => {
          db.close();
          const list = Array.isArray(req.result) ? req.result : [];
          list.sort((a, b) => (Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0));
          resolve(list);
        };
        req.onerror = () => { db.close(); resolve([]); };
      } catch (_) { db.close(); resolve([]); }
    });
  };

  const idbPutProject = async (project) => {
    if (!project || !project.id) return false;
    const db = await openWorkspaceDB();
    if (!db) return false;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(IDB_PROJECTS_STORE, 'readwrite');
        tx.objectStore(IDB_PROJECTS_STORE).put(project);
        tx.oncomplete = () => { db.close(); resolve(true); };
        tx.onerror = () => { db.close(); resolve(false); };
      } catch (_) { db.close(); resolve(false); }
    });
  };

  const idbGetProject = async (id) => {
    if (!id) return null;
    const db = await openWorkspaceDB();
    if (!db) return null;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(IDB_PROJECTS_STORE, 'readonly');
        const req = tx.objectStore(IDB_PROJECTS_STORE).get(id);
        req.onsuccess = () => { db.close(); resolve(req.result || null); };
        req.onerror = () => { db.close(); resolve(null); };
      } catch (_) { db.close(); resolve(null); }
    });
  };

  const idbDeleteProject = async (id) => {
    if (!id) return false;
    const db = await openWorkspaceDB();
    if (!db) return false;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(IDB_PROJECTS_STORE, 'readwrite');
        tx.objectStore(IDB_PROJECTS_STORE).delete(id);
        tx.oncomplete = () => { db.close(); resolve(true); };
        tx.onerror = () => { db.close(); resolve(false); };
      } catch (_) { db.close(); resolve(false); }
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
  LEGACY_LS_KEY,
  PROJECT_FILE_FORMAT,
  PROJECT_FILE_VERSION,
  openWorkspaceDB,
  idbPutWorkspace,
  idbGetWorkspace,
  idbClearWorkspace,
  idbListProjects,
  idbPutProject,
  idbGetProject,
  idbDeleteProject,
  encodeBase64Url,
  decodeBase64Url,
  encodeBrushHash,
  decodeBrushHash,
  encodePaletteHash,
  decodePaletteHash,
  serializeProjectFile,
  parseProjectFile,
  sanitizeProjectFilename
};
