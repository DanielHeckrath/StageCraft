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
    hideHighlightedLines: false,
    scriptCursorIndex: 0,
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

  function sortReadingSessionsInPlace() {
    if (!project || !Array.isArray(project.readingSessions) || project.readingSessions.length <= 1) return;
    const dateById = {};
    (project.availabilityDates || []).forEach(function (dt) {
      dateById[dt.id] = dt;
    });
    const origIndex = {};
    project.readingSessions.forEach(function (ses, idx) {
      origIndex[ses.id] = idx;
    });
    const cmpDates = StageCraft.Nuudle
      ? StageCraft.Nuudle.compareDates
      : function (a, b) {
          return (String(a.date || '') + String(a.time || '')).localeCompare(String(b.date || '') + String(b.time || ''));
        };

    project.readingSessions.sort(function (a, b) {
      const dtA = dateById[a.dateId];
      const dtB = dateById[b.dateId];
      if (dtA && dtB) {
        const dCmp = cmpDates(dtA, dtB);
        if (dCmp !== 0) return dCmp;
      } else if (dtA && !dtB) {
        return -1;
      } else if (!dtA && dtB) {
        return 1;
      }
      const titleCmp = String(a.title || '').localeCompare(String(b.title || ''));
      if (titleCmp !== 0) return titleCmp;
      return (origIndex[a.id] || 0) - (origIndex[b.id] || 0);
    });
  }

  function ensureRehearsalPlan() {
    if (!project) return null;
    const def = StageCraft.createDefaultRehearsalPlan();
    if (!project.rehearsalPlan || typeof project.rehearsalPlan !== 'object') {
      project.rehearsalPlan = def;
    } else {
      const rp = project.rehearsalPlan;
      const nextDefaults = {};
      const nextMults = {};
      StageCraft.REHEARSAL_TYPES.forEach(function (t) {
        const raw = rp.defaultTargets && rp.defaultTargets[t.id];
        nextDefaults[t.id] = raw != null && !isNaN(Number(raw))
          ? StageCraft.clamp(Math.round(Number(raw)), 0, 20)
          : t.defaultTarget;
        const rawMult = rp.defaultDurationMultipliers && rp.defaultDurationMultipliers[t.id];
        nextMults[t.id] = rawMult != null && !isNaN(Number(rawMult)) && Number(rawMult) > 0
          ? StageCraft.round2(StageCraft.clamp(Number(rawMult), 0.25, 10))
          : t.defaultDurationMultiplier;
      });
      rp.defaultTargets = nextDefaults;
      rp.defaultDurationMultipliers = nextMults;
      rp.sceneTargets = rp.sceneTargets && typeof rp.sceneTargets === 'object' ? rp.sceneTargets : {};
      rp.sceneDurations = rp.sceneDurations && typeof rp.sceneDurations === 'object' ? rp.sceneDurations : {};
      rp.sceneProgress = rp.sceneProgress && typeof rp.sceneProgress === 'object' ? rp.sceneProgress : {};
    }
    project.readingSessions = Array.isArray(project.readingSessions) ? project.readingSessions : [];
    project.readingSessions.forEach(function (ses) {
      ses.type = StageCraft.getRehearsalType(ses.type).id;
      ses.sceneIds = Array.isArray(ses.sceneIds) ? ses.sceneIds : [];
      ses.completedSceneIds = Array.isArray(ses.completedSceneIds)
        ? ses.completedSceneIds.filter(function (sid) {
            return ses.sceneIds.indexOf(sid) !== -1;
          })
        : [];
    });
    return project.rehearsalPlan;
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
      ui.scriptCursorIndex = 0;
      ui.highlightedCharacters = {};
      ui.hideHighlightedLines = false;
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
      ensureRehearsalPlan();
      sortReadingSessionsInPlace();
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
      ensureRehearsalPlan();
      sortReadingSessionsInPlace();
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
      ensureRehearsalPlan();
      sortReadingSessionsInPlace();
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
      ensureRehearsalPlan();
      sortReadingSessionsInPlace();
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
      ensureRehearsalPlan();
      sortReadingSessionsInPlace();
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
      if (isWriteBlocked()) return null;
      pushUndo();
      let savedId = data.id || null;
      if (data.id) {
        const existing = project.scenes.find(function (s) {
          return s.id === data.id;
        });
        if (existing) {
          existing.title = data.title;
          existing.durationMin = Number(data.durationMin) || 20;
          existing.summary = data.summary || '';
          existing.characterIds = data.characterIds || [];
          savedId = existing.id;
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
        savedId = newId;
      }
      markDirty('scene-save');
      return savedId;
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
        ses.completedSceneIds = (ses.completedSceneIds || []).filter(function (id) {
          return id !== sceneId;
        });
      });
      if (project.rehearsalPlan) {
        if (project.rehearsalPlan.sceneTargets) delete project.rehearsalPlan.sceneTargets[sceneId];
        if (project.rehearsalPlan.sceneDurations) delete project.rehearsalPlan.sceneDurations[sceneId];
        if (project.rehearsalPlan.sceneProgress) delete project.rehearsalPlan.sceneProgress[sceneId];
      }
      ensureValidSceneAndBeat();
      ensureRehearsalPlan();
      sortReadingSessionsInPlace();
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
      project.availabilityDates.sort(
        StageCraft.Nuudle
          ? StageCraft.Nuudle.compareDates
          : function (a, b) {
              return (a.date + (a.time || '')).localeCompare(b.date + (b.time || ''));
            }
      );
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
      const order = ['available', 'maybe', 'unavailable', 'unknown'];
      project.availability[actorId] = project.availability[actorId] || {};
      const curr = project.availability[actorId][dateId] || 'available';
      const idx = order.indexOf(curr);
      const next = idx === -1 ? 'available' : order[(idx + 1) % order.length];
      project.availability[actorId][dateId] = next;
      markDirty('avail-toggle');
    },

    importNuudleAvailability: function (payload) {
      if (isWriteBlocked() || !payload) return null;
      const dates = Array.isArray(payload.dates) ? payload.dates : [];
      const mappings = Array.isArray(payload.mappings) ? payload.mappings : [];
      if (!dates.length) return null;

      project.actors = project.actors || [];
      project.availabilityDates = project.availabilityDates || [];
      project.availability = project.availability || {};

      const existingActorIds = project.actors.map(function (a) { return a.id; });
      const existingDateIds = project.availabilityDates.map(function (d) { return d.id; });

      const slotKeyFn = StageCraft.Nuudle
        ? StageCraft.Nuudle.dateSlotKey
        : function (d, t) { return String(d || '').trim() + '|' + String(t || '').trim().toLowerCase(); };

      const existingBySlot = {};
      project.availabilityDates.forEach(function (dt) {
        const k = slotKeyFn(dt.date, dt.time);
        if (!existingBySlot[k]) existingBySlot[k] = dt;
      });

      const dateIdByKey = {};
      const newlyAddedDateIds = [];
      let addedDates = 0;
      let updatedDates = 0;

      dates.forEach(function (d) {
        const key = d.key || slotKeyFn(d.date, d.time);
        if (existingBySlot[key]) {
          dateIdByKey[key] = existingBySlot[key].id;
          updatedDates++;
        } else {
          const newId = StageCraft.uid('dt');
          const newDt = {
            id: newId,
            date: d.date,
            time: d.time || '',
            label: (d.label || '').trim()
          };
          project.availabilityDates.push(newDt);
          existingBySlot[key] = newDt;
          dateIdByKey[key] = newId;
          newlyAddedDateIds.push(newId);
          addedDates++;
        }
      });

      project.availabilityDates.sort(
        StageCraft.Nuudle
          ? StageCraft.Nuudle.compareDates
          : function (a, b) {
              return (a.date + (a.time || '')).localeCompare(b.date + (b.time || ''));
            }
      );

      const newlyCreatedActorIds = [];
      const matchedActorSet = {};
      let createdActors = 0;
      let matchedActors = 0;
      let skippedRows = 0;
      let updatedCells = 0;

      function ensureAlias(actor, aliasName) {
        const trimmedAlias = String(aliasName || '').trim();
        if (!trimmedAlias) return;
        if (String(actor.name || '').trim().toLowerCase() === trimmedAlias.toLowerCase()) return;
        actor.aliases = Array.isArray(actor.aliases) ? actor.aliases : [];
        const hasAlias = actor.aliases.some(function (al) {
          return String(al || '').trim().toLowerCase() === trimmedAlias.toLowerCase();
        });
        if (!hasAlias) actor.aliases.push(trimmedAlias);
      }

      mappings.forEach(function (m) {
        if (!m || m.action === 'skip') {
          skippedRows++;
          return;
        }

        let targetActor = null;
        if (m.action === 'match') {
          targetActor = project.actors.find(function (a) { return a.id === m.actorId; });
          if (!targetActor) {
            skippedRows++;
            return;
          }
          ensureAlias(targetActor, m.csvName);
          if (!matchedActorSet[targetActor.id]) {
            matchedActorSet[targetActor.id] = true;
            matchedActors++;
          }
        } else if (m.action === 'create') {
          const name = String(m.newActorName || m.csvName || '').trim();
          if (!name) {
            skippedRows++;
            return;
          }
          targetActor = {
            id: StageCraft.uid('act'),
            name: name
          };
          ensureAlias(targetActor, m.csvName);
          project.actors.push(targetActor);
          newlyCreatedActorIds.push(targetActor.id);
          matchedActorSet[targetActor.id] = true;
          createdActors++;
        } else {
          skippedRows++;
          return;
        }

        project.availability[targetActor.id] = project.availability[targetActor.id] || {};
        const answers = m.answers || {};
        dates.forEach(function (d) {
          const key = d.key || slotKeyFn(d.date, d.time);
          const dateId = dateIdByKey[key];
          if (!dateId) return;
          const status = Object.prototype.hasOwnProperty.call(answers, key) ? answers[key] : 'unknown';
          project.availability[targetActor.id][dateId] = status;
          updatedCells++;
        });
      });

      // Fill cross-batch gaps with 'unknown' rather than defaulting to 'available'
      newlyCreatedActorIds.forEach(function (aid) {
        project.availability[aid] = project.availability[aid] || {};
        existingDateIds.forEach(function (did) {
          if (project.availability[aid][did] == null) {
            project.availability[aid][did] = 'unknown';
          }
        });
      });

      existingActorIds.forEach(function (aid) {
        if (matchedActorSet[aid]) return;
        project.availability[aid] = project.availability[aid] || {};
        newlyAddedDateIds.forEach(function (did) {
          if (project.availability[aid][did] == null) {
            project.availability[aid][did] = 'unknown';
          }
        });
      });

      markDirty('nuudle-import');
      return {
        addedDates: addedDates,
        updatedDates: updatedDates,
        createdActors: createdActors,
        matchedActors: matchedActors,
        skippedRows: skippedRows,
        updatedCells: updatedCells
      };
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

    // --- Rehearsal Sessions, Stage Targets & Progress ---
    getRehearsalTarget: function (sceneId, stageId) {
      const plan = ensureRehearsalPlan();
      const validStage = StageCraft.getRehearsalType(stageId).id;
      const perScene = plan && plan.sceneTargets && plan.sceneTargets[sceneId];
      if (perScene && perScene[validStage] != null && !isNaN(Number(perScene[validStage]))) {
        return StageCraft.clamp(Math.round(Number(perScene[validStage])), 0, 20);
      }
      return plan ? (plan.defaultTargets[validStage] || 0) : StageCraft.getRehearsalType(validStage).defaultTarget;
    },

    hasCustomSceneTarget: function (sceneId, stageId) {
      const plan = ensureRehearsalPlan();
      const validStage = StageCraft.getRehearsalType(stageId).id;
      const perScene = plan && plan.sceneTargets && plan.sceneTargets[sceneId];
      return !!(perScene && perScene[validStage] != null);
    },

    hasAnyCustomSceneTargets: function () {
      const plan = ensureRehearsalPlan();
      const tMap = (plan && plan.sceneTargets) || {};
      const dMap = (plan && plan.sceneDurations) || {};
      const hasTargets = Object.keys(tMap).some(function (sid) {
        return tMap[sid] && Object.keys(tMap[sid]).length > 0;
      });
      if (hasTargets) return true;
      return Object.keys(dMap).some(function (sid) {
        return dMap[sid] && Object.keys(dMap[sid]).length > 0;
      });
    },

    getDefaultStageDuration: function (sceneId, stageId) {
      const plan = ensureRehearsalPlan();
      const validStage = StageCraft.getRehearsalType(stageId).id;
      const scene = (project.scenes || []).find(function (s) {
        return s.id === sceneId;
      });
      const baseMin = Math.max(5, Number(scene && scene.durationMin) || 20);
      const mult =
        plan && plan.defaultDurationMultipliers && plan.defaultDurationMultipliers[validStage] != null
          ? Number(plan.defaultDurationMultipliers[validStage])
          : StageCraft.getRehearsalType(validStage).defaultDurationMultiplier;
      return Math.max(5, Math.round((baseMin * mult) / 5) * 5);
    },

    getSceneStageDuration: function (sceneId, stageId) {
      const plan = ensureRehearsalPlan();
      const validStage = StageCraft.getRehearsalType(stageId).id;
      const perScene = plan && plan.sceneDurations && plan.sceneDurations[sceneId];
      if (perScene && perScene[validStage] != null && !isNaN(Number(perScene[validStage]))) {
        return StageCraft.clamp(Math.round(Number(perScene[validStage])), 5, 480);
      }
      return Store.getDefaultStageDuration(sceneId, validStage);
    },

    hasCustomSceneDuration: function (sceneId, stageId) {
      const plan = ensureRehearsalPlan();
      const validStage = StageCraft.getRehearsalType(stageId).id;
      const perScene = plan && plan.sceneDurations && plan.sceneDurations[sceneId];
      return !!(perScene && perScene[validStage] != null);
    },

    setDefaultDurationMultiplier: function (stageId, mult) {
      if (isWriteBlocked()) return;
      const plan = ensureRehearsalPlan();
      const validStage = StageCraft.getRehearsalType(stageId).id;
      const raw = Number(mult);
      const val = !isNaN(raw) && raw > 0
        ? StageCraft.round2(StageCraft.clamp(raw, 0.25, 10))
        : StageCraft.getRehearsalType(validStage).defaultDurationMultiplier;
      plan.defaultDurationMultipliers[validStage] = val;
      markDirty('rehearsal-durations');
    },

    setSceneStageDuration: function (sceneId, stageId, minutes) {
      if (isWriteBlocked()) return;
      const plan = ensureRehearsalPlan();
      const validStage = StageCraft.getRehearsalType(stageId).id;
      const defaultMin = Store.getDefaultStageDuration(sceneId, validStage);
      if (minutes === null || minutes === undefined || String(minutes).trim() === '') {
        if (plan.sceneDurations[sceneId]) {
          delete plan.sceneDurations[sceneId][validStage];
          if (Object.keys(plan.sceneDurations[sceneId]).length === 0) {
            delete plan.sceneDurations[sceneId];
          }
        }
      } else {
        const val = StageCraft.clamp(Math.round(Number(minutes) || defaultMin), 5, 480);
        if (val === defaultMin) {
          if (plan.sceneDurations[sceneId]) {
            delete plan.sceneDurations[sceneId][validStage];
            if (Object.keys(plan.sceneDurations[sceneId]).length === 0) {
              delete plan.sceneDurations[sceneId];
            }
          }
        } else {
          plan.sceneDurations[sceneId] = plan.sceneDurations[sceneId] || {};
          plan.sceneDurations[sceneId][validStage] = val;
        }
      }
      markDirty('rehearsal-durations');
    },

    getSceneStageStats: function (sceneId, stageId) {
      const plan = ensureRehearsalPlan();
      const validStage = StageCraft.getRehearsalType(stageId).id;
      const target = Store.getRehearsalTarget(sceneId, validStage);
      let completedFromSessions = 0;
      let planned = 0;
      (project.readingSessions || []).forEach(function (ses) {
        if (StageCraft.getRehearsalType(ses.type).id !== validStage) return;
        const inSession = (ses.sceneIds || []).indexOf(sceneId) !== -1;
        if (!inSession) return;
        const isDone = (ses.completedSceneIds || []).indexOf(sceneId) !== -1;
        if (isDone) completedFromSessions++;
        else planned++;
      });
      const manualDone = Math.max(
        0,
        Math.round(Number((plan && plan.sceneProgress && plan.sceneProgress[sceneId] && plan.sceneProgress[sceneId][validStage]) || 0))
      );
      const done = completedFromSessions + manualDone;
      const remaining = Math.max(0, target - done - planned);
      return {
        target: target,
        completedFromSessions: completedFromSessions,
        manualDone: manualDone,
        done: done,
        planned: planned,
        remaining: remaining
      };
    },

    setDefaultRehearsalTarget: function (stageId, count) {
      if (isWriteBlocked()) return;
      const plan = ensureRehearsalPlan();
      const validStage = StageCraft.getRehearsalType(stageId).id;
      const val = StageCraft.clamp(Math.round(Number(count) || 0), 0, 20);
      plan.defaultTargets[validStage] = val;
      markDirty('rehearsal-targets');
    },

    setSceneRehearsalTarget: function (sceneId, stageId, count) {
      if (isWriteBlocked()) return;
      const plan = ensureRehearsalPlan();
      const validStage = StageCraft.getRehearsalType(stageId).id;
      const defaultVal = plan.defaultTargets[validStage] || 0;
      if (count === null || count === undefined || String(count).trim() === '') {
        if (plan.sceneTargets[sceneId]) {
          delete plan.sceneTargets[sceneId][validStage];
          if (Object.keys(plan.sceneTargets[sceneId]).length === 0) {
            delete plan.sceneTargets[sceneId];
          }
        }
      } else {
        const val = StageCraft.clamp(Math.round(Number(count) || 0), 0, 20);
        if (val === defaultVal) {
          if (plan.sceneTargets[sceneId]) {
            delete plan.sceneTargets[sceneId][validStage];
            if (Object.keys(plan.sceneTargets[sceneId]).length === 0) {
              delete plan.sceneTargets[sceneId];
            }
          }
        } else {
          plan.sceneTargets[sceneId] = plan.sceneTargets[sceneId] || {};
          plan.sceneTargets[sceneId][validStage] = val;
        }
      }
      markDirty('rehearsal-targets');
    },

    resetSceneTargetOverrides: function () {
      if (isWriteBlocked()) return;
      const plan = ensureRehearsalPlan();
      plan.sceneTargets = {};
      plan.sceneDurations = {};
      markDirty('rehearsal-targets');
    },

    adjustSceneStageProgress: function (sceneId, stageId, delta) {
      if (isWriteBlocked()) return;
      const plan = ensureRehearsalPlan();
      const validStage = StageCraft.getRehearsalType(stageId).id;
      const d = Math.round(Number(delta) || 0);
      if (!d) return;

      plan.sceneProgress[sceneId] = plan.sceneProgress[sceneId] || {};
      const currManual = Math.max(0, Math.round(Number(plan.sceneProgress[sceneId][validStage] || 0)));

      if (d > 0) {
        plan.sceneProgress[sceneId][validStage] = currManual + d;
      } else {
        let toRemove = Math.abs(d);
        if (currManual > 0) {
          const takeManual = Math.min(currManual, toRemove);
          plan.sceneProgress[sceneId][validStage] = currManual - takeManual;
          toRemove -= takeManual;
        }
        if (plan.sceneProgress[sceneId][validStage] === 0) {
          delete plan.sceneProgress[sceneId][validStage];
          if (Object.keys(plan.sceneProgress[sceneId]).length === 0) {
            delete plan.sceneProgress[sceneId];
          }
        }
        // Uncheck completed scenes from latest matching-stage sessions if subtracting beyond manualDone
        if (toRemove > 0) {
          sortReadingSessionsInPlace();
          for (let i = project.readingSessions.length - 1; i >= 0 && toRemove > 0; i--) {
            const ses = project.readingSessions[i];
            if (StageCraft.getRehearsalType(ses.type).id !== validStage) continue;
            const cIdx = (ses.completedSceneIds || []).indexOf(sceneId);
            if (cIdx !== -1) {
              ses.completedSceneIds.splice(cIdx, 1);
              toRemove--;
            }
          }
        }
      }
      markDirty('rehearsal-progress');
    },

    toggleSessionSceneCompleted: function (sessionId, sceneId) {
      if (isWriteBlocked()) return;
      ensureRehearsalPlan();
      const ses = project.readingSessions.find(function (s) {
        return s.id === sessionId;
      });
      if (!ses || (ses.sceneIds || []).indexOf(sceneId) === -1) return;
      ses.completedSceneIds = Array.isArray(ses.completedSceneIds) ? ses.completedSceneIds : [];
      const idx = ses.completedSceneIds.indexOf(sceneId);
      if (idx === -1) ses.completedSceneIds.push(sceneId);
      else ses.completedSceneIds.splice(idx, 1);
      markDirty('rehearsal-progress');
    },

    addReadingSession: function (dateId, title, sceneIds, type) {
      if (isWriteBlocked()) return;
      ensureRehearsalPlan();
      const validType = StageCraft.getRehearsalType(type).id;
      const defaultTitle = StageCraft.getRehearsalType(validType).label;
      project.readingSessions.push({
        id: StageCraft.uid('ses'),
        dateId: dateId,
        type: validType,
        title: (title || '').trim() || defaultTitle,
        sceneIds: Array.isArray(sceneIds) ? sceneIds.slice() : [],
        completedSceneIds: []
      });
      sortReadingSessionsInPlace();
      markDirty('session-add');
    },

    updateReadingSession: function (sessionId, patch) {
      if (isWriteBlocked()) return;
      ensureRehearsalPlan();
      const ses = project.readingSessions.find(function (s) {
        return s.id === sessionId;
      });
      if (!ses) return;
      Object.assign(ses, patch);
      ses.type = StageCraft.getRehearsalType(ses.type).id;
      ses.sceneIds = Array.isArray(ses.sceneIds) ? ses.sceneIds : [];
      ses.completedSceneIds = Array.isArray(ses.completedSceneIds)
        ? ses.completedSceneIds.filter(function (sid) {
            return ses.sceneIds.indexOf(sid) !== -1;
          })
        : [];
      sortReadingSessionsInPlace();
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
      if (!scene) return { status: 'ready', pct: 100, missing: [], maybe: [], unknown: [] };
      const reqChars = scene.characterIds || [];
      if (reqChars.length === 0) return { status: 'ready', pct: 100, missing: [], maybe: [], unknown: [] };

      const missing = [];
      const maybe = [];
      const unknown = [];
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
        } else if (actorAvail === 'unknown') {
          unknown.push(ch.name + ' (' + (actor ? actor.name : '') + ')');
        } else {
          missing.push(ch.name + ' (' + (actor ? actor.name : '') + ')');
        }
      });

      const pct = Math.round(((availableCount + maybe.length * 0.5) / reqChars.length) * 100);
      let status = 'ready';
      if (missing.length > 0) status = 'conflict';
      else if (maybe.length > 0) status = 'maybe';
      else if (unknown.length > 0) status = 'unknown';

      return { status: status, pct: pct, missing: missing, maybe: maybe, unknown: unknown };
    },

    autoSuggestReadingSchedule: function (optionsOrStage) {
      if (isWriteBlocked()) return { assigned: 0, unplaced: 0 };
      if (!project.availabilityDates.length || !project.scenes.length) return { assigned: 0, unplaced: 0 };
      ensureRehearsalPlan();

      const opts = typeof optionsOrStage === 'object' && optionsOrStage !== null
        ? optionsOrStage
        : { stage: optionsOrStage };
      const stageFilter = opts.stage || 'all';
      const earliestDate = String(opts.earliestDate || '').trim();
      const latestDate = String(opts.latestDate || '').trim();
      if (earliestDate && latestDate && earliestDate > latestDate) {
        return { assigned: 0, unplaced: 0 };
      }

      const stagesToRun = stageFilter && stageFilter !== 'all'
        ? [StageCraft.getRehearsalType(stageFilter)]
        : StageCraft.REHEARSAL_TYPES.slice();

      const sceneOrderMap = {};
      const sceneById = {};
      project.scenes.forEach(function (s, idx) {
        sceneOrderMap[s.id] = idx;
        sceneById[s.id] = s;
      });

      const charById = {};
      (project.characters || []).forEach(function (c) {
        charById[c.id] = c;
      });

      function getSceneActorIds(scene) {
        const set = {};
        (scene.characterIds || []).forEach(function (cid) {
          const ch = charById[cid];
          if (ch && ch.actorId) set[ch.actorId] = true;
        });
        return Object.keys(set);
      }

      const sortedDates = project.availabilityDates.slice().sort(
        StageCraft.Nuudle
          ? StageCraft.Nuudle.compareDates
          : function (a, b) {
              return (a.date + (a.time || '')).localeCompare(b.date + (b.time || ''));
            }
      );

      const dateIdxById = {};
      const capacityByDate = {};
      const loadByDate = {};
      const actorsByDate = {};
      const sessionTypeByDate = {};
      const scenesOnDate = {};
      const inRangeByIdx = [];
      const inRangePrefix = [0];

      sortedDates.forEach(function (d, idx) {
        dateIdxById[d.id] = idx;
        capacityByDate[d.id] = StageCraft.Nuudle
          ? StageCraft.Nuudle.getSlotDurationMin(d.time, 120)
          : 120;
        loadByDate[d.id] = 0;
        actorsByDate[d.id] = {};
        sessionTypeByDate[d.id] = null;
        scenesOnDate[d.id] = {};
        const inRange = (!earliestDate || String(d.date || '') >= earliestDate) &&
                        (!latestDate || String(d.date || '') <= latestDate);
        inRangeByIdx.push(inRange);
        inRangePrefix.push(inRangePrefix[idx] + (inRange ? 1 : 0));
      });

      function countInRange(fromIdx, toIdx) {
        if (fromIdx > toIdx) return 0;
        return inRangePrefix[toIdx + 1] - inRangePrefix[fromIdx];
      }

      // Seed date state and per-scene stage date positions from existing sessions
      const sceneDatesByRank = {};
      project.scenes.forEach(function (s) {
        sceneDatesByRank[s.id] = [];
      });

      project.readingSessions.forEach(function (ses) {
        if (!Object.prototype.hasOwnProperty.call(loadByDate, ses.dateId)) return;
        const sesType = StageCraft.getRehearsalType(ses.type).id;
        const sesRank = StageCraft.getRehearsalTypeRank(sesType);
        const dIdx = dateIdxById[ses.dateId];
        if (!sessionTypeByDate[ses.dateId]) sessionTypeByDate[ses.dateId] = sesType;
        let mins = 0;
        (ses.sceneIds || []).forEach(function (sid) {
          const sc = sceneById[sid];
          mins += sc ? Store.getSceneStageDuration(sc.id, sesType) : 20;
          scenesOnDate[ses.dateId][sid] = true;
          if (dIdx != null && sceneDatesByRank[sid]) {
            sceneDatesByRank[sid].push({ rank: sesRank, dtIdx: dIdx });
          }
          if (sc) {
            getSceneActorIds(sc).forEach(function (aid) {
              actorsByDate[ses.dateId][aid] = true;
            });
          }
        });
        loadByDate[ses.dateId] += mins;
      });

      function getSceneWindow(sceneId, currentRank, globalDressMin) {
        let minIdx = 0;
        let maxIdx = sortedDates.length - 1;
        const entries = sceneDatesByRank[sceneId] || [];
        for (let i = 0; i < entries.length; i++) {
          const e = entries[i];
          if (e.rank <= currentRank) {
            if (e.dtIdx + 1 > minIdx) minIdx = e.dtIdx + 1;
          } else {
            if (e.dtIdx - 1 < maxIdx) maxIdx = e.dtIdx - 1;
          }
        }
        if (currentRank === 3 && globalDressMin > minIdx && globalDressMin <= maxIdx && countInRange(globalDressMin, maxIdx) > 0) {
          minIdx = globalDressMin;
        }
        return { minIdx: minIdx, maxIdx: maxIdx };
      }

      // Precompute readiness & how many dates each scene is ready on
      const readinessCache = {};
      const readyDateCount = {};
      project.scenes.forEach(function (scene) {
        readinessCache[scene.id] = {};
        let readyCount = 0;
        sortedDates.forEach(function (dt) {
          const r = Store.getSceneReadiness(scene.id, dt.id);
          readinessCache[scene.id][dt.id] = r;
          if (r.status === 'ready') readyCount++;
        });
        readyDateCount[scene.id] = readyCount;
      });

      // Precompute remaining runs per (scene, stageId)
      const remainingMap = {};
      project.scenes.forEach(function (scene) {
        remainingMap[scene.id] = {};
        StageCraft.REHEARSAL_TYPES.forEach(function (t) {
          remainingMap[scene.id][t.id] = Store.getSceneStageStats(scene.id, t.id).remaining;
        });
      });

      let assignedCount = 0;
      let unplacedCount = 0;
      const assignmentsByKey = {}; // key: dateId + '|' + stageId

      stagesToRun.forEach(function (stageObj, stageLoopIdx) {
        const stageId = stageObj.id;
        const currentRank = StageCraft.getRehearsalTypeRank(stageId);
        let maxRounds = 0;

        project.scenes.forEach(function (scene) {
          const rem = remainingMap[scene.id][stageId] || 0;
          if (rem > maxRounds) maxRounds = rem;
        });

        if (maxRounds === 0) return;

        // Compute global latest date used by any strictly earlier stage across all scenes (used for dress rehearsal ordering)
        let globalDressMin = 0;
        if (currentRank === 3) {
          Object.keys(sceneDatesByRank).forEach(function (sid) {
            (sceneDatesByRank[sid] || []).forEach(function (entry) {
              if (entry.rank < 3 && entry.dtIdx + 1 > globalDressMin) {
                globalDressMin = entry.dtIdx + 1;
              }
            });
          });
        }

        // Precompute ready remaining runs per date for this stage
        const readyRunsByDate = {};
        sortedDates.forEach(function (dt) {
          readyRunsByDate[dt.id] = 0;
        });
        project.scenes.forEach(function (scene) {
          const rem = remainingMap[scene.id][stageId] || 0;
          if (!rem) return;
          sortedDates.forEach(function (dt) {
            if (readinessCache[scene.id][dt.id] && readinessCache[scene.id][dt.id].status === 'ready') {
              readyRunsByDate[dt.id] += rem;
            }
          });
        });

        // Order scenes most-constrained-first
        const orderedScenes = project.scenes.slice().sort(function (a, b) {
          const diffReady = (readyDateCount[a.id] || 0) - (readyDateCount[b.id] || 0);
          if (diffReady !== 0) return diffReady;
          const durA = Store.getSceneStageDuration(a.id, stageId);
          const durB = Store.getSceneStageDuration(b.id, stageId);
          if (durB !== durA) return durB - durA;
          return (sceneOrderMap[a.id] || 0) - (sceneOrderMap[b.id] || 0);
        });

        for (let round = 1; round <= maxRounds; round++) {
          orderedScenes.forEach(function (scene) {
            const sceneStageRem = remainingMap[scene.id][stageId] || 0;
            if (sceneStageRem < round) return;

            const sceneDur = Store.getSceneStageDuration(scene.id, stageId);
            const sceneActorIds = getSceneActorIds(scene);
            const win = getSceneWindow(scene.id, currentRank, globalDressMin);

            if (win.minIdx > win.maxIdx) {
              unplacedCount++;
              return;
            }

            // Count how many future runs this scene still needs after this run (within stagesToRun)
            let futureRunsAfter = Math.max(0, sceneStageRem - round);
            for (let sIdx = stageLoopIdx + 1; sIdx < stagesToRun.length; sIdx++) {
              futureRunsAfter += remainingMap[scene.id][stagesToRun[sIdx].id] || 0;
            }

            // Hard filter: primary candidates match date window + selected date range + same/unused stage type + scene not already on date
            let candidates = [];
            for (let idx = win.minIdx; idx <= win.maxIdx; idx++) {
              if (!inRangeByIdx[idx]) continue;
              const dt = sortedDates[idx];
              if (scenesOnDate[dt.id][scene.id]) continue;
              const existingType = sessionTypeByDate[dt.id];
              if (existingType && existingType !== stageId) continue;
              candidates.push({ dt: dt, dtIdx: idx });
            }

            // Fallback: allow sharing a date with another stage type ONLY if primary is empty (never violate stage order or date range!)
            if (candidates.length === 0) {
              for (let idx = win.minIdx; idx <= win.maxIdx; idx++) {
                if (!inRangeByIdx[idx]) continue;
                const dt = sortedDates[idx];
                if (scenesOnDate[dt.id][scene.id]) continue;
                candidates.push({ dt: dt, dtIdx: idx });
              }
            }

            if (candidates.length === 0) {
              unplacedCount++;
              return;
            }

            let bestDate = null;
            let bestScore = -Infinity;

            candidates.forEach(function (cand) {
              const dt = cand.dt;
              const dtIdx = cand.dtIdx;
              const r = readinessCache[scene.id][dt.id];
              let score = 0;

              // Headroom check: ensure enough in-range dates remain after dtIdx for future runs/stages
              const datesAfter = countInRange(dtIdx + 1, win.maxIdx);
              if (datesAfter < futureRunsAfter) {
                score -= 50000 + (futureRunsAfter - datesAfter) * 2000;
              }

              // Tier 1: Cast availability quality
              if (r.status === 'ready') score += 10000;
              else if (r.status === 'maybe') score += 5000 + r.pct * 10;
              else if (r.status === 'unknown') score += 2000 + r.pct * 10;
              else score += r.pct * 10;

              // Tier 2: Fits within rehearsal time frame (using stage-specific sceneDur)
              const used = loadByDate[dt.id] || 0;
              const cap = capacityByDate[dt.id] || 120;
              const existingType = sessionTypeByDate[dt.id];
              const fits = (used + sceneDur) <= cap;
              if (fits) {
                score += 2000;
              } else {
                score -= 2000 + (used + sceneDur - cap) * 10;
              }

              // Tier 3: Pack into active session of same stage OR pick chronological slot
              if (used > 0 && existingType === stageId && fits) {
                let sharedActorsCount = 0;
                sceneActorIds.forEach(function (aid) {
                  if (actorsByDate[dt.id][aid]) sharedActorsCount++;
                });
                score += 800 + sharedActorsCount * 25 + Math.min(used, cap) * 0.2;
              } else if (used === 0) {
                if (stageId === 'dress') {
                  score += Math.min(cap, 600) * 1.5 + Math.min(readyRunsByDate[dt.id] || 0, 16) * 20 - dtIdx * 2;
                } else {
                  score += Math.min(readyRunsByDate[dt.id] || 0, 10) * 10 + Math.min(cap, 360) * 0.05 - dtIdx * 25;
                }
              } else {
                // Penalize fallback sharing of a date with a different stage type
                score -= 500 + dtIdx * 25;
              }

              if (score > bestScore) {
                bestScore = score;
                bestDate = dt;
              }
            });

            if (bestDate) {
              const bestIdx = dateIdxById[bestDate.id];
              const bucketKey = bestDate.id + '|' + stageId;
              if (!assignmentsByKey[bucketKey]) {
                assignmentsByKey[bucketKey] = { dateId: bestDate.id, type: stageId, sceneIds: [] };
              }
              assignmentsByKey[bucketKey].sceneIds.push(scene.id);
              loadByDate[bestDate.id] = (loadByDate[bestDate.id] || 0) + sceneDur;
              scenesOnDate[bestDate.id][scene.id] = true;
              if (!sessionTypeByDate[bestDate.id]) sessionTypeByDate[bestDate.id] = stageId;
              sceneActorIds.forEach(function (aid) {
                actorsByDate[bestDate.id][aid] = true;
              });
              sceneDatesByRank[scene.id].push({ rank: currentRank, dtIdx: bestIdx });
              sortedDates.forEach(function (dt) {
                if (readinessCache[scene.id][dt.id] && readinessCache[scene.id][dt.id].status === 'ready') {
                  readyRunsByDate[dt.id] = Math.max(0, readyRunsByDate[dt.id] - 1);
                }
              });
              assignedCount++;
            } else {
              unplacedCount++;
            }
          });
        }
      });

      Object.keys(assignmentsByKey).forEach(function (bucketKey) {
        const bucket = assignmentsByKey[bucketKey];
        const stageMeta = StageCraft.getRehearsalType(bucket.type);
        const dt = project.availabilityDates.find(function (d) {
          return d.id === bucket.dateId;
        });
        const existing = project.readingSessions.find(function (s) {
          return s.dateId === bucket.dateId && StageCraft.getRehearsalType(s.type).id === bucket.type;
        });
        if (existing) {
          bucket.sceneIds.forEach(function (sid) {
            if (existing.sceneIds.indexOf(sid) === -1) existing.sceneIds.push(sid);
          });
          existing.sceneIds.sort(function (a, b) {
            return (sceneOrderMap[a] || 0) - (sceneOrderMap[b] || 0);
          });
        } else {
          const orderedIds = bucket.sceneIds.slice().sort(function (a, b) {
            return (sceneOrderMap[a] || 0) - (sceneOrderMap[b] || 0);
          });
          const datePrefix = dt && dt.label ? dt.label : (dt ? StageCraft.formatDateLabel(dt.date) : 'Rehearsal');
          project.readingSessions.push({
            id: StageCraft.uid('ses'),
            dateId: bucket.dateId,
            type: bucket.type,
            title: datePrefix + ' — ' + stageMeta.shortLabel,
            sceneIds: orderedIds,
            completedSceneIds: []
          });
        }
      });

      if (assignedCount > 0) {
        sortReadingSessionsInPlace();
        markDirty('auto-schedule');
      }
      return { assigned: assignedCount, unplaced: unplacedCount };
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
      if (filename != null) {
        ui.scriptCursorIndex = 0;
      }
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
      ui.hideHighlightedLines = false;
      emit('script-highlight');
    },

    setDimUnhighlighted: function (flag) {
      ui.dimUnhighlighted = !!flag;
      emit('script-highlight');
    },

    setHideHighlightedLines: function (flag) {
      ui.hideHighlightedLines = !!flag;
      emit('script-highlight');
    },

    setScriptCursorIndex: function (idx) {
      ui.scriptCursorIndex = Math.max(0, Number(idx) || 0);
      emit('script-cursor');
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
