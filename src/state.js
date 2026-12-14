(function (global) {
  'use strict';

  const StageCraft = (global.StageCraft = global.StageCraft || {});

  const listeners = [];
  let project = null;
  let undoStack = [];
  let redoStack = [];
  const MAX_HISTORY = 40;

  const ui = {
    activeTab: 'blocking',
    activeSceneId: null,
    activeBeatIndex: 0,
    selected: null, // { type: 'character'|'fixedProp'|'mobileProp', id: string }
    readOnly: false,
    readOnlySceneId: null,
    folderReadOnly: false,
    syncBackend: 'none', // 'none' | 'local' | 'gdrive'
    quickNotesOpen: false,
    playback: {
      isPlaying: false,
      speed: 1,
      loop: false
    },
    saveStatus: 'Saved locally',
    linkedFolderName: null,
    toastFn: null,
    highlightedCharacters: {},
    dimUnhighlighted: false,
    directorCursorIndex: 0,
    directorStepMode: 'all'
  };

  function emit(reason) {
    for (let i = 0; i < listeners.length; i++) {
      try {
        listeners[i](Store.getState(), reason || 'update');
      } catch (e) {
        console.error('Subscriber error:', e);
      }
    }
  }

  function isWriteBlocked() {
    return !!(ui.readOnly || ui.folderReadOnly);
  }

  function computeStatusLabel() {
    if (ui.syncBackend === 'gdrive' && ui.linkedFolderName) {
      return ui.folderReadOnly
        ? 'Google Drive (Read-Only): ' + ui.linkedFolderName
        : 'Synced to Google Drive: ' + ui.linkedFolderName;
    }
    if (ui.syncBackend === 'local' && ui.linkedFolderName) {
      return 'Synced to folder: ' + ui.linkedFolderName;
    }
    return 'Saved locally';
  }

  const persistDebounced = StageCraft.debounce(async function () {
    if (!project || ui.folderReadOnly) return;
    project.updatedAt = new Date().toISOString();
    await StageCraft.Storage.saveCachedProject(project);
    if (ui.syncBackend === 'gdrive' && StageCraft.GoogleDrive && StageCraft.GoogleDrive.isLinked()) {
      try {
        if (!StageCraft.GoogleDrive.isSignedIn()) {
          ui.saveStatus = 'Saved locally (Google Drive sign-in expired)';
        } else {
          const filesMap = StageCraft.Storage.serializeToFolderFiles(project);
          const meta = JSON.parse(filesMap['project.json']);
          const linkedInfo = StageCraft.GoogleDrive.getLinkedInfo();
          if (linkedInfo && linkedInfo.lastSyncedHash && meta.contentHash && linkedInfo.lastSyncedHash === meta.contentHash) {
            ui.saveStatus = computeStatusLabel();
          } else {
            await StageCraft.GoogleDrive.writeProjectToFolder(null, filesMap);
            ui.saveStatus = computeStatusLabel();
          }
        }
      } catch (e) {
        ui.saveStatus = 'Saved locally (Google Drive sync error)';
      }
    } else if (StageCraft.Storage.getLinkedFolderName()) {
      try {
        const ok = await StageCraft.Storage.writeProjectToLinkedFolder(project);
        ui.saveStatus = ok ? 'Synced to folder: ' + StageCraft.Storage.getLinkedFolderName() : 'Saved locally';
      } catch (e) {
        ui.saveStatus = 'Saved locally (folder sync error)';
      }
    } else {
      ui.saveStatus = 'Saved locally';
    }
    emit('save-status');
  }, 500);

  function pushUndo() {
    if (!project) return;
    undoStack.push(StageCraft.deepClone({
      scenes: project.scenes,
      stage: project.stage,
      activeSceneId: ui.activeSceneId,
      activeBeatIndex: ui.activeBeatIndex
    }));
    if (undoStack.length > MAX_HISTORY) undoStack.shift();
    redoStack = [];
  }

  function markDirty(reason, skipPersist) {
    if (!skipPersist) {
      ui.saveStatus = 'Saving…';
      persistDebounced();
    }
    emit(reason);
  }

  function ensureValidSceneAndBeat() {
    if (!project || !project.scenes || project.scenes.length === 0) return;
    const targetId = ui.readOnly && ui.readOnlySceneId ? ui.readOnlySceneId : ui.activeSceneId;
    let scene = project.scenes.find(function (s) {
      return s.id === targetId;
    });
    if (!scene) {
      scene = project.scenes[0];
      ui.activeSceneId = scene.id;
      if (ui.readOnly) ui.readOnlySceneId = scene.id;
    } else {
      ui.activeSceneId = scene.id;
    }
    if (!scene.beats || scene.beats.length === 0) {
      scene.beats = [
        {
          id: StageCraft.uid('beat'),
          title: 'Beat 1',
          voiceCue: '',
          lightCue: '',
          durationMs: 1200,
          notes: '',
          characters: {},
          mobileProps: {}
        }
      ];
    }
    ui.activeBeatIndex = StageCraft.clamp(ui.activeBeatIndex, 0, scene.beats.length - 1);
  }

  const Store = {
    subscribe: function (fn) {
      listeners.push(fn);
      return function () {
        const idx = listeners.indexOf(fn);
        if (idx !== -1) listeners.splice(idx, 1);
      };
    },

    setToastFn: function (fn) {
      ui.toastFn = fn;
    },

    toast: function (msg, type) {
      if (ui.toastFn) ui.toastFn(msg, type || 'info');
    },

    getState: function () {
      return {
        project: project,
        ui: ui,
        canUndo: undoStack.length > 0,
        canRedo: redoStack.length > 0
      };
    },

    getActiveScene: function () {
      if (!project || !project.scenes) return null;
      const id = ui.readOnly && ui.readOnlySceneId ? ui.readOnlySceneId : ui.activeSceneId;
      return (
        project.scenes.find(function (s) {
          return s.id === id;
        }) || project.scenes[0] || null
      );
    },

    getActiveBeat: function () {
      const scene = this.getActiveScene();
      if (!scene || !scene.beats || scene.beats.length === 0) return null;
      const idx = StageCraft.clamp(ui.activeBeatIndex, 0, scene.beats.length - 1);
      return scene.beats[idx];
    },

    initProject: function (newProject, opts) {
      project = StageCraft.deepClone(newProject);
      if (!project.script) project.script = { filename: '', text: '' };
      undoStack = [];
      redoStack = [];
      ui.selected = null;
      ui.activeBeatIndex = 0;
      ui.directorCursorIndex = 0;
      ui.highlightedCharacters = {};
      ui.activeSceneId = project.scenes && project.scenes[0] ? project.scenes[0].id : null;
      if (opts && opts.readOnlySceneId) {
        const match = project.scenes.find(function (s) {
          return s.id === opts.readOnlySceneId;
        });
        if (match) {
          ui.readOnly = true;
          ui.readOnlySceneId = match.id;
          ui.activeSceneId = match.id;
          ui.activeTab = 'blocking';
        }
      }
      ensureValidSceneAndBeat();
      if (opts && opts.save) {
        markDirty('init');
      } else {
        emit('init');
      }
    },

    setLinkedFolderName: function (name) {
      ui.syncBackend = name ? 'local' : 'none';
      ui.folderReadOnly = false;
      ui.linkedFolderName = name;
      ui.saveStatus = computeStatusLabel();
      emit('folder-status');
    },

    setSyncConnection: function (opts) {
      const o = opts || {};
      ui.syncBackend = o.backend || 'none';
      ui.linkedFolderName = o.folderName || null;
      ui.folderReadOnly = !!o.readOnly;
      if (ui.folderReadOnly) ui.selected = null;
      ui.saveStatus = computeStatusLabel();
      emit('folder-status');
    },

    saveNow: async function (onProgress) {
      if (!project) return false;
      if (ui.folderReadOnly) {
        ui.saveStatus = computeStatusLabel();
        emit('save-status');
        return false;
      }
      project.updatedAt = new Date().toISOString();
      await StageCraft.Storage.saveCachedProject(project);
      if (ui.syncBackend === 'gdrive' && StageCraft.GoogleDrive && StageCraft.GoogleDrive.isLinked()) {
        if (!StageCraft.GoogleDrive.isSignedIn()) {
          ui.saveStatus = 'Saved locally (Google Drive sign-in needed)';
          emit('save-status');
          return false;
        }
        const filesMap = StageCraft.Storage.serializeToFolderFiles(project);
        await StageCraft.GoogleDrive.writeProjectToFolder(null, filesMap, onProgress);
        ui.saveStatus = computeStatusLabel();
        emit('save-status');
        return true;
      }
      if (StageCraft.Storage.getLinkedFolderName()) {
        const ok = await StageCraft.Storage.writeProjectToLinkedFolder(project);
        ui.saveStatus = ok ? 'Synced to folder: ' + StageCraft.Storage.getLinkedFolderName() : 'Saved locally';
        emit('save-status');
        return ok;
      }
      ui.saveStatus = 'Saved locally';
      emit('save-status');
      return true;
    },

    undo: function () {
      if (isWriteBlocked() || undoStack.length === 0) return;
      redoStack.push(StageCraft.deepClone({
        scenes: project.scenes,
        stage: project.stage,
        activeSceneId: ui.activeSceneId,
        activeBeatIndex: ui.activeBeatIndex
      }));
      const prev = undoStack.pop();
      project.scenes = prev.scenes;
      project.stage = prev.stage;
      ui.activeSceneId = prev.activeSceneId;
      ui.activeBeatIndex = prev.activeBeatIndex;
      ui.selected = null;
      ensureValidSceneAndBeat();
      markDirty('undo');
    },

    redo: function () {
      if (isWriteBlocked() || redoStack.length === 0) return;
      undoStack.push(StageCraft.deepClone({
        scenes: project.scenes,
        stage: project.stage,
        activeSceneId: ui.activeSceneId,
        activeBeatIndex: ui.activeBeatIndex
      }));
      const next = redoStack.pop();
      project.scenes = next.scenes;
      project.stage = next.stage;
      ui.activeSceneId = next.activeSceneId;
      ui.activeBeatIndex = next.activeBeatIndex;
      ui.selected = null;
      ensureValidSceneAndBeat();
      markDirty('redo');
    },

    // --- Navigation & View ---
    setActiveTab: function (tab) {
      if (ui.readOnly) return;
      ui.activeTab = tab;
      emit('tab');
    },

    toggleQuickNotes: function (force) {
      ui.quickNotesOpen = typeof force === 'boolean' ? force : !ui.quickNotesOpen;
      emit('quick-notes');
    },

    setProjectTitle: function (title) {
      if (isWriteBlocked()) return;
      project.title = title.trim() || 'Untitled Production';
      markDirty('project-title');
    },

    enterReadOnly: function (sceneId) {
      const target = sceneId || ui.activeSceneId;
      const scene = project.scenes.find(function (s) {
        return s.id === target;
      }) || project.scenes[0];
      if (!scene) return;
      ui.readOnly = true;
      ui.readOnlySceneId = scene.id;
      ui.activeSceneId = scene.id;
      ui.activeTab = 'blocking';
      ui.selected = null;
      ui.quickNotesOpen = false;
      ensureValidSceneAndBeat();
      emit('readonly');
    },

    exitReadOnly: function () {
      ui.readOnly = false;
      ui.readOnlySceneId = null;
      emit('readonly');
    },

    // --- Stage Settings ---
    updateStageSettings: function (patch) {
      if (isWriteBlocked()) return;
      pushUndo();
      const prevW = Number(project.stage.width) || 12;
      const prevD = Number(project.stage.depth) || 8;
      project.stage = Object.assign({}, project.stage, patch);
      project.stage.width = StageCraft.clamp(Number(project.stage.width) || 12, 3, 40);
      project.stage.depth = StageCraft.clamp(Number(project.stage.depth) || 8, 3, 40);
      // Proportionally adjust and clamp existing entities inside new bounds
      const w = project.stage.width;
      const d = project.stage.depth;
      const scaleX = prevW > 0 ? w / prevW : 1;
      const scaleY = prevD > 0 ? d / prevD : 1;
      const resized = scaleX !== 1 || scaleY !== 1;
      function adjustCoord(val, factor, bound) {
        if (!resized) return StageCraft.clamp(val, 0.2, bound - 0.2);
        return StageCraft.clamp(Math.round((Number(val) || 0) * factor * 100) / 100, 0.2, bound - 0.2);
      }
      project.scenes.forEach(function (scene) {
        scene.fixedProps.forEach(function (fp) {
          fp.x = adjustCoord(fp.x, scaleX, w);
          fp.y = adjustCoord(fp.y, scaleY, d);
        });
        scene.beats.forEach(function (b) {
          Object.keys(b.characters || {}).forEach(function (cid) {
            b.characters[cid].x = adjustCoord(b.characters[cid].x, scaleX, w);
            b.characters[cid].y = adjustCoord(b.characters[cid].y, scaleY, d);
            (b.characters[cid].waypoints || []).forEach(function (wp) {
              wp.x = adjustCoord(wp.x, scaleX, w);
              wp.y = adjustCoord(wp.y, scaleY, d);
            });
          });
          Object.keys(b.mobileProps || {}).forEach(function (pid) {
            b.mobileProps[pid].x = adjustCoord(b.mobileProps[pid].x, scaleX, w);
            b.mobileProps[pid].y = adjustCoord(b.mobileProps[pid].y, scaleY, d);
          });
        });
      });
      markDirty('stage-settings');
    },

    toggleStageOverlay: function (key) {
      project.stage[key] = !project.stage[key];
      // Allow toggling view overlays in read-only locally without mutating saved project if readOnly
      if (ui.readOnly) {
        emit('stage-overlay');
      } else {
        markDirty('stage-overlay');
      }
    },

    // --- Scenes ---
    setActiveScene: function (sceneId) {
      if (ui.readOnly) return;
      ui.activeSceneId = sceneId;
      ui.activeBeatIndex = 0;
      ui.selected = null;
      ensureValidSceneAndBeat();
      emit('scene-change');
    },

    setActiveBeatIndex: function (idx) {
      const scene = this.getActiveScene();
      if (!scene) return;
      ui.activeBeatIndex = StageCraft.clamp(idx, 0, scene.beats.length - 1);
      ui.selected = null;
      emit('beat-change');
    },

    setSelected: function (sel) {
      if (isWriteBlocked() && sel) return;
      ui.selected = sel;
      emit('selection');
    },

    saveSceneDetails: function (data) {
      if (isWriteBlocked()) return;
      pushUndo();
      if (data.id) {
        const existing = project.scenes.find(function (s) {
          return s.id === data.id;
        });
        if (existing) {
          existing.title = data.title;
          existing.durationMin = Number(data.durationMin) || 20;
          existing.summary = data.summary || '';
          existing.characterIds = data.characterIds || [];
        }
      } else {
        const newId = StageCraft.uid('scn');
        const newScene = {
          id: newId,
          title: data.title || 'New Scene',
          summary: data.summary || '',
          durationMin: Number(data.durationMin) || 20,
          characterIds: data.characterIds || [],
          fixedProps: [],
          beats: [
            {
              id: StageCraft.uid('beat'),
              title: 'Opening Beat',
              voiceCue: '',
              lightCue: 'LX 1',
              durationMs: 1200,
              notes: '',
              characters: {},
              mobileProps: {}
            }
          ]
        };
        project.scenes.push(newScene);
        ui.activeSceneId = newId;
        ui.activeBeatIndex = 0;
      }
      markDirty('scene-save');
    },

    deleteScene: function (sceneId) {
      if (isWriteBlocked() || project.scenes.length <= 1) return;
      pushUndo();
      project.scenes = project.scenes.filter(function (s) {
        return s.id !== sceneId;
      });
      project.readingSessions.forEach(function (ses) {
        ses.sceneIds = (ses.sceneIds || []).filter(function (id) {
          return id !== sceneId;
        });
      });
      ensureValidSceneAndBeat();
      markDirty('scene-delete');
    },

    copyFixedPropsFromScene: function (sourceSceneId) {
      if (isWriteBlocked()) return;
      const target = this.getActiveScene();
      const source = project.scenes.find(function (s) {
        return s.id === sourceSceneId;
      });
      if (!target || !source || target.id === source.id) return;
      pushUndo();
      source.fixedProps.forEach(function (fp) {
        const copy = StageCraft.deepClone(fp);
        copy.id = StageCraft.uid('fp');
        target.fixedProps.push(copy);
      });
      markDirty('copy-fixed-props');
    },

    // --- Beats ---
    addBeat: function () {
      if (isWriteBlocked()) return;
      const scene = this.getActiveScene();
      if (!scene) return;
      pushUndo();
      const curr = this.getActiveBeat();
      const clonedChars = curr ? StageCraft.deepClone(curr.characters || {}) : {};
      Object.keys(clonedChars).forEach(function (cid) {
        clonedChars[cid].waypoints = [];
      });
      const newBeat = {
        id: StageCraft.uid('beat'),
        title: 'Beat ' + (scene.beats.length + 1),
        voiceCue: '',
        lightCue: curr ? curr.lightCue : '',
        durationMs: curr ? curr.durationMs : 1200,
        notes: '',
        characters: clonedChars,
        mobileProps: curr ? StageCraft.deepClone(curr.mobileProps || {}) : {}
      };
      const insertAt = ui.activeBeatIndex + 1;
      scene.beats.splice(insertAt, 0, newBeat);
      ui.activeBeatIndex = insertAt;
      ui.selected = null;
      markDirty('beat-add');
    },

    duplicateBeat: function (idx) {
      if (isWriteBlocked()) return;
      const scene = this.getActiveScene();
      if (!scene || !scene.beats[idx]) return;
      pushUndo();
      const copy = StageCraft.deepClone(scene.beats[idx]);
      copy.id = StageCraft.uid('beat');
      copy.title = copy.title + ' (Copy)';
      scene.beats.splice(idx + 1, 0, copy);
      ui.activeBeatIndex = idx + 1;
      ui.selected = null;
      markDirty('beat-dup');
    },

    moveBeat: function (idx, delta) {
      if (isWriteBlocked()) return;
      const scene = this.getActiveScene();
      if (!scene) return;
      const target = idx + delta;
      if (target < 0 || target >= scene.beats.length) return;
      pushUndo();
      const item = scene.beats.splice(idx, 1)[0];
      scene.beats.splice(target, 0, item);
      ui.activeBeatIndex = target;
      markDirty('beat-move');
    },

    deleteBeat: function (idx) {
      if (isWriteBlocked()) return;
      const scene = this.getActiveScene();
      if (!scene || scene.beats.length <= 1) return;
      pushUndo();
      scene.beats.splice(idx, 1);
      ui.activeBeatIndex = StageCraft.clamp(ui.activeBeatIndex, 0, scene.beats.length - 1);
      ui.selected = null;
      markDirty('beat-delete');
    },

    updateBeat: function (patch) {
      if (isWriteBlocked()) return;
      const beat = this.getActiveBeat();
      if (!beat) return;
      Object.assign(beat, patch);
      if (patch.durationMs != null) {
        beat.durationMs = StageCraft.clamp(Number(patch.durationMs) || 1200, 200, 6000);
      }
      markDirty('beat-update');
    },

    // --- Characters on Stage ---
    placeCharacterInBeat: function (charId) {
      if (isWriteBlocked()) return;
      const scene = this.getActiveScene();
      const beat = this.getActiveBeat();
      if (!scene || !beat) return;
      if (scene.characterIds.indexOf(charId) === -1) {
        scene.characterIds.push(charId);
      }
      if (!beat.characters[charId]) {
        pushUndo();
        const count = Object.keys(beat.characters).length;
        const w = project.stage.width;
        const d = project.stage.depth;
        beat.characters[charId] = {
          x: StageCraft.round2(StageCraft.clamp(w * 0.35 + (count % 4) * 1.1, 0.8, w - 0.8)),
          y: StageCraft.round2(StageCraft.clamp(d * 0.55 + Math.floor(count / 4) * 1.0, 0.8, d - 0.8)),
          walkAngle: 0,
          lookAngle: 0
        };
      }
      ui.selected = { type: 'character', id: charId };
      markDirty('char-place');
    },

    removeCharacterFromBeat: function (charId) {
      if (isWriteBlocked()) return;
      const beat = this.getActiveBeat();
      if (!beat || !beat.characters[charId]) return;
      pushUndo();
      delete beat.characters[charId];
      if (ui.selected && ui.selected.type === 'character' && ui.selected.id === charId) {
        ui.selected = null;
      }
      markDirty('char-remove');
    },

    beginStageDrag: function () {
      if (isWriteBlocked()) return;
      pushUndo();
    },

    updateCharacterInBeat: function (charId, patch, skipUndo, silent) {
      if (isWriteBlocked()) return;
      const beat = this.getActiveBeat();
      if (!beat || !beat.characters[charId]) return;
      if (!skipUndo) pushUndo();
      const c = beat.characters[charId];
      if (patch.x != null) c.x = StageCraft.round2(StageCraft.clamp(patch.x, 0.2, project.stage.width - 0.2));
      if (patch.y != null) c.y = StageCraft.round2(StageCraft.clamp(patch.y, 0.2, project.stage.depth - 0.2));
      if (patch.walkAngle != null) c.walkAngle = Math.round(StageCraft.normalizeAngle(patch.walkAngle));
      if (patch.lookAngle != null) c.lookAngle = Math.round(StageCraft.normalizeAngle(patch.lookAngle));
      if (patch.clearWaypoints) c.waypoints = [];
      markDirty('char-update', silent);
    },

    addCharacterWaypoint: function (charId) {
      if (isWriteBlocked()) return 0;
      const scene = this.getActiveScene();
      const beat = this.getActiveBeat();
      if (!scene || !beat || ui.activeBeatIndex <= 0) return 0;
      const prevBeat = scene.beats[ui.activeBeatIndex - 1];
      const prev = prevBeat && prevBeat.characters ? prevBeat.characters[charId] : null;
      const curr = beat.characters ? beat.characters[charId] : null;
      if (!prev || !curr) return 0;
      const wps = curr.waypoints || [];
      const lastAnchor = wps.length ? wps[wps.length - 1] : prev;
      if (Math.hypot(curr.x - lastAnchor.x, curr.y - lastAnchor.y) < 0.08) return 0;
      pushUndo();
      curr.waypoints = wps.concat([{ x: curr.x, y: curr.y }]);
      markDirty('waypoint-add');
      return curr.waypoints.length;
    },

    updateCharacterWaypoint: function (charId, wpIndex, patch, skipUndo, silent) {
      if (isWriteBlocked()) return;
      const beat = this.getActiveBeat();
      const curr = beat && beat.characters ? beat.characters[charId] : null;
      if (!curr || !curr.waypoints || !curr.waypoints[wpIndex]) return;
      if (!skipUndo) pushUndo();
      const wp = curr.waypoints[wpIndex];
      if (patch.x != null) wp.x = StageCraft.round2(StageCraft.clamp(patch.x, 0.2, project.stage.width - 0.2));
      if (patch.y != null) wp.y = StageCraft.round2(StageCraft.clamp(patch.y, 0.2, project.stage.depth - 0.2));
      markDirty('waypoint-update', silent);
    },

    removeCharacterWaypoint: function (charId, wpIndex) {
      if (isWriteBlocked()) return;
      const beat = this.getActiveBeat();
      const curr = beat && beat.characters ? beat.characters[charId] : null;
      if (!curr || !curr.waypoints || !curr.waypoints[wpIndex]) return;
      pushUndo();
      curr.waypoints.splice(wpIndex, 1);
      markDirty('waypoint-remove');
    },

    clearCharacterWaypoints: function (charId) {
      if (isWriteBlocked()) return;
      const beat = this.getActiveBeat();
      const curr = beat && beat.characters ? beat.characters[charId] : null;
      if (!curr || !curr.waypoints || !curr.waypoints.length) return;
      pushUndo();
      curr.waypoints = [];
      markDirty('waypoint-clear');
    },

    alignCharacterWalkToNextBeat: function (charId) {
      if (isWriteBlocked()) return;
      const scene = this.getActiveScene();
      if (!scene) return;
      const curr = scene.beats[ui.activeBeatIndex];
      const next = scene.beats[ui.activeBeatIndex + 1];
      if (!curr || !next || !curr.characters[charId] || !next.characters[charId]) return;
      const dx = next.characters[charId].x - curr.characters[charId].x;
      const dy = next.characters[charId].y - curr.characters[charId].y;
      if (Math.hypot(dx, dy) < 0.05) return;
      pushUndo();
      curr.characters[charId].walkAngle = StageCraft.vectorToAngle(dx, dy);
      markDirty('char-align');
    },

    lookCharacterAtTarget: function (charId, targetCharId) {
      if (isWriteBlocked()) return;
      const beat = this.getActiveBeat();
      if (!beat || !beat.characters[charId] || !beat.characters[targetCharId]) return;
      const a = beat.characters[charId];
      const b = beat.characters[targetCharId];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      if (Math.hypot(dx, dy) < 0.05) return;
      pushUndo();
      a.lookAngle = StageCraft.vectorToAngle(dx, dy);
      markDirty('char-look');
    },

    // --- Fixed Props ---
    addFixedProp: function (shape) {
      if (isWriteBlocked()) return;
      const scene = this.getActiveScene();
      if (!scene) return;
      pushUndo();
      const id = StageCraft.uid('fp');
      const labels = {
        rect: 'Platform / Table',
        ellipse: 'Round Table',
        triangle: 'Wedge / Pillar',
        lshape: 'L-Set Piece',
        arch: 'Archway',
        line: 'Wall / Flat'
      };
      const isLine = shape === 'line';
      const prop = {
        id: id,
        label: labels[shape] || 'Set Piece',
        shape: shape || 'rect',
        x: StageCraft.round2(project.stage.width / 2),
        y: StageCraft.round2(project.stage.depth / 2),
        width: isLine ? 3.5 : 1.8,
        height: isLine ? 0.35 : 1.2,
        rotation: 0,
        color: '#64748b',
        locked: false
      };
      scene.fixedProps.push(prop);
      ui.selected = { type: 'fixedProp', id: id };
      markDirty('fp-add');
    },

    updateFixedProp: function (propId, patch, skipUndo, silent) {
      if (isWriteBlocked()) return;
      const scene = this.getActiveScene();
      if (!scene) return;
      const fp = scene.fixedProps.find(function (p) {
        return p.id === propId;
      });
      if (!fp) return;
      if (!skipUndo) pushUndo();
      Object.assign(fp, patch);
      fp.x = StageCraft.round2(StageCraft.clamp(Number(fp.x) || 0, 0.2, project.stage.width - 0.2));
      fp.y = StageCraft.round2(StageCraft.clamp(Number(fp.y) || 0, 0.2, project.stage.depth - 0.2));
      fp.width = StageCraft.round2(StageCraft.clamp(Number(fp.width) || 1, 0.3, project.stage.width));
      fp.height = StageCraft.round2(StageCraft.clamp(Number(fp.height) || 1, 0.2, project.stage.depth));
      fp.rotation = Math.round(StageCraft.normalizeAngle(Number(fp.rotation) || 0));
      markDirty('fp-update', silent);
    },

    deleteFixedProp: function (propId) {
      if (isWriteBlocked()) return;
      const scene = this.getActiveScene();
      if (!scene) return;
      pushUndo();
      scene.fixedProps = scene.fixedProps.filter(function (p) {
        return p.id !== propId;
      });
      if (ui.selected && ui.selected.type === 'fixedProp' && ui.selected.id === propId) {
        ui.selected = null;
      }
      markDirty('fp-delete');
    },

    // --- Mobile Props ---
    addMobileProp: function (iconKey, label) {
      if (isWriteBlocked()) return;
      const beat = this.getActiveBeat();
      if (!beat) return;
      pushUndo();
      const id = StageCraft.uid('mp');
      const iconMeta = StageCraft.PROP_ICONS[iconKey] || StageCraft.PROP_ICONS.crate;
      beat.mobileProps = beat.mobileProps || {};
      beat.mobileProps[id] = {
        label: label || iconMeta.label,
        icon: iconKey || 'crate',
        x: StageCraft.round2(project.stage.width / 2),
        y: StageCraft.round2(project.stage.depth / 2),
        rotation: 0,
        color: '#e8a838',
        size: 0.55
      };
      ui.selected = { type: 'mobileProp', id: id };
      markDirty('mp-add');
    },

    updateMobileProp: function (propId, patch, skipUndo, silent, propagateMeta) {
      if (isWriteBlocked()) return;
      const scene = this.getActiveScene();
      const beat = this.getActiveBeat();
      if (!beat || !beat.mobileProps || !beat.mobileProps[propId]) return;
      if (!skipUndo) pushUndo();
      const mp = beat.mobileProps[propId];
      Object.assign(mp, patch);
      mp.x = StageCraft.round2(StageCraft.clamp(Number(mp.x) || 0, 0.2, project.stage.width - 0.2));
      mp.y = StageCraft.round2(StageCraft.clamp(Number(mp.y) || 0, 0.2, project.stage.depth - 0.2));
      mp.size = StageCraft.round2(StageCraft.clamp(Number(mp.size) || 0.55, 0.3, 1.5));
      mp.rotation = Math.round(StageCraft.normalizeAngle(Number(mp.rotation) || 0));

      if (propagateMeta && scene) {
        scene.beats.forEach(function (b) {
          if (b.mobileProps && b.mobileProps[propId]) {
            b.mobileProps[propId].label = mp.label;
            b.mobileProps[propId].icon = mp.icon;
            b.mobileProps[propId].color = mp.color;
            b.mobileProps[propId].size = mp.size;
          }
        });
      }
      markDirty('mp-update', silent);
    },

    deleteMobileProp: function (propId, allBeats) {
      if (isWriteBlocked()) return;
      const scene = this.getActiveScene();
      const beat = this.getActiveBeat();
      if (!beat) return;
      pushUndo();
      if (allBeats && scene) {
        scene.beats.forEach(function (b) {
          if (b.mobileProps) delete b.mobileProps[propId];
        });
      } else if (beat.mobileProps) {
        delete beat.mobileProps[propId];
      }
      if (ui.selected && ui.selected.type === 'mobileProp' && ui.selected.id === propId) {
        ui.selected = null;
      }
      markDirty('mp-delete');
    },

    // --- Cast, Actors, Availability ---
    saveCharacter: function (data) {
      if (isWriteBlocked()) return;
      let actorId = data.actorId;
      if (actorId === '__new__' && data.newActorName && data.newActorName.trim()) {
        const newActor = { id: StageCraft.uid('act'), name: data.newActorName.trim() };
        project.actors.push(newActor);
        actorId = newActor.id;
      } else if (actorId === '__none__') {
        actorId = '';
      }

      if (data.id) {
        const ch = project.characters.find(function (c) {
          return c.id === data.id;
        });
        if (ch) {
          ch.name = data.name.trim();
          ch.color = data.color;
          ch.actorId = actorId;
        }
      } else {
        const newChar = {
          id: StageCraft.uid('chr'),
          name: data.name.trim(),
          color: data.color,
          actorId: actorId
        };
        project.characters.push(newChar);
      }
      markDirty('cast-save');
    },

    deleteCharacter: function (charId) {
      if (isWriteBlocked()) return;
      project.characters = project.characters.filter(function (c) {
        return c.id !== charId;
      });
      project.scenes.forEach(function (s) {
        s.characterIds = (s.characterIds || []).filter(function (id) {
          return id !== charId;
        });
        s.beats.forEach(function (b) {
          if (b.characters) delete b.characters[charId];
        });
      });
      if (ui.selected && ui.selected.type === 'character' && ui.selected.id === charId) {
        ui.selected = null;
      }
      markDirty('cast-delete');
    },

    addActor: function (name) {
      if (isWriteBlocked()) return;
      const trimmed = (name || '').trim();
      if (!trimmed) return;
      project.actors.push({ id: StageCraft.uid('act'), name: trimmed });
      markDirty('actor-add');
    },

    renameActor: function (actorId, name) {
      if (isWriteBlocked()) return;
      const a = project.actors.find(function (x) {
        return x.id === actorId;
      });
      if (!a) return;
      a.name = (name || '').trim() || a.name;
      markDirty('actor-rename');
    },

    deleteActor: function (actorId) {
      if (isWriteBlocked()) return;
      project.actors = project.actors.filter(function (a) {
        return a.id !== actorId;
      });
      delete project.availability[actorId];
      project.characters.forEach(function (c) {
        if (c.actorId === actorId) c.actorId = '';
      });
      markDirty('actor-delete');
    },

    addAvailabilityDate: function (date, time, label) {
      if (isWriteBlocked()) return;
      if (!date) return;
      project.availabilityDates.push({
        id: StageCraft.uid('dt'),
        date: date,
        time: time || '18:30',
        label: (label || '').trim()
      });
      project.availabilityDates.sort(function (a, b) {
        return (a.date + a.time).localeCompare(b.date + b.time);
      });
      markDirty('avail-date-add');
    },

    removeAvailabilityDate: function (dateId) {
      if (isWriteBlocked()) return;
      project.availabilityDates = project.availabilityDates.filter(function (d) {
        return d.id !== dateId;
      });
      Object.keys(project.availability || {}).forEach(function (aid) {
        delete project.availability[aid][dateId];
      });
      project.readingSessions = project.readingSessions.filter(function (s) {
        return s.dateId !== dateId;
      });
      markDirty('avail-date-remove');
    },

    cycleAvailability: function (actorId, dateId) {
      if (isWriteBlocked()) return;
      const order = ['available', 'maybe', 'unavailable'];
      project.availability[actorId] = project.availability[actorId] || {};
      const curr = project.availability[actorId][dateId] || 'available';
      const next = order[(order.indexOf(curr) + 1) % order.length];
      project.availability[actorId][dateId] = next;
      markDirty('avail-toggle');
    },

    toggleSceneCharacter: function (sceneId, charId) {
      if (isWriteBlocked()) return;
      const scene = project.scenes.find(function (s) {
        return s.id === sceneId;
      });
      if (!scene) return;
      scene.characterIds = scene.characterIds || [];
      const idx = scene.characterIds.indexOf(charId);
      if (idx === -1) scene.characterIds.push(charId);
      else scene.characterIds.splice(idx, 1);
      markDirty('scene-chars');
    },

    // --- Reading Sessions ---
    addReadingSession: function (dateId, title, sceneIds) {
      if (isWriteBlocked()) return;
      project.readingSessions.push({
        id: StageCraft.uid('ses'),
        dateId: dateId,
        title: (title || 'Script Reading Session').trim(),
        sceneIds: sceneIds || []
      });
      markDirty('session-add');
    },

    updateReadingSession: function (sessionId, patch) {
      if (isWriteBlocked()) return;
      const ses = project.readingSessions.find(function (s) {
        return s.id === sessionId;
      });
      if (!ses) return;
      Object.assign(ses, patch);
      markDirty('session-update');
    },

    deleteReadingSession: function (sessionId) {
      if (isWriteBlocked()) return;
      project.readingSessions = project.readingSessions.filter(function (s) {
        return s.id !== sessionId;
      });
      markDirty('session-delete');
    },

    getSceneReadiness: function (sceneId, dateId) {
      const scene = project.scenes.find(function (s) {
        return s.id === sceneId;
      });
      if (!scene) return { status: 'ready', pct: 100, missing: [], maybe: [] };
      const reqChars = scene.characterIds || [];
      if (reqChars.length === 0) return { status: 'ready', pct: 100, missing: [], maybe: [] };

      const missing = [];
      const maybe = [];
      let availableCount = 0;

      reqChars.forEach(function (cid) {
        const ch = project.characters.find(function (c) {
          return c.id === cid;
        });
        if (!ch || !ch.actorId) {
          missing.push((ch ? ch.name : cid) + ' (unassigned)');
          return;
        }
        const actor = project.actors.find(function (a) {
          return a.id === ch.actorId;
        });
        const actorAvail = (project.availability[ch.actorId] || {})[dateId] || 'available';
        if (actorAvail === 'available') {
          availableCount++;
        } else if (actorAvail === 'maybe') {
          maybe.push(ch.name + ' (' + (actor ? actor.name : '') + ')');
        } else {
          missing.push(ch.name + ' (' + (actor ? actor.name : '') + ')');
        }
      });

      const pct = Math.round(((availableCount + maybe.length * 0.5) / reqChars.length) * 100);
      let status = 'ready';
      if (missing.length > 0) status = 'conflict';
      else if (maybe.length > 0) status = 'maybe';

      return { status: status, pct: pct, missing: missing, maybe: maybe };
    },

    autoSuggestReadingSchedule: function () {
      if (isWriteBlocked()) return 0;
      if (!project.availabilityDates.length || !project.scenes.length) return 0;

      const scheduledScenes = {};
      project.readingSessions.forEach(function (ses) {
        (ses.sceneIds || []).forEach(function (sid) {
          scheduledScenes[sid] = true;
        });
      });

      const unscheduled = project.scenes.filter(function (s) {
        return !scheduledScenes[s.id];
      });
      if (unscheduled.length === 0) return 0;

      // Track minutes already booked per dateId
      const loadByDate = {};
      project.availabilityDates.forEach(function (d) {
        loadByDate[d.id] = 0;
      });
      project.readingSessions.forEach(function (ses) {
        const mins = (ses.sceneIds || []).reduce(function (acc, sid) {
          const sc = project.scenes.find(function (x) {
            return x.id === sid;
          });
          return acc + (sc ? Number(sc.durationMin) || 20 : 20);
        }, 0);
        loadByDate[ses.dateId] = (loadByDate[ses.dateId] || 0) + mins;
      });

      let assignedCount = 0;
      const assignmentsByDate = {};

      unscheduled.forEach(function (scene) {
        let bestDate = null;
        let bestScore = -Infinity;

        project.availabilityDates.forEach(function (dt) {
          const r = Store.getSceneReadiness(scene.id, dt.id);
          let score = r.pct;
          if (r.status === 'ready') score += 200;
          else if (r.status === 'maybe') score += 80;
          // Prefer dates with lighter load to balance sessions
          score -= (loadByDate[dt.id] || 0) * 0.5;
          if (score > bestScore) {
            bestScore = score;
            bestDate = dt;
          }
        });

        if (bestDate) {
          assignmentsByDate[bestDate.id] = assignmentsByDate[bestDate.id] || [];
          assignmentsByDate[bestDate.id].push(scene.id);
          loadByDate[bestDate.id] = (loadByDate[bestDate.id] || 0) + (Number(scene.durationMin) || 20);
          assignedCount++;
        }
      });

      Object.keys(assignmentsByDate).forEach(function (dateId) {
        const dt = project.availabilityDates.find(function (d) {
          return d.id === dateId;
        });
        const existing = project.readingSessions.find(function (s) {
          return s.dateId === dateId;
        });
        if (existing) {
          assignmentsByDate[dateId].forEach(function (sid) {
            if (existing.sceneIds.indexOf(sid) === -1) existing.sceneIds.push(sid);
          });
        } else {
          project.readingSessions.push({
            id: StageCraft.uid('ses'),
            dateId: dateId,
            title: (dt && dt.label ? dt.label : StageCraft.formatDateLabel(dt.date)) + ' Reading',
            sceneIds: assignmentsByDate[dateId]
          });
        }
      });

      if (assignedCount > 0) markDirty('auto-schedule');
      return assignedCount;
    },

    // --- Notes ---
    addNote: function (data) {
      if (isWriteBlocked()) return null;
      const note = {
        id: StageCraft.uid('note'),
        title: (data && data.title ? data.title : 'New Rehearsal Note').trim(),
        category: (data && data.category) || 'Blocking',
        sceneId: (data && data.sceneId) || '',
        updatedAt: new Date().toISOString(),
        content: (data && data.content) || ''
      };
      project.notes.unshift(note);
      markDirty('note-add');
      return note.id;
    },

    updateNote: function (noteId, patch) {
      if (isWriteBlocked()) return;
      const note = project.notes.find(function (n) {
        return n.id === noteId;
      });
      if (!note) return;
      Object.assign(note, patch);
      note.updatedAt = new Date().toISOString();
      markDirty('note-update');
    },

    deleteNote: function (noteId) {
      if (isWriteBlocked()) return;
      project.notes = project.notes.filter(function (n) {
        return n.id !== noteId;
      });
      markDirty('note-delete');
    },

    // --- Script & Cue Linking ---
    setScript: function (text, filename) {
      if (isWriteBlocked()) return;
      project.script = {
        filename: filename != null ? filename : ((project.script && project.script.filename) || 'script.fountain'),
        text: String(text || '')
      };
      markDirty('script-update');
    },

    toggleHighlightCharacter: function (charKey) {
      const key = String(charKey || '').trim().toUpperCase();
      if (!key) return;
      if (ui.highlightedCharacters[key]) {
        delete ui.highlightedCharacters[key];
      } else {
        ui.highlightedCharacters[key] = true;
      }
      emit('script-highlight');
    },

    clearHighlightedCharacters: function () {
      ui.highlightedCharacters = {};
      emit('script-highlight');
    },

    setDimUnhighlighted: function (flag) {
      ui.dimUnhighlighted = !!flag;
      emit('script-highlight');
    },

    setDirectorCursorIndex: function (idx) {
      ui.directorCursorIndex = Math.max(0, Number(idx) || 0);
      emit('director-cursor');
    },

    setDirectorStepMode: function (mode) {
      ui.directorStepMode = mode === 'cues' ? 'cues' : 'all';
      emit('director-mode');
    },

    linkBeatToScriptCue: function (scriptCueId, voiceCueText) {
      if (isWriteBlocked()) return;
      const beat = this.getActiveBeat();
      if (!beat) return;
      pushUndo();
      beat.scriptCueId = scriptCueId || '';
      if (voiceCueText != null) {
        beat.voiceCue = voiceCueText;
      }
      markDirty('beat-script-link');
    },

    unlinkBeatScriptCue: function () {
      if (isWriteBlocked()) return;
      const beat = this.getActiveBeat();
      if (!beat) return;
      pushUndo();
      beat.scriptCueId = '';
      markDirty('beat-script-unlink');
    },

    getBeatLinksByScriptId: function () {
      const map = {};
      if (!project || !project.scenes) return map;
      project.scenes.forEach(function (scene) {
        (scene.beats || []).forEach(function (beat, idx) {
          if (!beat.scriptCueId) return;
          map[beat.scriptCueId] = map[beat.scriptCueId] || [];
          map[beat.scriptCueId].push({
            sceneId: scene.id,
            sceneTitle: scene.title,
            beatId: beat.id,
            beatIndex: idx,
            beatTitle: beat.title,
            lightCue: beat.lightCue || '',
            voiceCue: beat.voiceCue || ''
          });
        });
      });
      return map;
    },

    analyzeScriptImport: function (parsed) {
      const p = parsed || { scenes: [], characters: [] };
      const existingCharMap = {};
      (project.characters || []).forEach(function (c) {
        const key = String(c.name || '').trim().toUpperCase();
        if (key) existingCharMap[key] = c;
      });

      const existingSceneNorms = {};
      (project.scenes || []).forEach(function (s) {
        if (s.scriptHeading) {
          existingSceneNorms[StageCraft.Fountain.normalizeHeading(s.scriptHeading)] = true;
        }
        if (s.title) {
          existingSceneNorms[StageCraft.Fountain.normalizeHeading(s.title)] = true;
        }
      });

      const missingCharacters = (p.characters || []).filter(function (ck) {
        return !existingCharMap[String(ck || '').trim().toUpperCase()];
      });

      const missingScenes = (p.scenes || []).filter(function (sc) {
        return !existingSceneNorms[sc.normalizedHeading];
      });

      return {
        totalScenes: (p.scenes || []).length,
        missingScenes: missingScenes,
        totalCharacters: (p.characters || []).length,
        missingCharacters: missingCharacters
      };
    },

    importScriptEntities: function (opts) {
      if (isWriteBlocked()) return { createdCharacters: 0, createdScenes: 0 };
      const characterKeys = (opts && opts.characterKeys) || [];
      const scenesToCreate = (opts && opts.scenes) || [];
      if (!characterKeys.length && !scenesToCreate.length) {
        return { createdCharacters: 0, createdScenes: 0 };
      }

      pushUndo();

      const charByUpper = {};
      const usedColors = {};
      (project.characters || []).forEach(function (c) {
        const key = String(c.name || '').trim().toUpperCase();
        if (key) charByUpper[key] = c;
        if (c.color) usedColors[c.color] = true;
      });

      let createdCharacters = 0;
      characterKeys.forEach(function (ck) {
        const upper = String(ck || '').trim().toUpperCase();
        if (!upper || charByUpper[upper]) return;
        const color =
          StageCraft.CHARACTER_COLORS.find(function (col) { return !usedColors[col]; }) ||
          StageCraft.CHARACTER_COLORS[(project.characters.length) % StageCraft.CHARACTER_COLORS.length];
        usedColors[color] = true;
        const newChar = {
          id: StageCraft.uid('chr'),
          name: StageCraft.Fountain.toTitleCaseName(upper),
          color: color,
          actorId: ''
        };
        project.characters.push(newChar);
        charByUpper[upper] = newChar;
        createdCharacters++;
      });

      const existingSceneNorms = {};
      (project.scenes || []).forEach(function (s) {
        if (s.scriptHeading) existingSceneNorms[StageCraft.Fountain.normalizeHeading(s.scriptHeading)] = true;
        if (s.title) existingSceneNorms[StageCraft.Fountain.normalizeHeading(s.title)] = true;
      });

      let createdScenes = 0;
      scenesToCreate.forEach(function (sc) {
        if (!sc || !sc.normalizedHeading || existingSceneNorms[sc.normalizedHeading]) return;
        existingSceneNorms[sc.normalizedHeading] = true;
        const charIds = [];
        (sc.characterKeys || []).forEach(function (ck) {
          const ch = charByUpper[String(ck || '').trim().toUpperCase()];
          if (ch && charIds.indexOf(ch.id) === -1) charIds.push(ch.id);
        });
        const newScene = {
          id: StageCraft.uid('scn'),
          title: sc.heading,
          scriptHeading: sc.normalizedHeading,
          summary: '',
          durationMin: 20,
          characterIds: charIds,
          fixedProps: [],
          beats: [
            {
              id: StageCraft.uid('beat'),
              title: 'Opening Beat',
              voiceCue: sc.firstCuePreview || '',
              lightCue: 'LX 1',
              durationMs: 1200,
              notes: '',
              scriptCueId: sc.firstCueId || '',
              characters: {},
              mobileProps: {}
            }
          ]
        };
        project.scenes.push(newScene);
        createdScenes++;
      });

      if (createdCharacters > 0 || createdScenes > 0) {
        markDirty('script-entities-import');
      }
      return { createdCharacters: createdCharacters, createdScenes: createdScenes };
    }
  };

  StageCraft.Store = Store;
})(window);
