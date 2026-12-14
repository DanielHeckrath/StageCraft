(function (global) {
  'use strict';

  const StageCraft = (global.StageCraft = global.StageCraft || {});

  const LS_CLIENT_ID = 'stagecraft_gdrive_client_id';
  const LS_LINKED_META = 'stagecraft_gdrive_linked_meta';
  const LS_SESSION = 'stagecraft_gdrive_session';
  const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive';
  const DRIVE_API = 'https://www.googleapis.com/drive/v3';
  const DRIVE_UPLOAD_API = 'https://www.googleapis.com/upload/drive/v3';
  const FOLDER_MIME = 'application/vnd.google-apps.folder';
  const MAX_CONCURRENT_REQUESTS = 6;

  let accessToken = null;
  let tokenExpiresAt = 0;
  let userEmail = '';
  let tokenClient = null;
  let gisLoadPromise = null;
  let customTransport = null;

  let linkedMeta = null;
  try {
    const savedMeta = global.localStorage.getItem(LS_LINKED_META);
    if (savedMeta) linkedMeta = JSON.parse(savedMeta);
  } catch (e) {
    linkedMeta = null;
  }

  try {
    const savedSessionRaw = global.localStorage.getItem(LS_SESSION);
    if (savedSessionRaw) {
      const s = JSON.parse(savedSessionRaw);
      if (s && s.userEmail) userEmail = String(s.userEmail);
      const currCid = getClientId();
      const cidMatches = !currCid || !s.clientId || s.clientId === currCid;
      if (s && s.accessToken && s.tokenExpiresAt > Date.now() + 15000 && cidMatches) {
        accessToken = s.accessToken;
        tokenExpiresAt = s.tokenExpiresAt;
      }
    }
  } catch (e) {
    // Ignore storage errors
  }

  function saveSession() {
    try {
      global.localStorage.setItem(
        LS_SESSION,
        JSON.stringify({
          accessToken: accessToken || null,
          tokenExpiresAt: tokenExpiresAt || 0,
          userEmail: userEmail || '',
          clientId: getClientId()
        })
      );
    } catch (e) {
      // Ignore storage errors
    }
  }

  function clearToken() {
    accessToken = null;
    tokenExpiresAt = 0;
    saveSession();
  }

  function saveLinkedMeta(meta) {
    linkedMeta = meta;
    try {
      if (meta) global.localStorage.setItem(LS_LINKED_META, JSON.stringify(meta));
      else global.localStorage.removeItem(LS_LINKED_META);
    } catch (e) {
      // Ignore storage errors
    }
  }

  function getClientId() {
    try {
      const params = new URLSearchParams(global.location.search);
      const fromUrl = params.get('gdriveClientId');
      if (fromUrl) return fromUrl.trim();
    } catch (e) {
      // Ignore
    }
    if (global.STAGECRAFT_GDRIVE_CLIENT_ID) return String(global.STAGECRAFT_GDRIVE_CLIENT_ID).trim();
    try {
      return (global.localStorage.getItem(LS_CLIENT_ID) || '').trim();
    } catch (e) {
      return '';
    }
  }

  function setClientId(clientId) {
    try {
      const val = String(clientId || '').trim();
      if (val) global.localStorage.setItem(LS_CLIENT_ID, val);
      else global.localStorage.removeItem(LS_CLIENT_ID);
    } catch (e) {
      // Ignore
    }
  }

  function loadGisScript() {
    if (global.google && global.google.accounts && global.google.accounts.oauth2) {
      return Promise.resolve();
    }
    if (gisLoadPromise) return gisLoadPromise;
    gisLoadPromise = new Promise(function (resolve, reject) {
      const s = document.createElement('script');
      s.src = 'https://accounts.google.com/gsi/client';
      s.async = true;
      s.defer = true;
      s.onload = function () {
        resolve();
      };
      s.onerror = function () {
        gisLoadPromise = null;
        reject(new Error('Could not load Google Identity Services (check your internet connection).'));
      };
      document.head.appendChild(s);
    });
    return gisLoadPromise;
  }

  function isSignedIn() {
    if (customTransport && accessToken) return true;
    return !!accessToken && Date.now() < tokenExpiresAt - 15000;
  }

  async function fetchUserEmail() {
    try {
      const res = await driveFetch(DRIVE_API + '/about?fields=user(emailAddress,displayName)');
      const data = await res.json();
      if (data && data.user && data.user.emailAddress) {
        userEmail = data.user.emailAddress;
        saveSession();
      }
    } catch (e) {
      // Never fail sign-in if email lookup fails
    }
  }

  async function signIn(clientIdInput, opts) {
    const o = opts || {};
    if (customTransport && accessToken && !o.forceAccountSelect) return accessToken;
    const prevClientId = getClientId();
    const clientId = (clientIdInput || prevClientId).trim();
    if (!clientId) {
      throw new Error('Please enter a Google OAuth Client ID first.');
    }
    if (!o.forceAccountSelect && isSignedIn() && (!clientIdInput || clientId === prevClientId)) {
      return accessToken;
    }
    setClientId(clientId);
    await loadGisScript();

    return new Promise(function (resolve, reject) {
      try {
        const tokenClientConfig = {
          client_id: clientId,
          scope: DRIVE_SCOPE,
          callback: function (resp) {
            if (!resp || resp.error) {
              reject(new Error((resp && (resp.error_description || resp.error)) || 'Google sign-in failed.'));
              return;
            }
            accessToken = resp.access_token;
            tokenExpiresAt = Date.now() + ((Number(resp.expires_in) || 3600) * 1000);
            saveSession();
            fetchUserEmail().finally(function () {
              resolve(accessToken);
            });
          },
          error_callback: function (err) {
            reject(new Error((err && err.message) || 'Google sign-in popup was closed or blocked.'));
          }
        };
        if (!o.forceAccountSelect && userEmail) {
          tokenClientConfig.hint = userEmail;
        }
        tokenClient = global.google.accounts.oauth2.initTokenClient(tokenClientConfig);
        tokenClient.requestAccessToken({ prompt: o.forceAccountSelect ? 'select_account' : '' });
      } catch (err) {
        reject(err);
      }
    });
  }

  async function driveFetch(url, opts) {
    if (!accessToken) {
      throw new Error('Not signed in to Google Drive.');
    }
    const fetchFn = customTransport || global.fetch.bind(global);
    const reqOpts = Object.assign({}, opts || {});
    reqOpts.headers = Object.assign(
      { Authorization: 'Bearer ' + accessToken },
      reqOpts.headers || {}
    );
    const res = await fetchFn(url, reqOpts);
    if (!res.ok) {
      let msg = 'Google Drive API error (' + res.status + ')';
      try {
        const errJson = await res.json();
        if (errJson && errJson.error && errJson.error.message) {
          msg = errJson.error.message;
        }
      } catch (e) {
        // Ignore parse error
      }
      if (res.status === 401) {
        clearToken();
      }
      throw new Error(msg);
    }
    return res;
  }

  function extractFolderId(input) {
    const s = String(input || '').trim();
    if (!s) return '';
    const m = s.match(/\/folders\/([a-zA-Z0-9_-]+)/);
    if (m) return m[1];
    const qm = s.match(/[?&]id=([a-zA-Z0-9_-]+)/);
    if (qm) return qm[1];
    if (/^[a-zA-Z0-9_-]{8,}$/.test(s)) return s;
    return '';
  }

  function escQ(val) {
    return String(val || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
  }

  function mimeForPath(relPath) {
    if (relPath.endsWith('.json')) return 'application/json';
    if (relPath.endsWith('.md')) return 'text/markdown';
    return 'text/plain';
  }

  async function listDriveChildren(q, fields) {
    const f = fields || 'files(id,name,mimeType,capabilities(canAddChildren,canEdit))';
    const url =
      DRIVE_API +
      '/files?q=' + encodeURIComponent(q) +
      '&fields=' + encodeURIComponent(f) +
      '&pageSize=200&supportsAllDrives=true&includeItemsFromAllDrives=true&orderBy=name';
    const res = await driveFetch(url);
    const data = await res.json();
    return Array.isArray(data.files) ? data.files : [];
  }

  async function listFolders(parentId, mode) {
    let q;
    if (mode === 'shared' && (!parentId || parentId === 'shared')) {
      q = "mimeType = '" + FOLDER_MIME + "' and sharedWithMe = true and trashed = false";
    } else {
      const pid = parentId && parentId !== 'root' ? escQ(parentId) : 'root';
      q = "'" + pid + "' in parents and mimeType = '" + FOLDER_MIME + "' and trashed = false";
    }
    return listDriveChildren(q, 'files(id,name,mimeType,capabilities(canAddChildren,canEdit))');
  }

  async function createFolder(name, parentId) {
    const meta = {
      name: String(name || 'StageCraft Production').trim(),
      mimeType: FOLDER_MIME
    };
    if (parentId && parentId !== 'root' && parentId !== 'shared') {
      meta.parents = [parentId];
    }
    const res = await driveFetch(
      DRIVE_API + '/files?fields=' + encodeURIComponent('id,name,mimeType,capabilities(canAddChildren,canEdit)') + '&supportsAllDrives=true',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(meta)
      }
    );
    return res.json();
  }

  async function getFolderMetadata(folderId) {
    const url =
      DRIVE_API +
      '/files/' + encodeURIComponent(folderId) +
      '?fields=' + encodeURIComponent('id,name,mimeType,capabilities(canAddChildren,canEdit)') +
      '&supportsAllDrives=true';
    const res = await driveFetch(url);
    return res.json();
  }

  async function downloadFileText(fileId) {
    const url = DRIVE_API + '/files/' + encodeURIComponent(fileId) + '?alt=media&supportsAllDrives=true';
    const res = await driveFetch(url);
    return res.text();
  }

  async function inspectFolderAccess(folderId) {
    const folder = await getFolderMetadata(folderId);
    if (folder.mimeType && folder.mimeType !== FOLDER_MIME) {
      throw new Error('Selected Google Drive item is not a folder.');
    }
    const rootChildren = await listDriveChildren("'" + escQ(folderId) + "' in parents and trashed = false");
    const projectFile = rootChildren.find(function (f) { return f.name === 'project.json'; });

    const canAdd = !!(folder.capabilities && folder.capabilities.canAddChildren);
    const projectCanEdit = projectFile && projectFile.capabilities ? projectFile.capabilities.canEdit !== false : true;
    const readOnly = !canAdd || !projectCanEdit;

    return {
      folder: folder,
      rootChildren: rootChildren,
      readOnly: readOnly
    };
  }

  function emitProgress(onProgress, phase, message, completed, total) {
    if (typeof onProgress === 'function') {
      try {
        onProgress({
          phase: phase,
          message: message,
          completed: completed || 0,
          total: total || 0
        });
      } catch (e) {
        // Ignore UI callback errors
      }
    }
  }

  function isLocalUpToDate(folderId, remoteMeta, currentProject) {
    if (!currentProject || !remoteMeta) return false;
    const localHash = StageCraft.Storage.computeProjectHash(currentProject);
    if (remoteMeta.contentHash && typeof remoteMeta.contentHash === 'string') {
      return remoteMeta.contentHash === localHash;
    }
    return !!(
      linkedMeta &&
      linkedMeta.folderId === folderId &&
      linkedMeta.lastSyncedUpdatedAt &&
      remoteMeta.updatedAt &&
      linkedMeta.lastSyncedUpdatedAt === remoteMeta.updatedAt &&
      currentProject.updatedAt === remoteMeta.updatedAt
    );
  }

  async function runParallel(items, limit, worker) {
    const list = items || [];
    if (!list.length) return [];
    const results = new Array(list.length);
    let nextIdx = 0;
    const workerCount = Math.min(Math.max(1, limit || 1), list.length);
    const workers = [];
    for (let w = 0; w < workerCount; w++) {
      workers.push((async function () {
        while (nextIdx < list.length) {
          const idx = nextIdx++;
          results[idx] = await worker(list[idx], idx);
        }
      })());
    }
    await Promise.all(workers);
    return results;
  }

  async function readProjectFromFolder(folderId, onProgress, preloadedInfo) {
    let info = preloadedInfo;
    if (!info) {
      emitProgress(onProgress, 'inspecting', 'Checking folder permissions…', 0, 1);
      info = await inspectFolderAccess(folderId);
    }

    const filesMap = {};
    const toDownload = [];
    const subEntries = [];
    const rootEntries = info.rootChildren || [];

    for (let i = 0; i < rootEntries.length; i++) {
      const entry = rootEntries[i];
      if (entry.mimeType === FOLDER_MIME && (entry.name === 'scenes' || entry.name === 'notes')) {
        subEntries.push(entry);
      } else if (
        entry.mimeType !== FOLDER_MIME &&
        (entry.name.endsWith('.json') || entry.name.endsWith('.md') || entry.name.endsWith('.fountain'))
      ) {
        if (entry.name === 'project.json' && info.projectJsonText != null) {
          filesMap['project.json'] = info.projectJsonText;
        } else {
          toDownload.push({ relPath: entry.name, fileId: entry.id });
        }
      }
    }

    if (subEntries.length > 0) {
      const subListings = await Promise.all(subEntries.map(function (entry) {
        return listDriveChildren("'" + escQ(entry.id) + "' in parents and trashed = false").then(function (subFiles) {
          return { name: entry.name, files: subFiles };
        });
      }));
      subListings.forEach(function (sl) {
        for (let j = 0; j < sl.files.length; j++) {
          const sf = sl.files[j];
          if (sf.mimeType !== FOLDER_MIME && (sf.name.endsWith('.json') || sf.name.endsWith('.md'))) {
            toDownload.push({ relPath: sl.name + '/' + sf.name, fileId: sf.id });
          }
        }
      });
    }

    const total = toDownload.length;
    if (total === 0) {
      emitProgress(onProgress, 'downloading', 'Reading folder contents…', 1, 1);
    } else {
      emitProgress(onProgress, 'downloading', 'Downloading files (0/' + total + ')…', 0, total);
      let completed = 0;
      await runParallel(toDownload, MAX_CONCURRENT_REQUESTS, async function (item) {
        const text = await downloadFileText(item.fileId);
        filesMap[item.relPath] = text;
        completed++;
        emitProgress(
          onProgress,
          'downloading',
          'Downloading files (' + completed + '/' + total + ')…',
          completed,
          total
        );
      });
    }

    return {
      folderId: info.folder.id,
      folderName: info.folder.name,
      readOnly: info.readOnly,
      filesMap: filesMap
    };
  }

  async function createMultipartFile(name, parentId, mimeType, content) {
    const boundary = 'stagecraft_boundary_' + Math.random().toString(36).slice(2);
    const meta = JSON.stringify({
      name: name,
      parents: [parentId],
      mimeType: mimeType
    });
    const body =
      '--' + boundary + '\r\n' +
      'Content-Type: application/json; charset=UTF-8\r\n\r\n' +
      meta + '\r\n' +
      '--' + boundary + '\r\n' +
      'Content-Type: ' + mimeType + '; charset=UTF-8\r\n\r\n' +
      content + '\r\n' +
      '--' + boundary + '--';

    const res = await driveFetch(
      DRIVE_UPLOAD_API + '/files?uploadType=multipart&fields=id,name&supportsAllDrives=true',
      {
        method: 'POST',
        headers: { 'Content-Type': 'multipart/related; boundary=' + boundary },
        body: body
      }
    );
    return res.json();
  }

  async function updateMediaFile(fileId, mimeType, content) {
    const res = await driveFetch(
      DRIVE_UPLOAD_API + '/files/' + encodeURIComponent(fileId) + '?uploadType=media&supportsAllDrives=true',
      {
        method: 'PATCH',
        headers: { 'Content-Type': mimeType + '; charset=UTF-8' },
        body: content
      }
    );
    return res.json();
  }

  async function trashFile(fileId) {
    await driveFetch(
      DRIVE_API + '/files/' + encodeURIComponent(fileId) + '?supportsAllDrives=true',
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ trashed: true })
      }
    );
  }

  async function writeProjectToFolder(folderId, filesMap, onProgress) {
    const targetId = folderId || (linkedMeta && linkedMeta.folderId);
    if (!targetId) throw new Error('No Google Drive folder linked.');
    if (linkedMeta && linkedMeta.folderId === targetId && linkedMeta.readOnly) {
      throw new Error('Google Drive folder is read-only.');
    }

    emitProgress(onProgress, 'uploading', 'Preparing Google Drive folder…', 0, 1);
    const rootChildren = await listDriveChildren("'" + escQ(targetId) + "' in parents and trashed = false");
    const rootByName = {};
    const subFolders = {};
    rootChildren.forEach(function (f) {
      if (f.mimeType === FOLDER_MIME) subFolders[f.name] = f;
      else rootByName[f.name] = f;
    });

    async function ensureSubfolder(name) {
      if (subFolders[name]) return subFolders[name].id;
      const created = await createFolder(name, targetId);
      subFolders[name] = created;
      return created.id;
    }

    const subChildrenCache = {};
    async function getSubChildrenMap(subName) {
      if (subChildrenCache[subName]) return subChildrenCache[subName];
      const subId = await ensureSubfolder(subName);
      const list = await listDriveChildren("'" + escQ(subId) + "' in parents and trashed = false");
      const map = {};
      list.forEach(function (f) { map[f.name] = f; });
      subChildrenCache[subName] = { subId: subId, map: map };
      return subChildrenCache[subName];
    }

    const allPaths = Object.keys(filesMap);
    const hasProjectJson = Object.prototype.hasOwnProperty.call(filesMap, 'project.json');
    const assetPaths = allPaths.filter(function (p) { return p !== 'project.json'; }).sort();
    const activeSubFiles = { scenes: {}, notes: {} };

    // Pre-resolve existing/new subfolders once before parallel asset uploads
    const subNamesToPrepare = [];
    ['scenes', 'notes'].forEach(function (subName) {
      const hasFilesInSub = assetPaths.some(function (p) { return p.indexOf(subName + '/') === 0; });
      if (hasFilesInSub || subFolders[subName]) {
        subNamesToPrepare.push(subName);
      }
    });
    if (subNamesToPrepare.length > 0) {
      await Promise.all(subNamesToPrepare.map(function (subName) {
        return getSubChildrenMap(subName);
      }));
    }

    async function uploadSingleFile(relPath) {
      const content = filesMap[relPath];
      const mime = mimeForPath(relPath);
      const parts = relPath.split('/');
      if (parts.length === 1) {
        const existing = rootByName[parts[0]];
        if (existing) {
          await updateMediaFile(existing.id, mime, content);
        } else {
          await createMultipartFile(parts[0], targetId, mime, content);
        }
      } else if (parts.length === 2 && (parts[0] === 'scenes' || parts[0] === 'notes')) {
        const subName = parts[0];
        const fileName = parts[1];
        activeSubFiles[subName][fileName] = true;
        const subInfo = await getSubChildrenMap(subName);
        const existingSub = subInfo.map[fileName];
        if (existingSub) {
          await updateMediaFile(existingSub.id, mime, content);
        } else {
          await createMultipartFile(fileName, subInfo.subId, mime, content);
        }
      }
    }

    const total = assetPaths.length + (hasProjectJson ? 1 : 0);
    let completed = 0;
    if (total > 0) {
      emitProgress(onProgress, 'uploading', 'Uploading files (0/' + total + ')…', 0, total);
    }

    await runParallel(assetPaths, MAX_CONCURRENT_REQUESTS, async function (relPath) {
      await uploadSingleFile(relPath);
      completed++;
      emitProgress(
        onProgress,
        'uploading',
        'Uploading files (' + completed + '/' + total + ')…',
        completed,
        total
      );
    });

    // Trash stale scenes / notes in parallel if subfolders exist
    const staleIds = [];
    ['scenes', 'notes'].forEach(function (subName) {
      if (subFolders[subName] && subChildrenCache[subName]) {
        const map = subChildrenCache[subName].map;
        Object.keys(map).forEach(function (name) {
          if (!activeSubFiles[subName][name]) {
            staleIds.push(map[name].id);
          }
        });
      }
    });
    if (staleIds.length > 0) {
      await runParallel(staleIds, MAX_CONCURRENT_REQUESTS, trashFile);
    }

    // Write project.json last so contentHash & updatedAt act as commit marker
    if (hasProjectJson) {
      await uploadSingleFile('project.json');
      completed++;
      emitProgress(
        onProgress,
        'uploading',
        'Finalizing project.json (' + completed + '/' + total + ')…',
        completed,
        total
      );
    }

    if (filesMap['project.json'] && linkedMeta && linkedMeta.folderId === targetId) {
      try {
        const writtenMeta = JSON.parse(filesMap['project.json']);
        saveLinkedMeta(Object.assign({}, linkedMeta, {
          lastSyncedHash: writtenMeta.contentHash || '',
          lastSyncedUpdatedAt: writtenMeta.updatedAt || ''
        }));
      } catch (e) {
        // Ignore parse error
      }
    }

    return true;
  }

  async function linkFolder(folderId, currentProject, onProgress) {
    emitProgress(onProgress, 'inspecting', 'Checking Google Drive folder…', 1, 5);
    const info = await inspectFolderAccess(folderId);
    const projectFile = (info.rootChildren || []).find(function (f) { return f.name === 'project.json'; });

    if (projectFile) {
      emitProgress(onProgress, 'checking', 'Checking remote state version…', 2, 5);
      const projectJsonText = await downloadFileText(projectFile.id);
      let remoteMeta = null;
      try {
        remoteMeta = JSON.parse(projectJsonText);
      } catch (e) {
        remoteMeta = null;
      }

      if (isLocalUpToDate(info.folder.id, remoteMeta, currentProject)) {
        const hash = (remoteMeta && remoteMeta.contentHash) || StageCraft.Storage.computeProjectHash(currentProject);
        saveLinkedMeta({
          folderId: info.folder.id,
          folderName: info.folder.name,
          readOnly: info.readOnly,
          lastSyncedHash: hash,
          lastSyncedUpdatedAt: (remoteMeta && remoteMeta.updatedAt) || ''
        });
        emitProgress(onProgress, 'done', 'Already up to date!', 5, 5);
        return {
          action: 'up-to-date',
          folderId: info.folder.id,
          folderName: info.folder.name,
          readOnly: info.readOnly,
          project: currentProject
        };
      }

      const preloaded = Object.assign({}, info, { projectJsonText: projectJsonText });
      const result = await readProjectFromFolder(info.folder.id, onProgress, preloaded);
      const loaded = StageCraft.Storage.deserializeFromFolderFiles(result.filesMap);
      await StageCraft.Storage.saveCachedProject(loaded);
      saveLinkedMeta({
        folderId: result.folderId,
        folderName: result.folderName,
        readOnly: result.readOnly,
        lastSyncedHash: loaded.contentHash || StageCraft.Storage.computeProjectHash(loaded),
        lastSyncedUpdatedAt: loaded.updatedAt || ''
      });
      emitProgress(onProgress, 'done', 'Sync complete!', 1, 1);
      return {
        action: 'loaded',
        folderId: result.folderId,
        folderName: result.folderName,
        readOnly: result.readOnly,
        project: loaded
      };
    }

    if (info.readOnly) {
      throw new Error('This Google Drive folder is read-only and does not contain a StageCraft project (project.json) yet.');
    }

    const projToWrite = currentProject || StageCraft.createEmptyProject(info.folder.name || 'New Theater Production');
    const filesMap = StageCraft.Storage.serializeToFolderFiles(projToWrite);
    await writeProjectToFolder(info.folder.id, filesMap, onProgress);
    await StageCraft.Storage.saveCachedProject(projToWrite);

    let writtenMeta = {};
    try {
      writtenMeta = JSON.parse(filesMap['project.json']);
    } catch (e) {
      writtenMeta = {};
    }
    saveLinkedMeta({
      folderId: info.folder.id,
      folderName: info.folder.name,
      readOnly: false,
      lastSyncedHash: writtenMeta.contentHash || '',
      lastSyncedUpdatedAt: writtenMeta.updatedAt || ''
    });
    emitProgress(onProgress, 'done', 'Initialized Google Drive folder!', 1, 1);
    return {
      action: 'initialized',
      folderId: info.folder.id,
      folderName: info.folder.name,
      readOnly: false,
      project: projToWrite
    };
  }

  async function refreshLinkedFolder(currentProject, onProgress) {
    if (typeof currentProject === 'function') {
      onProgress = currentProject;
      currentProject = null;
    }
    if (!linkedMeta || !linkedMeta.folderId) {
      throw new Error('No Google Drive folder is linked.');
    }
    emitProgress(onProgress, 'inspecting', 'Checking Google Drive folder…', 1, 3);
    const info = await inspectFolderAccess(linkedMeta.folderId);
    const projectFile = (info.rootChildren || []).find(function (f) { return f.name === 'project.json'; });
    if (!projectFile) {
      throw new Error('Linked Google Drive folder does not contain project.json.');
    }

    emitProgress(onProgress, 'checking', 'Checking remote state version…', 2, 3);
    const projectJsonText = await downloadFileText(projectFile.id);
    let remoteMeta = null;
    try {
      remoteMeta = JSON.parse(projectJsonText);
    } catch (e) {
      remoteMeta = null;
    }

    if (isLocalUpToDate(info.folder.id, remoteMeta, currentProject)) {
      const hash = (remoteMeta && remoteMeta.contentHash) || StageCraft.Storage.computeProjectHash(currentProject);
      saveLinkedMeta({
        folderId: info.folder.id,
        folderName: info.folder.name,
        readOnly: info.readOnly,
        lastSyncedHash: hash,
        lastSyncedUpdatedAt: (remoteMeta && remoteMeta.updatedAt) || ''
      });
      emitProgress(onProgress, 'done', 'Already up to date!', 3, 3);
      return {
        action: 'up-to-date',
        folderId: info.folder.id,
        folderName: info.folder.name,
        readOnly: info.readOnly,
        project: currentProject
      };
    }

    const preloaded = Object.assign({}, info, { projectJsonText: projectJsonText });
    const result = await readProjectFromFolder(info.folder.id, onProgress, preloaded);
    const loaded = StageCraft.Storage.deserializeFromFolderFiles(result.filesMap);
    await StageCraft.Storage.saveCachedProject(loaded);
    saveLinkedMeta({
      folderId: result.folderId,
      folderName: result.folderName,
      readOnly: result.readOnly,
      lastSyncedHash: loaded.contentHash || StageCraft.Storage.computeProjectHash(loaded),
      lastSyncedUpdatedAt: loaded.updatedAt || ''
    });
    emitProgress(onProgress, 'done', 'Refresh complete!', 1, 1);
    return {
      action: 'loaded',
      folderId: result.folderId,
      folderName: result.folderName,
      readOnly: result.readOnly,
      project: loaded
    };
  }

  StageCraft.GoogleDrive = {
    getClientId: getClientId,
    setClientId: setClientId,
    isSignedIn: isSignedIn,
    signIn: signIn,
    signOut: function () {
      accessToken = null;
      tokenExpiresAt = 0;
      userEmail = '';
      try {
        global.localStorage.removeItem(LS_SESSION);
      } catch (e) {
        // Ignore storage errors
      }
    },
    getUserEmail: function () {
      return userEmail || '';
    },
    extractFolderId: extractFolderId,
    listFolders: listFolders,
    createFolder: createFolder,
    inspectFolderAccess: inspectFolderAccess,
    readProjectFromFolder: readProjectFromFolder,
    writeProjectToFolder: writeProjectToFolder,
    linkFolder: linkFolder,
    refreshLinkedFolder: refreshLinkedFolder,
    isLinked: function () {
      return !!(linkedMeta && linkedMeta.folderId);
    },
    getLinkedInfo: function () {
      return linkedMeta ? Object.assign({}, linkedMeta) : null;
    },
    unlink: function () {
      saveLinkedMeta(null);
    },
    // Testing / offline simulation helper
    setTransport: function (fn, mockToken) {
      customTransport = fn || null;
      if (mockToken) {
        accessToken = mockToken;
        tokenExpiresAt = Date.now() + 3600000;
      } else if (!fn) {
        accessToken = null;
        tokenExpiresAt = 0;
      }
    }
  };
})(window);
