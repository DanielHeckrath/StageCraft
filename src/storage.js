(function (global) {
  'use strict';

  const StageCraft = (global.StageCraft = global.StageCraft || {});

  const DB_NAME = 'stagecraft_offline_db';
  const DB_VERSION = 1;
  const STORE_STATE = 'project_state';
  const STORE_HANDLES = 'fs_handles';
  const LS_KEY = 'stagecraft_project_fallback_v1';

  function openDb() {
    return new Promise(function (resolve, reject) {
      if (!global.indexedDB) {
        reject(new Error('IndexedDB unavailable'));
        return;
      }
      const req = global.indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = function () {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_STATE)) db.createObjectStore(STORE_STATE);
        if (!db.objectStoreNames.contains(STORE_HANDLES)) db.createObjectStore(STORE_HANDLES);
      };
      req.onsuccess = function () {
        resolve(req.result);
      };
      req.onerror = function () {
        reject(req.error);
      };
    });
  }

  async function idbGet(storeName, key) {
    try {
      const db = await openDb();
      return await new Promise(function (resolve, reject) {
        const tx = db.transaction(storeName, 'readonly');
        const req = tx.objectStore(storeName).get(key);
        req.onsuccess = function () {
          resolve(req.result);
        };
        req.onerror = function () {
          reject(req.error);
        };
      });
    } catch (e) {
      return null;
    }
  }

  async function idbSet(storeName, key, val) {
    try {
      const db = await openDb();
      return await new Promise(function (resolve, reject) {
        const tx = db.transaction(storeName, 'readwrite');
        const req = tx.objectStore(storeName).put(val, key);
        req.onsuccess = function () {
          resolve(true);
        };
        req.onerror = function () {
          reject(req.error);
        };
      });
    } catch (e) {
      return false;
    }
  }

  async function idbDelete(storeName, key) {
    try {
      const db = await openDb();
      return await new Promise(function (resolve) {
        const tx = db.transaction(storeName, 'readwrite');
        tx.objectStore(storeName).delete(key);
        tx.oncomplete = function () {
          resolve(true);
        };
        tx.onerror = function () {
          resolve(false);
        };
      });
    } catch (e) {
      return false;
    }
  }

  function fnv1a64Hex(str) {
    let h1 = 0x811c9dc5;
    let h2 = 0x811c9dc5 ^ 0x9e3779b9;
    const s = String(str || '');
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i);
      h1 ^= c;
      h1 = Math.imul(h1, 0x01000193);
      h2 ^= (c + (i & 0xff));
      h2 = Math.imul(h2, 0x01000193);
    }
    return 'fnv1a64:' + (h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0');
  }

  function computeFilesHash(metaCore, filesMap) {
    const keys = Object.keys(filesMap).filter(function (k) {
      return k !== 'project.json';
    }).sort();
    const parts = [JSON.stringify(metaCore)];
    for (let i = 0; i < keys.length; i++) {
      parts.push(keys[i] + '\n' + filesMap[keys[i]]);
    }
    return fnv1a64Hex(parts.join('\u0000'));
  }

  /**
   * Serialize the full project into a portable multi-file folder map:
   * - project.json
   * - cast.json
   * - schedule.json
   * - scenes/<sceneId>.json
   * - notes/index.json
   * - notes/<noteId>.md
   */
  function serializeToFolderFiles(project) {
    const files = {};

    files['cast.json'] = JSON.stringify(
      {
        actors: project.actors || [],
        characters: project.characters || [],
        availabilityDates: project.availabilityDates || [],
        availability: project.availability || {}
      },
      null,
      2
    );

    files['schedule.json'] = JSON.stringify(
      {
        readingSessions: project.readingSessions || [],
        rehearsalPlan: project.rehearsalPlan || StageCraft.createDefaultRehearsalPlan()
      },
      null,
      2
    );

    (project.scenes || []).forEach(function (scene) {
      const safeId = String(scene.id).replace(/[^a-zA-Z0-9_-]/g, '_');
      files['scenes/' + safeId + '.json'] = JSON.stringify(scene, null, 2);
    });

    const notesMeta = (project.notes || []).map(function (note) {
      const safeId = String(note.id).replace(/[^a-zA-Z0-9_-]/g, '_');
      files['notes/' + safeId + '.md'] = note.content || '';
      return {
        id: note.id,
        file: safeId + '.md',
        title: note.title || 'Untitled Note',
        category: note.category || 'Blocking',
        sceneId: note.sceneId || '',
        updatedAt: note.updatedAt || ''
      };
    });

    files['notes/index.json'] = JSON.stringify({ notes: notesMeta }, null, 2);

    if (project.script && typeof project.script.text === 'string' && project.script.text.length > 0) {
      files['script.fountain'] = project.script.text;
    }

    const metaCore = {
      version: project.version || 1,
      title: project.title || 'Untitled Production',
      stage: project.stage,
      scriptFilename: (project.script && project.script.filename) || '',
      sceneOrder: (project.scenes || []).map(function (s) {
        return s.id;
      })
    };
    const contentHash = computeFilesHash(metaCore, files);

    files['project.json'] = JSON.stringify(
      Object.assign({}, metaCore, {
        updatedAt: project.updatedAt || new Date().toISOString(),
        contentHash: contentHash
      }),
      null,
      2
    );

    return files;
  }

  function computeProjectHash(project) {
    if (!project) return '';
    const files = serializeToFolderFiles(project);
    const meta = JSON.parse(files['project.json']);
    return meta.contentHash || '';
  }

  /**
   * Strip a single common top-level wrapper folder (e.g. "my-play/project.json" -> "project.json").
   */
  function normalizeFolderMap(rawMap) {
    const keys = Object.keys(rawMap);
    if (keys.indexOf('project.json') !== -1) return rawMap;

    const firstSlash = keys.find(function (k) {
      return k.indexOf('/project.json') !== -1;
    });
    if (!firstSlash) return rawMap;

    const prefix = firstSlash.slice(0, firstSlash.indexOf('project.json'));
    const normalized = {};
    keys.forEach(function (k) {
      if (k.indexOf(prefix) === 0) {
        normalized[k.slice(prefix.length)] = rawMap[k];
      }
    });
    return normalized;
  }

  function deserializeFromFolderFiles(rawMap) {
    const files = normalizeFolderMap(rawMap);
    if (!files['project.json']) {
      throw new Error('Selected folder does not contain a valid project.json file.');
    }

    const projMeta = JSON.parse(files['project.json']);
    const castData = files['cast.json'] ? JSON.parse(files['cast.json']) : {};
    const schedData = files['schedule.json'] ? JSON.parse(files['schedule.json']) : {};

    // Reconstruct scenes in sceneOrder first, then any extra scene files
    const scenesById = {};
    Object.keys(files).forEach(function (path) {
      if (path.indexOf('scenes/') === 0 && path.endsWith('.json')) {
        try {
          const s = JSON.parse(files[path]);
          if (s && s.id) scenesById[s.id] = s;
        } catch (err) {
          console.warn('Skipping invalid scene file:', path, err);
        }
      }
    });

    const orderedScenes = [];
    const seenIds = {};
    (projMeta.sceneOrder || []).forEach(function (id) {
      if (scenesById[id]) {
        orderedScenes.push(scenesById[id]);
        seenIds[id] = true;
      }
    });
    Object.keys(scenesById).forEach(function (id) {
      if (!seenIds[id]) orderedScenes.push(scenesById[id]);
    });

    // Reconstruct notes
    const notes = [];
    if (files['notes/index.json']) {
      const idx = JSON.parse(files['notes/index.json']);
      (idx.notes || []).forEach(function (meta) {
        const mdPath = 'notes/' + (meta.file || meta.id + '.md');
        notes.push({
          id: meta.id,
          title: meta.title || 'Untitled Note',
          category: meta.category || 'Blocking',
          sceneId: meta.sceneId || '',
          updatedAt: meta.updatedAt || new Date().toISOString(),
          content: files[mdPath] != null ? files[mdPath] : ''
        });
      });
    } else {
      Object.keys(files).forEach(function (path) {
        if (path.indexOf('notes/') === 0 && path.endsWith('.md')) {
          const id = path.slice(6, -3);
          notes.push({
            id: id,
            title: id,
            category: 'Blocking',
            sceneId: '',
            updatedAt: new Date().toISOString(),
            content: files[path]
          });
        }
      });
    }

    let scriptText = '';
    if (files['script.fountain'] != null) {
      scriptText = files['script.fountain'];
    } else {
      const altScriptKey = Object.keys(files).find(function (k) {
        return k.indexOf('/') === -1 && k.endsWith('.fountain');
      });
      if (altScriptKey) scriptText = files[altScriptKey];
    }

    const base = StageCraft.createEmptyProject(projMeta.title);
    const defaultPlan = StageCraft.createDefaultRehearsalPlan();
    const loadedPlan = schedData.rehearsalPlan || {};
    const normalizedSessions = (Array.isArray(schedData.readingSessions) ? schedData.readingSessions : []).map(function (ses) {
      return Object.assign({}, ses, {
        type: StageCraft.getRehearsalType(ses && ses.type).id,
        sceneIds: Array.isArray(ses && ses.sceneIds) ? ses.sceneIds : [],
        completedSceneIds: Array.isArray(ses && ses.completedSceneIds) ? ses.completedSceneIds : []
      });
    });

    return {
      version: projMeta.version || 1,
      title: projMeta.title || base.title,
      updatedAt: projMeta.updatedAt || new Date().toISOString(),
      contentHash: projMeta.contentHash || '',
      stage: Object.assign({}, base.stage, projMeta.stage || {}),
      actors: Array.isArray(castData.actors) ? castData.actors : [],
      characters: Array.isArray(castData.characters) ? castData.characters : [],
      availabilityDates: Array.isArray(castData.availabilityDates) ? castData.availabilityDates : [],
      availability: castData.availability || {},
      readingSessions: normalizedSessions,
      rehearsalPlan: {
        defaultTargets: Object.assign({}, defaultPlan.defaultTargets, loadedPlan.defaultTargets || {}),
        defaultDurationMultipliers: Object.assign({}, defaultPlan.defaultDurationMultipliers, loadedPlan.defaultDurationMultipliers || {}),
        sceneTargets: loadedPlan.sceneTargets && typeof loadedPlan.sceneTargets === 'object' ? loadedPlan.sceneTargets : {},
        sceneDurations: loadedPlan.sceneDurations && typeof loadedPlan.sceneDurations === 'object' ? loadedPlan.sceneDurations : {},
        sceneProgress: loadedPlan.sceneProgress && typeof loadedPlan.sceneProgress === 'object' ? loadedPlan.sceneProgress : {}
      },
      scenes: orderedScenes.length > 0 ? orderedScenes : base.scenes,
      notes: notes,
      script: {
        filename: projMeta.scriptFilename || (scriptText ? 'script.fountain' : ''),
        text: scriptText
      }
    };
  }

  // --- File System Access API Helpers ---
  let linkedDirHandle = null;

  async function ensureDirPermission(dirHandle, readWrite) {
    if (!dirHandle) return false;
    const opts = { mode: readWrite ? 'readwrite' : 'read' };
    if ((await dirHandle.queryPermission(opts)) === 'granted') return true;
    if ((await dirHandle.requestPermission(opts)) === 'granted') return true;
    return false;
  }

  async function writeFileInDir(rootDir, relPath, content) {
    const parts = relPath.split('/');
    let dir = rootDir;
    for (let i = 0; i < parts.length - 1; i++) {
      dir = await dir.getDirectoryHandle(parts[i], { create: true });
    }
    const fileHandle = await dir.getFileHandle(parts[parts.length - 1], { create: true });
    const writable = await fileHandle.createWritable();
    await writable.write(content);
    await writable.close();
  }

  async function cleanupStaleFilesInSubdir(rootDir, subdirName, activeFileNames) {
    try {
      const sub = await rootDir.getDirectoryHandle(subdirName, { create: false });
      const toRemove = [];
      for await (const entry of sub.values()) {
        if (entry.kind === 'file' && !activeFileNames[entry.name]) {
          toRemove.push(entry.name);
        }
      }
      for (let i = 0; i < toRemove.length; i++) {
        await sub.removeEntry(toRemove[i]);
      }
    } catch (e) {
      // Subdir might not exist yet
    }
  }

  async function readFolderHandle(rootDir, prefix) {
    const map = {};
    const p = prefix || '';
    for await (const entry of rootDir.values()) {
      if (entry.kind === 'file') {
        if (entry.name.endsWith('.json') || entry.name.endsWith('.md') || entry.name.endsWith('.fountain')) {
          const file = await entry.getFile();
          map[p + entry.name] = await file.text();
        }
      } else if (entry.kind === 'directory' && (entry.name === 'scenes' || entry.name === 'notes')) {
        const subMap = await readFolderHandle(entry, p + entry.name + '/');
        Object.assign(map, subMap);
      }
    }
    return map;
  }

  StageCraft.Storage = {
    isFileSystemAccessSupported: function () {
      return typeof global.showDirectoryPicker === 'function';
    },

    getLinkedFolderName: function () {
      return linkedDirHandle ? linkedDirHandle.name : null;
    },

    loadCachedProject: async function () {
      const idbVal = await idbGet(STORE_STATE, 'current_project');
      if (idbVal && idbVal.scenes) return idbVal;
      try {
        const ls = global.localStorage.getItem(LS_KEY);
        if (ls) {
          const parsed = JSON.parse(ls);
          if (parsed && parsed.scenes) return parsed;
        }
      } catch (e) {
        // Ignore storage errors
      }
      return null;
    },

    saveCachedProject: async function (project) {
      const ok = await idbSet(STORE_STATE, 'current_project', project);
      try {
        global.localStorage.setItem(LS_KEY, JSON.stringify(project));
      } catch (e) {
        // Ignore quota errors
      }
      return ok;
    },

    restoreLinkedHandleInfo: async function () {
      const handle = await idbGet(STORE_HANDLES, 'linked_dir');
      if (handle) {
        // Check if permission is still granted without prompting
        try {
          if ((await handle.queryPermission({ mode: 'readwrite' })) === 'granted') {
            linkedDirHandle = handle;
            return handle.name;
          }
        } catch (e) {
          // Ignore
        }
      }
      return null;
    },

    linkFolder: async function (currentProject) {
      if (!this.isFileSystemAccessSupported()) {
        throw new Error(
          'Live folder linking requires Chrome or Edge over localhost/HTTPS. Use "Export Project Folder (.zip)" or "Import Folder from Disk…" instead.'
        );
      }
      const handle = await global.showDirectoryPicker({ mode: 'readwrite' });
      const granted = await ensureDirPermission(handle, true);
      if (!granted) {
        throw new Error('Read/write permission to the selected folder was denied.');
      }

      linkedDirHandle = handle;
      await idbSet(STORE_HANDLES, 'linked_dir', handle);

      const existingMap = await readFolderHandle(handle, '');
      if (existingMap['project.json']) {
        const loaded = deserializeFromFolderFiles(existingMap);
        await this.saveCachedProject(loaded);
        return { action: 'loaded', folderName: handle.name, project: loaded };
      } else {
        const projToWrite = currentProject || StageCraft.createEmptyProject(handle.name || 'New Theater Production');
        await this.writeProjectToLinkedFolder(projToWrite);
        await this.saveCachedProject(projToWrite);
        return { action: 'initialized', folderName: handle.name, project: projToWrite };
      }
    },

    unlinkFolder: async function () {
      linkedDirHandle = null;
      await idbDelete(STORE_HANDLES, 'linked_dir');
    },

    writeProjectToLinkedFolder: async function (project) {
      if (!linkedDirHandle) return false;
      const granted = await ensureDirPermission(linkedDirHandle, true);
      if (!granted) return false;

      const files = serializeToFolderFiles(project);
      const keys = Object.keys(files);
      for (let i = 0; i < keys.length; i++) {
        await writeFileInDir(linkedDirHandle, keys[i], files[keys[i]]);
      }

      // Clean up deleted scenes and notes
      const activeScenes = {};
      const activeNotes = { 'index.json': true };
      keys.forEach(function (k) {
        if (k.indexOf('scenes/') === 0) activeScenes[k.slice(7)] = true;
        if (k.indexOf('notes/') === 0) activeNotes[k.slice(6)] = true;
      });
      await cleanupStaleFilesInSubdir(linkedDirHandle, 'scenes', activeScenes);
      await cleanupStaleFilesInSubdir(linkedDirHandle, 'notes', activeNotes);
      return true;
    },

    exportZip: function (project) {
      const files = serializeToFolderFiles(project);
      const safeTitle = (project.title || 'stagecraft-project')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') || 'stagecraft-project';
      const prefixed = {};
      Object.keys(files).forEach(function (path) {
        prefixed[safeTitle + '/' + path] = files[path];
      });
      const blob = StageCraft.createZip(prefixed);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = safeTitle + '.zip';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(function () {
        URL.revokeObjectURL(url);
      }, 2000);
    },

    importZipFile: async function (file) {
      const buf = await file.arrayBuffer();
      const map = await StageCraft.parseZip(buf);
      const project = deserializeFromFolderFiles(map);
      await this.saveCachedProject(project);
      return project;
    },

    importDirectoryFileList: async function (fileList) {
      const map = {};
      for (let i = 0; i < fileList.length; i++) {
        const file = fileList[i];
        const rel = file.webkitRelativePath || file.name;
        if (rel.endsWith('.json') || rel.endsWith('.md') || rel.endsWith('.fountain')) {
          map[rel] = await file.text();
        }
      }
      const project = deserializeFromFolderFiles(map);
      await this.saveCachedProject(project);
      return project;
    },

    serializeToFolderFiles: serializeToFolderFiles,
    deserializeFromFolderFiles: deserializeFromFolderFiles,
    computeProjectHash: computeProjectHash
  };
})(window);
