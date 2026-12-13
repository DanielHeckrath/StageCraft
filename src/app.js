(function (global) {
  'use strict';

  const StageCraft = (global.StageCraft = global.StageCraft || {});

  function showToast(msg, type) {
    const region = document.getElementById('toast-region');
    if (!region) return;
    const div = document.createElement('div');
    div.className = 'toast ' + (type || 'info');
    div.textContent = msg;
    region.appendChild(div);
    setTimeout(function () {
      div.remove();
    }, 3600);
  }

  function applyTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    try {
      localStorage.setItem('stagecraft_theme', theme);
    } catch (e) {
      // Ignore
    }
  }

  function injectStaticUiIcons() {
    document.querySelectorAll('[data-ui-icon]').forEach(function (el) {
      const key = el.getAttribute('data-ui-icon');
      if (StageCraft.UI_ICONS[key]) el.innerHTML = StageCraft.UI_ICONS[key];
    });
  }

  function renderApp(state, reason) {
    if (!state || !state.project) return;
    const shell = document.getElementById('app');
    shell.classList.toggle('is-readonly', !!state.ui.readOnly);

    const titleInp = document.getElementById('project-title-input');
    if (titleInp && document.activeElement !== titleInp && titleInp.value !== state.project.title) {
      titleInp.value = state.project.title;
    }

    const saveBadge = document.getElementById('save-status-badge');
    if (saveBadge) saveBadge.textContent = state.ui.saveStatus;

    const notesPill = document.getElementById('notes-count-pill');
    if (notesPill) notesPill.textContent = String((state.project.notes || []).length);

    // Folder menu status
    const folderStatus = document.getElementById('folder-link-status');
    const saveNowBtn = document.getElementById('act-save-folder-now');
    const unlinkBtn = document.getElementById('act-unlink-folder');
    const linked = StageCraft.Storage.getLinkedFolderName();
    if (folderStatus) {
      folderStatus.textContent = linked ? 'Linked folder: ' + linked : 'No local folder linked (using offline browser storage)';
    }
    if (saveNowBtn) saveNowBtn.classList.toggle('hidden', !linked);
    if (unlinkBtn) unlinkBtn.classList.toggle('hidden', !linked);

    // Tabs & mobile "More" menu
    const secondaryLabels = {
      director: 'Director View',
      reading: 'Reading Rehearsals',
      notepad: 'Notepad'
    };
    document.querySelectorAll('.nav-tab[data-tab]').forEach(function (btn) {
      btn.classList.toggle('active', btn.getAttribute('data-tab') === state.ui.activeTab);
    });
    document.querySelectorAll('.nav-more-item').forEach(function (btn) {
      btn.classList.toggle('active', btn.getAttribute('data-tab') === state.ui.activeTab);
    });
    const moreBtn = document.getElementById('btn-nav-more');
    const moreLbl = document.getElementById('nav-more-label');
    if (moreBtn && moreLbl) {
      const secActive = !!secondaryLabels[state.ui.activeTab];
      moreBtn.classList.toggle('active', secActive);
      moreLbl.textContent = secActive ? secondaryLabels[state.ui.activeTab] : 'More';
    }
    document.querySelectorAll('.view-panel').forEach(function (panel) {
      panel.classList.toggle('active', panel.id === 'view-' + state.ui.activeTab);
    });

    // Quick Notes drawer
    const drawer = document.getElementById('quick-notes-drawer');
    if (drawer) {
      drawer.classList.toggle('hidden', !state.ui.quickNotesOpen || state.ui.readOnly);
    }

    if (state.ui.activeTab === 'blocking' || reason === 'init' || reason === 'readonly') {
      StageCraft.BlockingUI.render(state, reason);
    }
    if (state.ui.activeTab === 'script') {
      StageCraft.ScriptUI.render(state);
      const hlDlg = document.getElementById('dialog-script-highlights');
      if (hlDlg && hlDlg.open) {
        renderScriptHighlightsDialog();
      }
    }
    if (state.ui.activeTab === 'director') {
      StageCraft.DirectorUI.render(state);
    }
    if (state.ui.activeTab === 'reading') {
      StageCraft.ReadingUI.render(state);
    }
    if (state.ui.activeTab === 'notepad' || state.ui.quickNotesOpen) {
      StageCraft.NotesUI.render(state);
    }
  }

  // --- Dialog Controllers ---
  let confirmCallback = null;
  let pendingScriptImport = null;

  const App = {
    openStageSettings: function () {
      const dlg = document.getElementById('dialog-stage-settings');
      const st = StageCraft.Store.getState().project.stage;
      document.getElementById('stg-width').value = st.width;
      document.getElementById('stg-depth').value = st.depth;
      document.getElementById('stg-unit').value = st.unit || 'm';
      document.getElementById('stg-show-zones').checked = !!st.showZones;
      document.getElementById('stg-show-paths').checked = !!st.showPaths;
      document.getElementById('stg-flip-lr').checked = !!st.flipStageLR;
      dlg.showModal();
    },

    openSceneDialog: function (scene) {
      const dlg = document.getElementById('dialog-scene');
      const project = StageCraft.Store.getState().project;
      document.getElementById('dialog-scene-title').textContent = scene ? 'Edit Scene' : 'New Scene';
      document.getElementById('scn-id').value = scene ? scene.id : '';
      document.getElementById('scn-title').value = scene ? scene.title : '';
      document.getElementById('scn-duration').value = scene ? (scene.durationMin || 20) : 20;
      document.getElementById('scn-summary').value = scene ? (scene.summary || '') : '';

      const charsEl = document.getElementById('scn-characters-list');
      const selectedIds = scene ? (scene.characterIds || []) : [];
      charsEl.innerHTML = project.characters.length
        ? project.characters.map(function (c) {
            const checked = selectedIds.indexOf(c.id) !== -1 ? ' checked' : '';
            return '<label class="checkbox-pill"><input type="checkbox" value="' + c.id + '"' + checked + '><span class="char-dot" style="background:' + c.color + '"></span><span>' + StageCraft.escapeHtml(c.name) + '</span></label>';
          }).join('')
        : '<span class="muted small">No characters created yet.</span>';

      dlg.showModal();
    },

    openCastDialog: function (charObj) {
      const dlg = document.getElementById('dialog-cast');
      const project = StageCraft.Store.getState().project;
      document.getElementById('dialog-cast-title').textContent = charObj ? 'Edit Character' : 'Add Character & Actor';
      document.getElementById('cst-char-id').value = charObj ? charObj.id : '';
      document.getElementById('cst-char-name').value = charObj ? charObj.name : '';

      const usedColors = {};
      project.characters.forEach(function (c) { usedColors[c.color] = true; });
      const nextColor = charObj
        ? charObj.color
        : (StageCraft.CHARACTER_COLORS.find(function (c) { return !usedColors[c]; }) || StageCraft.CHARACTER_COLORS[0]);
      document.getElementById('cst-char-color').value = nextColor;

      document.getElementById('cst-color-presets').innerHTML = StageCraft.CHARACTER_COLORS.map(function (c) {
        return '<button type="button" class="swatch-btn" style="background:' + c + '" data-cast-swatch="' + c + '"></button>';
      }).join('');

      const sel = document.getElementById('cst-actor-select');
      sel.innerHTML = [
        '<option value="__none__">— Unassigned —</option>',
        project.actors.map(function (a) {
          return '<option value="' + a.id + '">' + StageCraft.escapeHtml(a.name) + '</option>';
        }).join(''),
        '<option value="__new__">+ Create New Actor…</option>'
      ].join('');
      sel.value = charObj && charObj.actorId ? charObj.actorId : '__none__';
      document.getElementById('cst-new-actor-wrap').classList.add('hidden');
      document.getElementById('cst-new-actor-name').value = '';

      dlg.showModal();
    },

    confirm: function (title, message, onConfirm) {
      const dlg = document.getElementById('dialog-confirm');
      document.getElementById('confirm-title').textContent = title;
      document.getElementById('confirm-message').textContent = message;
      confirmCallback = onConfirm;
      dlg.showModal();
    },

    openScriptCueDialog: function () {
      const dlg = document.getElementById('dialog-script-cue');
      const st = StageCraft.Store.getState();
      const raw = (st.project.script && st.project.script.text) || '';
      const parsed = StageCraft.ScriptUI.getParsed(raw);
      const activeScene = StageCraft.Store.getActiveScene();
      const matched = findMatchingScriptScene(activeScene, parsed);

      const charSel = document.getElementById('scp-char-filter');
      charSel.innerHTML = '<option value="all">All Characters</option>' +
        parsed.characters.map(function (c) {
          return '<option value="' + StageCraft.escapeHtml(c) + '">' + StageCraft.escapeHtml(c) + '</option>';
        }).join('');
      document.getElementById('scp-type-filter').value = 'all';
      document.getElementById('scp-search').value = '';

      const scopeChk = document.getElementById('scp-current-scene-only');
      const scopeLbl = document.getElementById('scp-scene-scope-label');
      if (matched) {
        scopeChk.disabled = false;
        scopeChk.checked = true;
        scopeLbl.textContent = '(' + matched.heading + ')';
      } else {
        scopeChk.checked = false;
        scopeChk.disabled = true;
        scopeLbl.textContent = '(no matching script scene — showing all)';
      }

      renderScriptCueResults();
      dlg.showModal();
      requestAnimationFrame(function () {
        const listEl = document.getElementById('scp-results-list');
        if (!listEl) return;
        const target = listEl.querySelector('[data-scp-last-linked="1"]') || listEl.querySelector('.is-current');
        if (target) {
          listEl.scrollTop = Math.max(0, target.offsetTop - 8);
        } else {
          listEl.scrollTop = 0;
        }
      });
    },

    openScriptImportDialog: function (parsed, filename) {
      const dlg = document.getElementById('dialog-script-import');
      const analysis = StageCraft.Store.analyzeScriptImport(parsed);
      pendingScriptImport = { parsed: parsed, analysis: analysis };

      document.getElementById('sci-summary').textContent =
        'From "' + (filename || 'script') + '": found ' +
        analysis.missingCharacters.length + ' new character(s) and ' +
        analysis.missingScenes.length + ' new INT./EXT. scene(s) not yet in your production.';

      const charsSec = document.getElementById('sci-chars-section');
      const charsList = document.getElementById('sci-chars-list');
      const charsAll = document.getElementById('sci-chars-all');
      if (analysis.missingCharacters.length) {
        charsSec.classList.remove('hidden');
        charsAll.checked = true;
        charsList.innerHTML = analysis.missingCharacters.map(function (ck) {
          const display = StageCraft.Fountain.toTitleCaseName(ck);
          const color = StageCraft.Fountain.getCharacterColor(ck, StageCraft.Store.getState().project);
          return '<label class="sci-item"><input type="checkbox" name="sci-char" value="' + StageCraft.escapeHtml(ck) + '" checked>' +
            '<span class="char-dot" style="background:' + color + '"></span>' +
            '<strong>' + StageCraft.escapeHtml(display) + '</strong>' +
            '<span class="muted small">(' + StageCraft.escapeHtml(ck) + ')</span></label>';
        }).join('');
      } else {
        charsSec.classList.add('hidden');
        charsList.innerHTML = '';
      }

      const scenesSec = document.getElementById('sci-scenes-section');
      const scenesList = document.getElementById('sci-scenes-list');
      const scenesAll = document.getElementById('sci-scenes-all');
      if (analysis.missingScenes.length) {
        scenesSec.classList.remove('hidden');
        scenesAll.checked = true;
        scenesList.innerHTML = analysis.missingScenes.map(function (sc, idx) {
          const castTxt = sc.characterKeys.length
            ? 'Cast: ' + sc.characterKeys.map(StageCraft.Fountain.toTitleCaseName).join(', ')
            : 'No dialogue characters detected';
          return '<label class="sci-item sci-item-scene"><input type="checkbox" name="sci-scene" value="' + idx + '" checked>' +
            '<div class="sci-scene-meta"><strong>' + StageCraft.escapeHtml(sc.heading) + '</strong>' +
            '<span class="muted small">' + StageCraft.escapeHtml(castTxt) + '</span></div></label>';
        }).join('');
      } else {
        scenesSec.classList.add('hidden');
        scenesList.innerHTML = '';
      }

      dlg.showModal();
    },

    openScriptHighlightsDialog: function () {
      const dlg = document.getElementById('dialog-script-highlights');
      renderScriptHighlightsDialog();
      dlg.showModal();
    }
  };

  function renderScriptHighlightsDialog() {
    const listEl = document.getElementById('shl-char-list');
    const dimChk = document.getElementById('shl-dim-chk');
    if (!listEl || !dimChk) return;

    const st = StageCraft.Store.getState();
    const raw = (st.project.script && st.project.script.text) || '';
    const parsed = StageCraft.ScriptUI.getParsed(raw);
    const hl = st.ui.highlightedCharacters || {};

    dimChk.checked = !!st.ui.dimUnhighlighted;
    listEl.innerHTML = parsed.characters.length
      ? parsed.characters.map(function (ck) {
          const active = !!hl[ck];
          const color = StageCraft.Fountain.getCharacterColor(ck, st.project);
          return '<button type="button" class="hl-char-pill' + (active ? ' active' : '') + '" data-shl-char="' + StageCraft.escapeHtml(ck) + '" style="--hl-color:' + color + '">' +
            '<span class="char-dot" style="background:' + color + '"></span>' +
            '<span>' + StageCraft.escapeHtml(ck) + '</span>' +
            '</button>';
        }).join('')
      : '<p class="muted small">No dialogue characters found in script yet.</p>';
  }

  function buildElementSceneMaps(parsed) {
    let lastHeading = '';
    let lastSceneNorm = '';
    const headingBefore = {};
    const sceneNormByElId = {};
    const indexByElId = {};
    (parsed.elements || []).forEach(function (el) {
      indexByElId[el.id] = el.index;
      if (el.type === 'scene_heading') {
        lastHeading = el.text;
        lastSceneNorm = StageCraft.Fountain.normalizeHeading(el.text);
      } else if (el.type === 'section') {
        lastHeading = el.text;
      }
      headingBefore[el.id] = lastHeading;
      sceneNormByElId[el.id] = lastSceneNorm;
    });
    return {
      headingBefore: headingBefore,
      sceneNormByElId: sceneNormByElId,
      indexByElId: indexByElId
    };
  }

  function findMatchingScriptScene(scene, parsed) {
    if (!scene || !parsed || !parsed.scenes || !parsed.scenes.length) return null;
    const candidates = [];
    if (scene.scriptHeading) candidates.push(StageCraft.Fountain.normalizeHeading(scene.scriptHeading));
    if (scene.title) candidates.push(StageCraft.Fountain.normalizeHeading(scene.title));

    for (let i = 0; i < candidates.length; i++) {
      const match = parsed.scenes.find(function (sc) {
        return sc.normalizedHeading === candidates[i];
      });
      if (match) return match;
    }

    // Fallback: infer script scene from any beat in this scene that is already linked
    const maps = buildElementSceneMaps(parsed);
    const beats = scene.beats || [];
    for (let b = 0; b < beats.length; b++) {
      const cueId = beats[b].scriptCueId;
      if (cueId && maps.sceneNormByElId[cueId]) {
        const norm = maps.sceneNormByElId[cueId];
        const match = parsed.scenes.find(function (sc) {
          return sc.normalizedHeading === norm;
        });
        if (match) return match;
      }
    }
    return null;
  }

  function findSceneLinkedCues(scene, indexByElId) {
    const beatsByCueId = {};
    let lastCueId = '';
    let highestIdx = -1;
    if (!scene || !scene.beats) return { lastCueId: '', beatsByCueId: beatsByCueId };

    scene.beats.forEach(function (b, idx) {
      if (!b.scriptCueId) return;
      beatsByCueId[b.scriptCueId] = beatsByCueId[b.scriptCueId] || [];
      beatsByCueId[b.scriptCueId].push(idx + 1);
      const elIdx = indexByElId[b.scriptCueId];
      if (elIdx != null && elIdx >= highestIdx) {
        highestIdx = elIdx;
        lastCueId = b.scriptCueId;
      }
    });
    return { lastCueId: lastCueId, beatsByCueId: beatsByCueId };
  }

  function renderScriptCueResults() {
    const listEl = document.getElementById('scp-results-list');
    if (!listEl) return;
    const st = StageCraft.Store.getState();
    const raw = (st.project.script && st.project.script.text) || '';
    const parsed = StageCraft.ScriptUI.getParsed(raw);
    const activeScene = StageCraft.Store.getActiveScene();
    const beat = StageCraft.Store.getActiveBeat();
    const currLinkedId = beat ? beat.scriptCueId : '';

    if (!parsed.cueableElements.length) {
      listEl.innerHTML = '<p class="muted">No Dialogue or Action blocks found in the script. Import a Fountain or Highland script in the <strong>Script</strong> tab first.</p>';
      return;
    }

    const q = document.getElementById('scp-search').value.trim().toLowerCase();
    const typeFilter = document.getElementById('scp-type-filter').value;
    const charFilter = document.getElementById('scp-char-filter').value;
    const currentSceneOnly = document.getElementById('scp-current-scene-only').checked;

    const maps = buildElementSceneMaps(parsed);
    const matchedScene = findMatchingScriptScene(activeScene, parsed);
    const linkedInfo = findSceneLinkedCues(activeScene, maps.indexByElId);

    const filtered = parsed.cueableElements.filter(function (el) {
      if (currentSceneOnly && matchedScene && maps.sceneNormByElId[el.id] !== matchedScene.normalizedHeading) {
        return false;
      }
      if (typeFilter !== 'all' && el.type !== typeFilter) return false;
      if (charFilter !== 'all' && el.characterKey !== charFilter) return false;
      if (q) {
        const hay = ((el.cuePreview || '') + ' ' + (el.rawText || '') + ' ' + (maps.headingBefore[el.id] || '')).toLowerCase();
        if (hay.indexOf(q) === -1) return false;
      }
      return true;
    });

    listEl.innerHTML = filtered.length
      ? filtered.map(function (el) {
          const isLinked = el.id === currLinkedId;
          const isLastLinked = el.id === linkedInfo.lastCueId;
          const beatNums = linkedInfo.beatsByCueId[el.id] || [];
          const color = el.characterKey ? StageCraft.Fountain.getCharacterColor(el.characterKey, st.project) : '#94a3b8';
          const cls = [
            'scp-item',
            isLinked ? 'is-current' : '',
            isLastLinked ? 'is-last-linked' : ''
          ].filter(Boolean).join(' ');
          return [
            '<button type="button" class="' + cls + '" data-pick-script-cue="' + el.id + '"' + (isLastLinked ? ' data-scp-last-linked="1"' : '') + '>',
            '  <div class="scp-item-top">',
            '    <span class="cue-kind-pill">' + (el.type === 'dialogue_block' ? 'DIALOGUE' : 'ACTION') + '</span>',
            el.characterKey ? '<span class="char-dot" style="background:' + color + '"></span><strong>' + StageCraft.escapeHtml(el.characterKey) + '</strong>' : '',
            beatNums.length ? '<span class="scp-linked-tag">Linked: Beat #' + beatNums.join(', #') + '</span>' : '',
            maps.headingBefore[el.id] ? '<span class="muted small ml-auto">' + StageCraft.escapeHtml(maps.headingBefore[el.id]) + '</span>' : '',
            '  </div>',
            '  <div class="scp-item-body">' + StageCraft.escapeHtml(el.cuePreview || el.rawText || '') + '</div>',
            '</button>'
          ].join('');
        }).join('')
      : '<p class="muted">No matching Dialogue or Action blocks.</p>';
  }

  StageCraft.App = App;

  function bindGlobalEvents() {
    // Nav tabs & mobile More menu
    function switchTab(nextTab) {
      const anim = StageCraft.BlockingUI.getAnimator();
      if (anim) anim.stop();
      if (StageCraft.DirectorUI) StageCraft.DirectorUI.stopAnimator();
      StageCraft.Store.setActiveTab(nextTab);
      if (nextTab === 'director' && StageCraft.DirectorUI) {
        StageCraft.DirectorUI.syncToCursor();
      }
    }

    document.querySelectorAll('.nav-tab[data-tab]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        switchTab(btn.getAttribute('data-tab'));
      });
    });

    const moreMenu = document.getElementById('nav-more-menu');
    const moreBtn = document.getElementById('btn-nav-more');
    moreBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      const closed = moreMenu.classList.toggle('hidden');
      moreBtn.setAttribute('aria-expanded', String(!closed));
    });
    document.querySelectorAll('.nav-more-item').forEach(function (btn) {
      btn.addEventListener('click', function () {
        moreMenu.classList.add('hidden');
        moreBtn.setAttribute('aria-expanded', 'false');
        switchTab(btn.getAttribute('data-tab'));
      });
    });
    document.addEventListener('click', function (e) {
      if (!e.target.closest('.nav-more-wrap')) {
        moreMenu.classList.add('hidden');
        moreBtn.setAttribute('aria-expanded', 'false');
      }
    });

    // Project Title
    document.getElementById('project-title-input').addEventListener('change', function (e) {
      StageCraft.Store.setProjectTitle(e.target.value);
    });

    // Quick Notes Drawer
    document.getElementById('btn-quick-notes').addEventListener('click', function () {
      StageCraft.Store.toggleQuickNotes();
    });
    document.getElementById('btn-close-quick-notes').addEventListener('click', function () {
      StageCraft.Store.toggleQuickNotes(false);
    });

    // Theme toggle
    document.getElementById('btn-theme-toggle').addEventListener('click', function () {
      const curr = document.documentElement.getAttribute('data-theme') || 'dark';
      applyTheme(curr === 'dark' ? 'light' : 'dark');
    });

    // Help dialog
    document.getElementById('btn-help').addEventListener('click', function () {
      document.getElementById('dialog-help').showModal();
    });

    // Folder dropdown
    const folderMenu = document.getElementById('folder-menu');
    const folderBtn = document.getElementById('btn-folder-menu');
    folderBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      const open = folderMenu.classList.toggle('hidden');
      folderBtn.setAttribute('aria-expanded', String(!open));
    });
    document.addEventListener('click', function (e) {
      if (!e.target.closest('.folder-dropdown-wrap')) {
        folderMenu.classList.add('hidden');
        folderBtn.setAttribute('aria-expanded', 'false');
      }
    });

    document.getElementById('act-link-folder').addEventListener('click', async function () {
      folderMenu.classList.add('hidden');
      try {
        const res = await StageCraft.Storage.linkFolder(StageCraft.Store.getState().project);
        StageCraft.Store.setLinkedFolderName(res.folderName);
        if (res.action === 'loaded') {
          StageCraft.Store.initProject(res.project, { save: false });
          showToast('Loaded production from folder "' + res.folderName + '".', 'success');
        } else {
          showToast('Initialized & synced files to folder "' + res.folderName + '".', 'success');
        }
      } catch (err) {
        if (err && err.name === 'AbortError') return;
        showToast(err.message || 'Could not link folder.', 'error');
      }
    });

    document.getElementById('act-save-folder-now').addEventListener('click', async function () {
      folderMenu.classList.add('hidden');
      const ok = await StageCraft.Store.saveNow();
      showToast(ok ? 'All files written to linked folder.' : 'Saved locally.', ok ? 'success' : 'info');
    });

    document.getElementById('act-unlink-folder').addEventListener('click', async function () {
      folderMenu.classList.add('hidden');
      await StageCraft.Storage.unlinkFolder();
      StageCraft.Store.setLinkedFolderName(null);
      showToast('Folder unlinked. Browser offline cache remains active.', 'info');
    });

    document.getElementById('act-export-zip').addEventListener('click', function () {
      folderMenu.classList.add('hidden');
      StageCraft.Storage.exportZip(StageCraft.Store.getState().project);
      showToast('Exported portable project folder (.zip).', 'success');
    });

    document.getElementById('act-import-folder').addEventListener('click', function () {
      folderMenu.classList.add('hidden');
      document.getElementById('input-import-folder').click();
    });

    document.getElementById('input-import-folder').addEventListener('change', async function (e) {
      if (!e.target.files || !e.target.files.length) return;
      try {
        const proj = await StageCraft.Storage.importDirectoryFileList(e.target.files);
        StageCraft.Store.initProject(proj, { save: true });
        showToast('Imported production from folder.', 'success');
      } catch (err) {
        showToast(err.message || 'Failed to import folder.', 'error');
      } finally {
        e.target.value = '';
      }
    });

    document.getElementById('act-import-zip').addEventListener('click', function () {
      folderMenu.classList.add('hidden');
      document.getElementById('input-import-zip').click();
    });

    document.getElementById('input-import-zip').addEventListener('change', async function (e) {
      if (!e.target.files || !e.target.files[0]) return;
      try {
        const proj = await StageCraft.Storage.importZipFile(e.target.files[0]);
        StageCraft.Store.initProject(proj, { save: true });
        showToast('Imported production from .zip archive.', 'success');
      } catch (err) {
        showToast(err.message || 'Failed to import .zip file.', 'error');
      } finally {
        e.target.value = '';
      }
    });

    document.getElementById('act-new-project').addEventListener('click', function () {
      folderMenu.classList.add('hidden');
      App.confirm('New Empty Production', 'Replace current workspace with a blank production? Make sure you exported or linked a folder first.', function () {
        StageCraft.Store.initProject(StageCraft.createEmptyProject('New Theater Production'), { save: true });
        showToast('Created blank production.', 'info');
      });
    });

    document.getElementById('act-load-demo').addEventListener('click', function () {
      folderMenu.classList.add('hidden');
      App.confirm('Load Sample Production', 'Replace current workspace with "The Glass Conservatory" sample production?', function () {
        StageCraft.Store.initProject(StageCraft.createDemoProject(), { save: true });
        showToast('Loaded sample production.', 'success');
      });
    });

    // Dialog close buttons
    document.querySelectorAll('[data-close-dialog]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const dlg = btn.closest('dialog');
        if (dlg) dlg.close();
      });
    });

    // Stage Settings Submit
    document.getElementById('form-stage-settings').addEventListener('submit', function (e) {
      e.preventDefault();
      StageCraft.Store.updateStageSettings({
        width: Number(document.getElementById('stg-width').value),
        depth: Number(document.getElementById('stg-depth').value),
        unit: document.getElementById('stg-unit').value,
        showZones: document.getElementById('stg-show-zones').checked,
        showPaths: document.getElementById('stg-show-paths').checked,
        flipStageLR: document.getElementById('stg-flip-lr').checked
      });
      document.getElementById('dialog-stage-settings').close();
    });

    // Scene Dialog Submit
    document.getElementById('form-scene').addEventListener('submit', function (e) {
      e.preventDefault();
      const charIds = Array.from(document.querySelectorAll('#scn-characters-list input:checked')).map(function (cb) {
        return cb.value;
      });
      StageCraft.Store.saveSceneDetails({
        id: document.getElementById('scn-id').value || null,
        title: document.getElementById('scn-title').value,
        durationMin: Number(document.getElementById('scn-duration').value),
        summary: document.getElementById('scn-summary').value,
        characterIds: charIds
      });
      document.getElementById('dialog-scene').close();
    });

    // Cast Dialog Controls
    document.getElementById('cst-actor-select').addEventListener('change', function (e) {
      document.getElementById('cst-new-actor-wrap').classList.toggle('hidden', e.target.value !== '__new__');
    });
    document.getElementById('cst-color-presets').addEventListener('click', function (e) {
      const btn = e.target.closest('[data-cast-swatch]');
      if (btn) document.getElementById('cst-char-color').value = btn.getAttribute('data-cast-swatch');
    });
    document.getElementById('form-cast').addEventListener('submit', function (e) {
      e.preventDefault();
      StageCraft.Store.saveCharacter({
        id: document.getElementById('cst-char-id').value || null,
        name: document.getElementById('cst-char-name').value,
        color: document.getElementById('cst-char-color').value,
        actorId: document.getElementById('cst-actor-select').value,
        newActorName: document.getElementById('cst-new-actor-name').value
      });
      document.getElementById('dialog-cast').close();
    });

    // Confirm Dialog
    document.getElementById('confirm-cancel').addEventListener('click', function () {
      confirmCallback = null;
      document.getElementById('dialog-confirm').close();
    });
    document.getElementById('confirm-ok').addEventListener('click', function () {
      const cb = confirmCallback;
      confirmCallback = null;
      document.getElementById('dialog-confirm').close();
      if (cb) cb();
    });

    // Script Cue Picker Dialog events
    document.getElementById('scp-search').addEventListener('input', renderScriptCueResults);
    document.getElementById('scp-type-filter').addEventListener('change', renderScriptCueResults);
    document.getElementById('scp-char-filter').addEventListener('change', renderScriptCueResults);
    document.getElementById('scp-current-scene-only').addEventListener('change', renderScriptCueResults);
    document.getElementById('scp-results-list').addEventListener('click', function (e) {
      const btn = e.target.closest('[data-pick-script-cue]');
      if (!btn) return;
      const id = btn.getAttribute('data-pick-script-cue');
      const st = StageCraft.Store.getState();
      const parsed = StageCraft.ScriptUI.getParsed((st.project.script && st.project.script.text) || '');
      const el = parsed.cueableElements.find(function (x) { return x.id === id; });
      if (el) {
        StageCraft.Store.linkBeatToScriptCue(el.id, el.cuePreview || el.rawText || '');
        StageCraft.Store.toast('Linked script cue to beat.', 'success');
      }
      document.getElementById('dialog-script-cue').close();
    });

    // Script Import Scenes & Characters Dialog events
    document.getElementById('sci-chars-all').addEventListener('change', function (e) {
      document.querySelectorAll('#sci-chars-list input[name="sci-char"]').forEach(function (cb) {
        cb.checked = e.target.checked;
      });
    });
    document.getElementById('sci-scenes-all').addEventListener('change', function (e) {
      document.querySelectorAll('#sci-scenes-list input[name="sci-scene"]').forEach(function (cb) {
        cb.checked = e.target.checked;
      });
    });
    document.getElementById('sci-confirm-btn').addEventListener('click', function () {
      if (!pendingScriptImport) {
        document.getElementById('dialog-script-import').close();
        return;
      }
      const selectedCharKeys = Array.from(document.querySelectorAll('#sci-chars-list input[name="sci-char"]:checked')).map(function (cb) {
        return cb.value;
      });
      const missingScenes = pendingScriptImport.analysis.missingScenes || [];
      const selectedScenes = Array.from(document.querySelectorAll('#sci-scenes-list input[name="sci-scene"]:checked')).map(function (cb) {
        return missingScenes[Number(cb.value)];
      }).filter(Boolean);

      const res = StageCraft.Store.importScriptEntities({
        characterKeys: selectedCharKeys,
        scenes: selectedScenes
      });
      pendingScriptImport = null;
      document.getElementById('dialog-script-import').close();
      StageCraft.Store.toast(
        'Created ' + res.createdCharacters + ' character(s) and ' + res.createdScenes + ' scene(s) from script.',
        'success'
      );
    });

    // Script Character Highlights Dialog events
    document.getElementById('shl-char-list').addEventListener('click', function (e) {
      const btn = e.target.closest('[data-shl-char]');
      if (btn) {
        StageCraft.Store.toggleHighlightCharacter(btn.getAttribute('data-shl-char'));
      }
    });
    document.getElementById('shl-dim-chk').addEventListener('change', function (e) {
      StageCraft.Store.setDimUnhighlighted(e.target.checked);
    });
    document.getElementById('shl-clear-btn').addEventListener('click', function () {
      StageCraft.Store.clearHighlightedCharacters();
      StageCraft.Store.setDimUnhighlighted(false);
    });

    // Keyboard shortcuts
    document.addEventListener('keydown', function (e) {
      const tag = (e.target && e.target.tagName) || '';
      const isEditingText = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
      const state = StageCraft.Store.getState();

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z' && !isEditingText && state.ui.activeTab === 'blocking') {
        e.preventDefault();
        if (e.shiftKey) StageCraft.Store.redo();
        else StageCraft.Store.undo();
        return;
      }

      if (isEditingText || document.querySelector('dialog[open]')) return;

      if (state.ui.activeTab === 'director') {
        if (e.code === 'Space') {
          e.preventDefault();
          if (e.shiftKey) StageCraft.DirectorUI.stepBackward();
          else StageCraft.DirectorUI.stepForward();
        } else if (e.key === 'ArrowDown' || e.key === 'ArrowRight') {
          e.preventDefault();
          StageCraft.DirectorUI.stepForward();
        } else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') {
          e.preventDefault();
          StageCraft.DirectorUI.stepBackward();
        }
        return;
      }

      if (state.ui.activeTab !== 'blocking') return;

      const anim = StageCraft.BlockingUI.getAnimator();
      if (e.code === 'Space' && anim) {
        e.preventDefault();
        anim.togglePlay();
      } else if (e.key === 'ArrowLeft' && anim) {
        e.preventDefault();
        anim.stop();
        anim.stepPrev();
      } else if (e.key === 'ArrowRight' && anim) {
        e.preventDefault();
        anim.stop();
        anim.stepNext();
      } else if (e.key === 'Escape') {
        StageCraft.Store.setSelected(null);
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && state.ui.selected && !state.ui.readOnly && !StageCraft.isMobileViewport()) {
        e.preventDefault();
        const sel = state.ui.selected;
        if (sel.type === 'character') StageCraft.Store.removeCharacterFromBeat(sel.id);
        else if (sel.type === 'fixedProp') StageCraft.Store.deleteFixedProp(sel.id);
        else if (sel.type === 'mobileProp') StageCraft.Store.deleteMobileProp(sel.id, false);
      }
    });

    if (window.matchMedia) {
      const mql = window.matchMedia('(max-width: 900px)');
      const onViewportChange = function () {
        const st = StageCraft.Store.getState();
        if (st.ui.activeTab === 'blocking') {
          StageCraft.BlockingUI.render(st, 'viewport');
        }
      };
      if (mql.addEventListener) mql.addEventListener('change', onViewportChange);
      else if (mql.addListener) mql.addListener(onViewportChange);
    }
  }

  async function bootstrap() {
    injectStaticUiIcons();

    try {
      const savedTheme = localStorage.getItem('stagecraft_theme');
      if (savedTheme === 'light' || savedTheme === 'dark') applyTheme(savedTheme);
    } catch (e) {
      // Ignore
    }

    StageCraft.Store.setToastFn(showToast);
    StageCraft.BlockingUI.init(document.getElementById('view-blocking'));
    StageCraft.ScriptUI.init(document.getElementById('view-script'));
    StageCraft.DirectorUI.init(document.getElementById('view-director'));
    StageCraft.ReadingUI.init(document.getElementById('view-reading'));
    StageCraft.NotesUI.init(
      document.getElementById('view-notepad'),
      document.getElementById('quick-notes-body')
    );

    StageCraft.Store.subscribe(renderApp);
    bindGlobalEvents();

    let project = await StageCraft.Storage.loadCachedProject();
    let isFirstRun = false;
    if (!project) {
      project = StageCraft.createDemoProject();
      isFirstRun = true;
    }

    const params = new URLSearchParams(window.location.search);
    const roMode = params.get('mode') === 'readonly';
    const roSceneId = roMode ? (params.get('scene') || (project.scenes[0] && project.scenes[0].id)) : null;

    StageCraft.Store.initProject(project, {
      save: isFirstRun,
      readOnlySceneId: roSceneId
    });

    const folderName = await StageCraft.Storage.restoreLinkedHandleInfo();
    if (folderName) {
      StageCraft.Store.setLinkedFolderName(folderName);
    }

    // Register offline Service Worker when served over HTTP/HTTPS
    if ('serviceWorker' in navigator && (location.protocol === 'http:' || location.protocol === 'https:')) {
      navigator.serviceWorker.register('./sw.js', { scope: './' }).catch(function () {
        // Ignore registration errors in restricted contexts
      });
    }
  }

  document.addEventListener('DOMContentLoaded', bootstrap);
})(window);
