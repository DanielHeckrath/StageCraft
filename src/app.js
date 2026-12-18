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
    if (reason === 'save-status') {
      const saveBadge = document.getElementById('save-status-badge');
      if (saveBadge) saveBadge.textContent = state.ui.saveStatus;
      return;
    }
    const shell = document.getElementById('app');
    shell.classList.toggle('is-readonly', !!state.ui.readOnly);
    const isPageScroll = !state.ui.readOnly && state.ui.activeTab === 'reading';
    shell.classList.toggle('is-page-scroll', isPageScroll);
    document.documentElement.classList.toggle('is-page-scroll', isPageScroll);

    const titleInp = document.getElementById('project-title-input');
    if (titleInp) {
      titleInp.disabled = !!state.ui.folderReadOnly;
      if (document.activeElement !== titleInp && titleInp.value !== state.project.title) {
        titleInp.value = state.project.title;
      }
    }

    const roBadge = document.getElementById('folder-ro-badge');
    if (roBadge) {
      roBadge.classList.toggle('hidden', !state.ui.folderReadOnly);
    }

    const saveBadge = document.getElementById('save-status-badge');
    if (saveBadge) saveBadge.textContent = state.ui.saveStatus;

    const notesPill = document.getElementById('notes-count-pill');
    if (notesPill) notesPill.textContent = String((state.project.notes || []).length);

    // Folder menu status
    const folderStatus = document.getElementById('folder-link-status');
    const saveNowBtn = document.getElementById('act-save-folder-now');
    const unlinkBtn = document.getElementById('act-unlink-folder');
    const linkedLocal = StageCraft.Storage.getLinkedFolderName();
    const gdriveInfo = StageCraft.GoogleDrive ? StageCraft.GoogleDrive.getLinkedInfo() : null;
    const isGdrive = state.ui.syncBackend === 'gdrive' && gdriveInfo;
    const ro = !!state.ui.folderReadOnly;

    if (folderStatus) {
      if (isGdrive) {
        folderStatus.textContent = 'Google Drive: ' + gdriveInfo.folderName + (ro ? ' (Read-Only)' : ' (Read/Write)');
      } else if (linkedLocal) {
        folderStatus.textContent = 'Local folder: ' + linkedLocal;
      } else {
        folderStatus.textContent = 'No folder linked (using offline browser storage)';
      }
    }
    if (saveNowBtn) saveNowBtn.classList.toggle('hidden', !linkedLocal || ro);
    if (unlinkBtn) unlinkBtn.classList.toggle('hidden', !linkedLocal);

    const gdRefreshBtn = document.getElementById('act-refresh-gdrive');
    const gdSaveBtn = document.getElementById('act-save-gdrive-now');
    const gdUnlinkBtn = document.getElementById('act-unlink-gdrive');
    if (gdRefreshBtn) gdRefreshBtn.classList.toggle('hidden', !isGdrive);
    if (gdSaveBtn) gdSaveBtn.classList.toggle('hidden', !isGdrive || ro);
    if (gdUnlinkBtn) gdUnlinkBtn.classList.toggle('hidden', !isGdrive);

    ['act-link-folder', 'act-import-folder', 'act-import-zip', 'act-new-project', 'act-load-demo'].forEach(function (id) {
      const btn = document.getElementById(id);
      if (btn) btn.classList.toggle('hidden', ro);
    });

    // Tabs & mobile "More" menu
    const secondaryLabels = {
      director: 'Director View',
      reading: 'Rehearsals',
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
  let nuudleBatchFiles = [];
  let nuudleMerged = null;
  let nuudleMappings = {};
  let nuudleParseErrors = [];
  let asLastStage = 'all';
  let asLastEarliest = '';
  let asLastLatest = '';
  let asLastProjectTitle = '';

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

      const stageDurEl = document.getElementById('scn-stage-durations');
      if (stageDurEl) {
        const baseMin = Math.max(5, Number(scene ? scene.durationMin : 20) || 20);
        const mults = (project.rehearsalPlan && project.rehearsalPlan.defaultDurationMultipliers) || {};
        stageDurEl.innerHTML = StageCraft.REHEARSAL_TYPES.map(function (st) {
          const mult = mults[st.id] != null ? Number(mults[st.id]) : st.defaultDurationMultiplier;
          const autoMin = Math.max(5, Math.round((baseMin * mult) / 5) * 5);
          const hasCustom = scene && StageCraft.Store.hasCustomSceneDuration(scene.id, st.id);
          const valAttr = hasCustom ? String(StageCraft.Store.getSceneStageDuration(scene.id, st.id)) : '';
          return [
            '<label class="scn-stage-dur-item">',
            '  <span><span class="rehearsal-type-dot" style="background:' + st.color + '"></span> ' + StageCraft.escapeHtml(st.shortLabel) + '</span>',
            '  <input type="number" class="input-sm" min="5" max="480" step="5" data-scn-stage-dur="' + st.id + '" value="' + StageCraft.escapeHtml(valAttr) + '" placeholder="Auto: ' + autoMin + 'm">',
            '</label>'
          ].join('');
        }).join('');
      }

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
    },

    openGoogleDriveDialog: function () {
      const dlg = document.getElementById('dialog-gdrive');
      document.getElementById('gd-client-id').value = StageCraft.GoogleDrive.getClientId();
      document.getElementById('gd-origin-hint').textContent = window.location.origin;
      updateGoogleDriveDialogUI();
      dlg.showModal();
      if (StageCraft.GoogleDrive.isSignedIn()) {
        loadGoogleDriveFolders();
      }
    },

    openOnboardingDialog: function () {
      const dlg = document.getElementById('dialog-onboarding');
      if (!dlg) return;
      const localDesc = document.getElementById('onb-local-desc');
      if (localDesc) {
        localDesc.textContent = StageCraft.Storage.isFileSystemAccessSupported()
          ? 'Sync directly with a folder on your device so you can transfer it between devices.'
          : 'Import a project folder from disk (live folder sync requires Chrome/Edge).';
      }
      if (!dlg.open) dlg.showModal();
    },

    openNuudleImportDialog: function () {
      const dlg = document.getElementById('dialog-nuudle-import');
      if (!dlg) return;
      nuudleBatchFiles = [];
      nuudleMerged = null;
      nuudleMappings = {};
      nuudleParseErrors = [];
      const inp = document.getElementById('nuudle-file-input');
      if (inp) inp.value = '';
      renderNuudleImportDialog();
      dlg.showModal();
    },

    openAutoSuggestDialog: function () {
      const dlg = document.getElementById('dialog-auto-suggest');
      if (!dlg) return;
      const project = StageCraft.Store.getState().project;
      if (!project) return;

      const stageSel = document.getElementById('as-stage');
      if (stageSel) {
        stageSel.innerHTML = [
          '<option value="all">All Stages (Table Read &rarr; Blocking &rarr; Polishing &rarr; Dress)</option>',
          StageCraft.REHEARSAL_TYPES.map(function (st) {
            return '<option value="' + st.id + '">' + StageCraft.escapeHtml(st.label) + '</option>';
          }).join('')
        ].join('');
        stageSel.value = asLastStage || 'all';
      }

      if (asLastProjectTitle !== project.title) {
        asLastProjectTitle = project.title || '';
        asLastEarliest = '';
        asLastLatest = '';
      }

      const sortedDates = (project.availabilityDates || []).slice().sort(
        StageCraft.Nuudle
          ? StageCraft.Nuudle.compareDates
          : function (a, b) {
              return String(a.date || '').localeCompare(String(b.date || ''));
            }
      );
      const minDate = sortedDates.length ? sortedDates[0].date : '';
      const maxDate = sortedDates.length ? sortedDates[sortedDates.length - 1].date : '';

      const earlyInp = document.getElementById('as-earliest-date');
      const lateInp = document.getElementById('as-latest-date');
      if (earlyInp) {
        earlyInp.min = minDate;
        earlyInp.max = maxDate;
        earlyInp.value = asLastEarliest || minDate;
      }
      if (lateInp) {
        lateInp.min = minDate;
        lateInp.max = maxDate;
        lateInp.value = asLastLatest || maxDate;
      }

      const hintEl = document.getElementById('as-range-hint');
      if (hintEl) {
        hintEl.textContent = sortedDates.length
          ? 'Available dates: ' + formatNuudleDateWithYear(minDate) + ' – ' + formatNuudleDateWithYear(maxDate) + ' (' + sortedDates.length + ' dates)'
          : 'No rehearsal dates available yet. Add dates or import a Nuudle CSV first.';
      }

      updateAutoSuggestPreview();
      dlg.showModal();
    }
  };

  function updateAutoSuggestPreview() {
    const project = StageCraft.Store.getState().project;
    const previewEl = document.getElementById('as-preview');
    const confirmBtn = document.getElementById('as-confirm-btn');
    const stageSel = document.getElementById('as-stage');
    const earlyInp = document.getElementById('as-earliest-date');
    const lateInp = document.getElementById('as-latest-date');
    if (!previewEl || !confirmBtn || !project) return;

    const stage = stageSel ? stageSel.value : 'all';
    const earliest = earlyInp ? String(earlyInp.value || '').trim() : '';
    const latest = lateInp ? String(lateInp.value || '').trim() : '';

    previewEl.classList.remove('is-error', 'is-warn');

    if (earliest && latest && earliest > latest) {
      previewEl.classList.add('is-error');
      previewEl.textContent = 'Earliest start date cannot be after latest date.';
      confirmBtn.disabled = true;
      return;
    }

    const dates = project.availabilityDates || [];
    const matchingDates = dates.filter(function (d) {
      const ds = String(d.date || '');
      return (!earliest || ds >= earliest) && (!latest || ds <= latest);
    });

    const stagesToCheck = stage === 'all'
      ? StageCraft.REHEARSAL_TYPES
      : [StageCraft.getRehearsalType(stage)];
    let remainingRuns = 0;
    (project.scenes || []).forEach(function (sc) {
      stagesToCheck.forEach(function (st) {
        remainingRuns += StageCraft.Store.getSceneStageStats(sc.id, st.id).remaining;
      });
    });

    if (!dates.length) {
      previewEl.classList.add('is-warn');
      previewEl.textContent = 'No rehearsal dates exist yet. Add dates or import a Nuudle poll first.';
      confirmBtn.disabled = true;
      return;
    }

    if (matchingDates.length === 0) {
      previewEl.classList.add('is-warn');
      previewEl.textContent = '0 rehearsal dates fall inside the selected date window.';
      confirmBtn.disabled = true;
      return;
    }

    if (remainingRuns === 0) {
      previewEl.textContent = 'All scene rehearsal goals for the selected stage(s) are already scheduled or completed.';
      confirmBtn.disabled = true;
      return;
    }

    const rangeText = earliest || latest
      ? (earliest ? formatNuudleDateWithYear(earliest) : 'Start') + ' – ' + (latest ? formatNuudleDateWithYear(latest) : 'End')
      : 'Full range';
    previewEl.textContent = matchingDates.length + ' rehearsal date(s) in range (' + rangeText + ') • ' + remainingRuns + ' unscheduled scene run(s) to place.';
    confirmBtn.disabled = false;
  }

  function formatNuudleDateWithYear(dateStr) {
    if (!dateStr) return '';
    const d = new Date(dateStr + 'T12:00:00');
    if (isNaN(d.getTime())) return dateStr;
    return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
  }

  function recomputeNuudleBatch() {
    const project = StageCraft.Store.getState().project || { actors: [] };
    if (!nuudleBatchFiles.length) {
      nuudleMerged = null;
      nuudleMappings = {};
      return;
    }
    nuudleMerged = StageCraft.Nuudle.mergeBatches(nuudleBatchFiles);
    const suggested = StageCraft.Nuudle.suggestActorMatches(nuudleMerged.participants, project.actors || []);
    const nextMappings = {};
    nuudleMerged.participants.forEach(function (p) {
      if (nuudleMappings[p.key]) {
        nextMappings[p.key] = nuudleMappings[p.key];
      } else {
        nextMappings[p.key] = suggested[p.key] || {
          action: 'create',
          actorId: '',
          newActorName: p.csvName,
          matchType: 'new'
        };
      }
    });
    nuudleMappings = nextMappings;
  }

  async function addNuudleFiles(fileList) {
    if (!fileList || !fileList.length) return;
    nuudleParseErrors = [];
    for (let i = 0; i < fileList.length; i++) {
      const file = fileList[i];
      try {
        const text = await file.text();
        const parsed = StageCraft.Nuudle.parseNuudleCsv(text, file.name);
        const existingIdx = nuudleBatchFiles.findIndex(function (f) {
          return f.filename === parsed.filename;
        });
        if (existingIdx !== -1) {
          nuudleBatchFiles[existingIdx] = parsed;
        } else {
          nuudleBatchFiles.push(parsed);
        }
      } catch (err) {
        nuudleParseErrors.push((err && err.message) || ('Could not parse "' + file.name + '".'));
      }
    }
    recomputeNuudleBatch();
    renderNuudleImportDialog();
  }

  function matchBadgeInfo(mapping) {
    if (!mapping || mapping.action === 'skip') {
      return { cls: 'nuudle-badge-skip', label: 'Skipped' };
    }
    if (mapping.action === 'create') {
      return { cls: 'nuudle-badge-new', label: 'New actor' };
    }
    if (mapping.matchType === 'exact') {
      return { cls: 'nuudle-badge-exact', label: 'Exact match' };
    }
    if (mapping.matchType === 'alias') {
      return { cls: 'nuudle-badge-exact', label: 'Alias match' };
    }
    if (mapping.matchType === 'first-name') {
      return { cls: 'nuudle-badge-fuzzy', label: 'First-name match' };
    }
    return { cls: 'nuudle-badge-exact', label: 'Matched' };
  }

  function updateNuudleConfirmAndWarnings() {
    const dupEl = document.getElementById('nuudle-dup-warning');
    const confirmBtn = document.getElementById('nuudle-confirm-btn');
    if (!dupEl || !confirmBtn) return;

    if (!nuudleMerged || !nuudleMerged.dates.length) {
      dupEl.classList.add('hidden');
      dupEl.textContent = '';
      confirmBtn.disabled = true;
      return;
    }

    const project = StageCraft.Store.getState().project || { actors: [] };
    const countsByActor = {};
    let hasInvalidCreate = false;

    nuudleMerged.participants.forEach(function (p) {
      const m = nuudleMappings[p.key];
      if (!m) return;
      if (m.action === 'match' && m.actorId) {
        countsByActor[m.actorId] = countsByActor[m.actorId] || [];
        countsByActor[m.actorId].push(p.csvName);
      } else if (m.action === 'create') {
        if (!String(m.newActorName || '').trim()) {
          hasInvalidCreate = true;
        }
      }
    });

    const dups = Object.keys(countsByActor).filter(function (aid) {
      return countsByActor[aid].length > 1;
    });
    if (dups.length) {
      const dupLabels = dups.map(function (aid) {
        const actor = (project.actors || []).find(function (a) { return a.id === aid; });
        return (actor ? actor.name : aid) + ' (' + countsByActor[aid].join(', ') + ')';
      });
      dupEl.textContent = 'Multiple CSV rows map to the same actor: ' + dupLabels.join('; ') + '. Later rows will override earlier answers on overlapping dates.';
      dupEl.classList.remove('hidden');
    } else {
      dupEl.classList.add('hidden');
      dupEl.textContent = '';
    }

    confirmBtn.disabled = hasInvalidCreate;
  }

  function renderNuudleImportDialog() {
    const filesEl = document.getElementById('nuudle-files-list');
    const feedbackEl = document.getElementById('nuudle-feedback');
    const summaryEl = document.getElementById('nuudle-summary');
    const mapSection = document.getElementById('nuudle-mapping-section');
    const mapList = document.getElementById('nuudle-mapping-list');
    if (!filesEl || !feedbackEl || !summaryEl || !mapSection || !mapList) return;

    // 1. Loaded files chips
    if (nuudleBatchFiles.length) {
      filesEl.classList.remove('hidden');
      filesEl.innerHTML = nuudleBatchFiles.map(function (f, idx) {
        return [
          '<span class="nuudle-file-chip">',
          '  <strong>' + StageCraft.escapeHtml(f.filename) + '</strong>',
          '  <span class="muted small">' + f.dates.length + ' dates &bull; ' + f.participants.length + ' people</span>',
          '  <button type="button" class="btn-tiny text-danger" data-nuudle-remove-file="' + idx + '" aria-label="Remove ' + StageCraft.escapeHtml(f.filename) + '">&times;</button>',
          '</span>'
        ].join('');
      }).join('');
    } else {
      filesEl.classList.add('hidden');
      filesEl.innerHTML = '';
    }

    // 2. Errors & warnings
    const allWarnings = nuudleParseErrors.concat(nuudleMerged ? (nuudleMerged.warnings || []) : []);
    if (allWarnings.length) {
      feedbackEl.classList.remove('hidden');
      feedbackEl.classList.toggle('is-error', nuudleParseErrors.length > 0);
      feedbackEl.innerHTML = allWarnings.slice(0, 6).map(function (w) {
        return '<div>' + StageCraft.escapeHtml(w) + '</div>';
      }).join('') + (allWarnings.length > 6 ? '<div class="muted small">+ ' + (allWarnings.length - 6) + ' more notice(s)</div>' : '');
    } else {
      feedbackEl.classList.add('hidden');
      feedbackEl.classList.remove('is-error');
      feedbackEl.innerHTML = '';
    }

    if (!nuudleMerged || !nuudleMerged.dates.length) {
      summaryEl.classList.add('hidden');
      summaryEl.innerHTML = '';
      mapSection.classList.add('hidden');
      mapList.innerHTML = '';
      updateNuudleConfirmAndWarnings();
      return;
    }

    // 3. Summary
    const project = StageCraft.Store.getState().project || { actors: [], characters: [], availabilityDates: [] };
    const existingKeys = {};
    (project.availabilityDates || []).forEach(function (dt) {
      existingKeys[StageCraft.Nuudle.dateSlotKey(dt.date, dt.time)] = true;
    });
    let newDatesCount = 0;
    let updateDatesCount = 0;
    nuudleMerged.dates.forEach(function (d) {
      if (existingKeys[d.key]) updateDatesCount++;
      else newDatesCount++;
    });

    const firstDate = formatNuudleDateWithYear(nuudleMerged.dates[0].date);
    const lastDate = formatNuudleDateWithYear(nuudleMerged.dates[nuudleMerged.dates.length - 1].date);
    const rangeTxt = firstDate === lastDate ? firstDate : (firstDate + ' – ' + lastDate);

    summaryEl.classList.remove('hidden');
    summaryEl.innerHTML = [
      '<strong>Ready to import ' + nuudleMerged.dates.length + ' rehearsal date(s)</strong>',
      '<span class="muted small">(' + newDatesCount + ' new, ' + updateDatesCount + ' updating existing) &bull; ' + StageCraft.escapeHtml(rangeTxt) + ' &bull; ' + nuudleMerged.participants.length + ' participant(s)</span>'
    ].join(' ');

    // 4. Actor matching rows
    const charsByActor = {};
    (project.characters || []).forEach(function (ch) {
      if (!ch.actorId) return;
      charsByActor[ch.actorId] = charsByActor[ch.actorId] || [];
      charsByActor[ch.actorId].push(ch.name);
    });

    mapSection.classList.remove('hidden');
    mapList.innerHTML = nuudleMerged.participants.map(function (p) {
      const m = nuudleMappings[p.key] || { action: 'create', actorId: '', newActorName: p.csvName, matchType: 'new' };
      const badge = matchBadgeInfo(m);
      const selVal = m.action === 'match' && m.actorId
        ? ('actor:' + m.actorId)
        : (m.action === 'skip' ? '__skip__' : '__create__');

      const actorOpts = (project.actors || []).map(function (a) {
        const roles = charsByActor[a.id];
        const label = roles && roles.length ? (a.name + ' (' + roles.join(', ') + ')') : a.name;
        const val = 'actor:' + a.id;
        return '<option value="' + StageCraft.escapeHtml(val) + '"' + (selVal === val ? ' selected' : '') + '>' + StageCraft.escapeHtml(label) + '</option>';
      }).join('');

      const counts = p.counts || { available: 0, maybe: 0, unavailable: 0, unknown: 0 };
      const keyAttr = StageCraft.escapeHtml(p.key);

      return [
        '<div class="nuudle-map-row" data-nuudle-row="' + keyAttr + '">',
        '  <div class="nuudle-map-csv">',
        '    <div class="nuudle-map-name-line">',
        '      <strong>' + StageCraft.escapeHtml(p.csvName) + '</strong>',
        '      <span class="nuudle-badge ' + badge.cls + '" data-nuudle-badge="' + keyAttr + '">' + StageCraft.escapeHtml(badge.label) + '</span>',
        '    </div>',
        '    <div class="nuudle-map-stats">',
        '      <span class="nuudle-stat-ok">' + counts.available + ' Yes</span>',
        '      <span class="nuudle-stat-maybe">' + counts.maybe + ' Reserve</span>',
        '      <span class="nuudle-stat-no">' + counts.unavailable + ' No</span>',
        counts.unknown ? '      <span class="nuudle-stat-unk">' + counts.unknown + ' Unknown</span>' : '',
        '    </div>',
        '  </div>',
        '  <div class="nuudle-map-controls">',
        '    <select class="select-sm" data-nuudle-map-select="' + keyAttr + '" aria-label="Match actor for ' + StageCraft.escapeHtml(p.csvName) + '">',
        actorOpts,
        '      <option value="__create__"' + (selVal === '__create__' ? ' selected' : '') + '>+ Create new actor…</option>',
        '      <option value="__skip__"' + (selVal === '__skip__' ? ' selected' : '') + '>— Skip (do not import) —</option>',
        '    </select>',
        '    <input type="text" class="' + (m.action === 'create' ? '' : 'hidden') + '" data-nuudle-new-name="' + keyAttr + '" value="' + StageCraft.escapeHtml(m.newActorName || p.csvName) + '" placeholder="New actor name…" aria-label="New actor name for ' + StageCraft.escapeHtml(p.csvName) + '">',
        '  </div>',
        '</div>'
      ].join('');
    }).join('');

    updateNuudleConfirmAndWarnings();
  }

  function closeOnboardingIfOpen() {
    const dlg = document.getElementById('dialog-onboarding');
    if (dlg && dlg.open) dlg.close();
  }

  async function linkLocalFolderFlow(fromOnboarding) {
    if (fromOnboarding && !StageCraft.Storage.isFileSystemAccessSupported()) {
      document.getElementById('input-import-folder').click();
      return;
    }
    try {
      StageCraft.GoogleDrive.unlink();
      const res = await StageCraft.Storage.linkFolder(StageCraft.Store.getState().project);
      if (res.action === 'loaded' || !StageCraft.Store.getState().project) {
        StageCraft.Store.initProject(res.project, { save: false });
      }
      StageCraft.Store.setLinkedFolderName(res.folderName);
      closeOnboardingIfOpen();
      if (res.action === 'loaded') {
        showToast('Loaded production from folder "' + res.folderName + '".', 'success');
      } else {
        showToast('Initialized & synced files to folder "' + res.folderName + '".', 'success');
      }
    } catch (err) {
      if (err && err.name === 'AbortError') return;
      showToast(err.message || 'Could not link folder.', 'error');
    }
  }

  let gdMode = 'mydrive';
  let gdBreadcrumbs = [{ id: 'root', name: 'My Drive' }];

  function updateGoogleDriveDialogUI() {
    const signedIn = StageCraft.GoogleDrive.isSignedIn();
    const email = StageCraft.GoogleDrive.getUserEmail ? StageCraft.GoogleDrive.getUserEmail() : '';
    document.getElementById('gd-browser-panel').classList.toggle('hidden', !signedIn);
    document.getElementById('gd-auth-status').textContent = signedIn
      ? (email
          ? 'Signed in as ' + email + '. Browse a folder or paste a shared folder link below.'
          : 'Signed in to Google Drive. Browse a folder or paste a shared folder link below.')
      : 'Sign in with Google to browse My Drive / Shared with me folders.';
    document.getElementById('gd-signin-btn').textContent = signedIn ? 'Switch Account' : 'Sign In with Google';
  }

  async function loadGoogleDriveFolders() {
    const listEl = document.getElementById('gd-folder-list');
    const bcEl = document.getElementById('gd-breadcrumbs');
    const newBtn = document.getElementById('gd-new-folder-btn');
    if (!listEl || !bcEl) return;

    const curr = gdBreadcrumbs[gdBreadcrumbs.length - 1];
    bcEl.innerHTML = gdBreadcrumbs.map(function (b, idx) {
      return '<button type="button" class="btn-tiny" data-gd-crumb="' + idx + '">' + StageCraft.escapeHtml(b.name) + '</button>';
    }).join(' <span class="muted">/</span> ');

    if (newBtn) {
      newBtn.classList.toggle('hidden', gdMode === 'shared' && curr.id === 'shared');
    }

    listEl.innerHTML = '<p class="muted small p-2">Loading folders from Google Drive…</p>';
    try {
      const folders = await StageCraft.GoogleDrive.listFolders(curr.id, gdMode);
      if (!folders.length) {
        listEl.innerHTML = '<p class="muted small p-2">No subfolders here. You can select the current folder or create a new one.</p>';
        return;
      }
      listEl.innerHTML = folders.map(function (f) {
        const isRo = !(f.capabilities && f.capabilities.canAddChildren);
        return [
          '<div class="gd-folder-row">',
          '  <button type="button" class="gd-folder-open" data-gd-open="' + StageCraft.escapeHtml(f.id) + '" data-gd-name="' + StageCraft.escapeHtml(f.name) + '">',
          '    <span>' + StageCraft.UI_ICONS.folder + '</span>',
          '    <strong>' + StageCraft.escapeHtml(f.name) + '</strong>',
          isRo ? '<span class="gd-ro-pill">Read-Only</span>' : '',
          '  </button>',
          '  <button type="button" class="btn btn-xs btn-primary" data-gd-select="' + StageCraft.escapeHtml(f.id) + '">Select</button>',
          '</div>'
        ].join('');
      }).join('');
    } catch (err) {
      listEl.innerHTML = '<p class="text-danger small p-2">' + StageCraft.escapeHtml(err.message || 'Could not list folders.') + '</p>';
    }
  }

  let gdSyncInFlight = false;

  function updateProgressElements(lblEl, pctEl, barEl, progress, busy) {
    if (busy && progress) {
      if (lblEl && progress.message) lblEl.textContent = progress.message;
      const hasTotals = progress.total > 0;
      const pct = hasTotals ? Math.max(0, Math.min(100, Math.round((progress.completed / progress.total) * 100))) : 0;
      if (pctEl) pctEl.textContent = hasTotals ? pct + '%' : '';
      if (barEl) {
        barEl.classList.toggle('is-indeterminate', !hasTotals);
        barEl.style.width = hasTotals ? pct + '%' : '40%';
      }
    } else if (!busy && barEl) {
      barEl.classList.remove('is-indeterminate');
      barEl.style.width = '0%';
      if (pctEl) pctEl.textContent = '';
    }
  }

  function setGlobalDriveSyncModal(busy, title, progress) {
    gdSyncInFlight = !!busy;
    const dlg = document.getElementById('dialog-gdrive-sync');
    const titleEl = document.getElementById('gds-title');
    const lblEl = document.getElementById('gds-label');
    const pctEl = document.getElementById('gds-pct');
    const barEl = document.getElementById('gds-bar');
    if (busy && title && titleEl) titleEl.textContent = title;
    updateProgressElements(lblEl, pctEl, barEl, progress, busy);
    if (!dlg) return;
    if (busy) {
      if (!dlg.open) dlg.showModal();
    } else if (dlg.open) {
      dlg.close();
    }
  }

  function setGoogleDriveSyncing(busy, progress, activeBtn) {
    gdSyncInFlight = !!busy;
    const dlg = document.getElementById('dialog-gdrive');
    const progBox = document.getElementById('gd-sync-progress');
    const progLbl = document.getElementById('gd-sync-progress-label');
    const progPct = document.getElementById('gd-sync-progress-pct');
    const progBar = document.getElementById('gd-sync-progress-bar');

    if (progBox) progBox.classList.toggle('hidden', !busy);
    updateProgressElements(progLbl, progPct, progBar, progress, busy);

    if (dlg) {
      dlg
        .querySelectorAll('[data-gd-select], [data-gd-open], #gd-new-folder-btn, #gd-direct-form button, #gd-signin-btn, [data-close-dialog], [data-gd-mode]')
        .forEach(function (btn) {
          btn.disabled = !!busy;
        });
    }

    if (activeBtn) {
      if (busy) {
        if (!activeBtn.dataset.origText) activeBtn.dataset.origText = activeBtn.textContent;
        activeBtn.innerHTML = '<span class="gd-spinner gd-spinner-xs" aria-hidden="true"></span> Syncing…';
      } else {
        activeBtn.textContent = activeBtn.dataset.origText || 'Select';
      }
    }
  }

  async function connectGoogleDriveFolder(folderId, activeBtn) {
    if (gdSyncInFlight) return;
    setGoogleDriveSyncing(
      true,
      { phase: 'inspecting', message: 'Connecting to Google Drive…', completed: 0, total: 0 },
      activeBtn
    );
    try {
      await StageCraft.Storage.unlinkFolder();
      const res = await StageCraft.GoogleDrive.linkFolder(
        folderId,
        StageCraft.Store.getState().project,
        function (progress) {
          setGoogleDriveSyncing(true, progress, activeBtn);
        }
      );
      if (res.action === 'loaded' || (!StageCraft.Store.getState().project && res.project)) {
        StageCraft.Store.initProject(res.project, { save: false });
      }
      StageCraft.Store.setSyncConnection({
        backend: 'gdrive',
        folderName: res.folderName,
        readOnly: res.readOnly
      });
      closeOnboardingIfOpen();
      document.getElementById('dialog-gdrive').close();
      if (res.action === 'up-to-date') {
        showToast(
          res.readOnly
            ? 'Connected read-only Google Drive folder "' + res.folderName + '" (already up to date).'
            : 'Already up to date with Google Drive "' + res.folderName + '" (skipped full sync).',
          'info'
        );
      } else if (res.readOnly) {
        showToast('Connected read-only Google Drive folder "' + res.folderName + '". Editing disabled.', 'info');
      } else {
        showToast(
          (res.action === 'loaded' ? 'Loaded & synced' : 'Initialized & synced') + ' Google Drive folder "' + res.folderName + '".',
          'success'
        );
      }
    } catch (err) {
      showToast(err.message || 'Could not connect Google Drive folder.', 'error');
    } finally {
      setGoogleDriveSyncing(false, null, activeBtn);
    }
  }

  function renderScriptHighlightsDialog() {
    const listEl = document.getElementById('shl-char-list');
    const dimChk = document.getElementById('shl-dim-chk');
    if (!listEl || !dimChk) return;

    const st = StageCraft.Store.getState();
    const raw = (st.project.script && st.project.script.text) || '';
    const parsed = StageCraft.ScriptUI.getParsed(raw);
    const hl = st.ui.highlightedCharacters || {};

    dimChk.checked = !!st.ui.dimUnhighlighted;
    const hideChk = document.getElementById('shl-hide-chk');
    if (hideChk) hideChk.checked = !!st.ui.hideHighlightedLines;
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
      if (window.scrollX || window.scrollY) {
        window.scrollTo(0, 0);
      }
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

    document.getElementById('act-link-gdrive').addEventListener('click', function () {
      folderMenu.classList.add('hidden');
      App.openGoogleDriveDialog();
    });

    document.getElementById('act-refresh-gdrive').addEventListener('click', async function () {
      folderMenu.classList.add('hidden');
      if (gdSyncInFlight) return;
      try {
        if (!StageCraft.GoogleDrive.isSignedIn()) {
          await StageCraft.GoogleDrive.signIn();
        }
        setGlobalDriveSyncModal(true, 'Refreshing from Google Drive', {
          phase: 'inspecting',
          message: 'Checking Google Drive folder…',
          completed: 0,
          total: 0
        });
        const currProject = StageCraft.Store.getState().project;
        const res = await StageCraft.GoogleDrive.refreshLinkedFolder(currProject, function (progress) {
          setGlobalDriveSyncModal(true, 'Refreshing from Google Drive', progress);
        });
        if (res.action === 'loaded') {
          StageCraft.Store.initProject(res.project, { save: false });
        }
        StageCraft.Store.setSyncConnection({
          backend: 'gdrive',
          folderName: res.folderName,
          readOnly: res.readOnly
        });
        showToast(
          res.action === 'up-to-date'
            ? 'Already up to date with Google Drive "' + res.folderName + '".'
            : 'Refreshed production from Google Drive "' + res.folderName + '".',
          res.action === 'up-to-date' ? 'info' : 'success'
        );
      } catch (err) {
        showToast(err.message || 'Could not refresh from Google Drive.', 'error');
      } finally {
        setGlobalDriveSyncModal(false);
      }
    });

    document.getElementById('act-save-gdrive-now').addEventListener('click', async function () {
      folderMenu.classList.add('hidden');
      if (gdSyncInFlight) return;
      try {
        if (!StageCraft.GoogleDrive.isSignedIn()) {
          await StageCraft.GoogleDrive.signIn();
        }
        setGlobalDriveSyncModal(true, 'Saving to Google Drive', {
          phase: 'uploading',
          message: 'Preparing files for upload…',
          completed: 0,
          total: 0
        });
        const ok = await StageCraft.Store.saveNow(function (progress) {
          setGlobalDriveSyncModal(true, 'Saving to Google Drive', progress);
        });
        showToast(ok ? 'Saved production files to Google Drive.' : 'Read-only folder cannot be saved.', ok ? 'success' : 'info');
      } catch (err) {
        showToast(err.message || 'Could not save to Google Drive.', 'error');
      } finally {
        setGlobalDriveSyncModal(false);
      }
    });

    document.getElementById('act-unlink-gdrive').addEventListener('click', function () {
      folderMenu.classList.add('hidden');
      StageCraft.GoogleDrive.unlink();
      StageCraft.Store.setSyncConnection({ backend: 'none', folderName: null, readOnly: false });
      showToast('Disconnected Google Drive. Local editing restored.', 'info');
    });

    document.getElementById('act-link-folder').addEventListener('click', function () {
      folderMenu.classList.add('hidden');
      linkLocalFolderFlow(false);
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
        closeOnboardingIfOpen();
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
        closeOnboardingIfOpen();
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

    // Scene Dialog Submit & live placeholder updates
    document.getElementById('scn-duration').addEventListener('input', function (e) {
      const baseMin = Math.max(5, Number(e.target.value) || 20);
      const project = StageCraft.Store.getState().project || {};
      const mults = (project.rehearsalPlan && project.rehearsalPlan.defaultDurationMultipliers) || {};
      document.querySelectorAll('#scn-stage-durations [data-scn-stage-dur]').forEach(function (inp) {
        const st = StageCraft.getRehearsalType(inp.getAttribute('data-scn-stage-dur'));
        const mult = mults[st.id] != null ? Number(mults[st.id]) : st.defaultDurationMultiplier;
        const autoMin = Math.max(5, Math.round((baseMin * mult) / 5) * 5);
        inp.placeholder = 'Auto: ' + autoMin + 'm';
      });
    });

    document.getElementById('form-scene').addEventListener('submit', function (e) {
      e.preventDefault();
      const charIds = Array.from(document.querySelectorAll('#scn-characters-list input:checked')).map(function (cb) {
        return cb.value;
      });
      const savedId = StageCraft.Store.saveSceneDetails({
        id: document.getElementById('scn-id').value || null,
        title: document.getElementById('scn-title').value,
        durationMin: Number(document.getElementById('scn-duration').value),
        summary: document.getElementById('scn-summary').value,
        characterIds: charIds
      });
      if (savedId) {
        document.querySelectorAll('#scn-stage-durations [data-scn-stage-dur]').forEach(function (inp) {
          const stId = inp.getAttribute('data-scn-stage-dur');
          StageCraft.Store.setSceneStageDuration(savedId, stId, inp.value);
        });
      }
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

    // Nuudle Poll CSV Import Dialog events
    const nuudleDropzone = document.getElementById('nuudle-dropzone');
    const nuudleFileInput = document.getElementById('nuudle-file-input');
    const nuudleBrowseBtn = document.getElementById('nuudle-browse-btn');
    if (nuudleBrowseBtn && nuudleFileInput) {
      nuudleBrowseBtn.addEventListener('click', function () {
        nuudleFileInput.click();
      });
      nuudleFileInput.addEventListener('change', async function (e) {
        await addNuudleFiles(e.target.files);
        e.target.value = '';
      });
    }
    if (nuudleDropzone) {
      nuudleDropzone.addEventListener('dragover', function (e) {
        e.preventDefault();
        nuudleDropzone.classList.add('is-dragover');
      });
      nuudleDropzone.addEventListener('dragleave', function (e) {
        if (!nuudleDropzone.contains(e.relatedTarget)) {
          nuudleDropzone.classList.remove('is-dragover');
        }
      });
      nuudleDropzone.addEventListener('drop', async function (e) {
        e.preventDefault();
        nuudleDropzone.classList.remove('is-dragover');
        if (e.dataTransfer && e.dataTransfer.files) {
          await addNuudleFiles(e.dataTransfer.files);
        }
      });
    }
    const nuudleFilesList = document.getElementById('nuudle-files-list');
    if (nuudleFilesList) {
      nuudleFilesList.addEventListener('click', function (e) {
        const remBtn = e.target.closest('[data-nuudle-remove-file]');
        if (!remBtn) return;
        const idx = Number(remBtn.getAttribute('data-nuudle-remove-file'));
        if (!isNaN(idx) && idx >= 0 && idx < nuudleBatchFiles.length) {
          nuudleBatchFiles.splice(idx, 1);
          nuudleParseErrors = [];
          recomputeNuudleBatch();
          renderNuudleImportDialog();
        }
      });
    }
    const nuudleMapList = document.getElementById('nuudle-mapping-list');
    if (nuudleMapList) {
      nuudleMapList.addEventListener('change', function (e) {
        const sel = e.target.closest('[data-nuudle-map-select]');
        if (!sel) return;
        const key = sel.getAttribute('data-nuudle-map-select');
        const rowState = nuudleMappings[key];
        if (!rowState) return;
        const val = sel.value;
        if (val === '__create__') {
          rowState.action = 'create';
          rowState.actorId = '';
          rowState.matchType = 'new';
        } else if (val === '__skip__') {
          rowState.action = 'skip';
          rowState.actorId = '';
          rowState.matchType = 'skip';
        } else if (val.indexOf('actor:') === 0) {
          rowState.action = 'match';
          rowState.actorId = val.slice(6);
          rowState.matchType = 'manual';
        }
        const rowEl = sel.closest('[data-nuudle-row]');
        if (rowEl) {
          const inp = rowEl.querySelector('[data-nuudle-new-name]');
          if (inp) inp.classList.toggle('hidden', rowState.action !== 'create');
          const badgeEl = rowEl.querySelector('[data-nuudle-badge]');
          if (badgeEl) {
            const b = matchBadgeInfo(rowState);
            badgeEl.className = 'nuudle-badge ' + b.cls;
            badgeEl.textContent = b.label;
          }
        }
        updateNuudleConfirmAndWarnings();
      });
      nuudleMapList.addEventListener('input', function (e) {
        const inp = e.target.closest('[data-nuudle-new-name]');
        if (!inp) return;
        const key = inp.getAttribute('data-nuudle-new-name');
        if (nuudleMappings[key]) {
          nuudleMappings[key].newActorName = inp.value;
          updateNuudleConfirmAndWarnings();
        }
      });
    }
    const nuudleConfirmBtn = document.getElementById('nuudle-confirm-btn');
    if (nuudleConfirmBtn) {
      nuudleConfirmBtn.addEventListener('click', function () {
        if (!nuudleMerged || !nuudleMerged.dates.length) return;
        const mappingsPayload = nuudleMerged.participants.map(function (p) {
          const m = nuudleMappings[p.key] || { action: 'create', actorId: '', newActorName: p.csvName };
          return {
            csvName: p.csvName,
            action: m.action,
            actorId: m.actorId,
            newActorName: m.newActorName,
            answers: p.answers
          };
        });
        const res = StageCraft.Store.importNuudleAvailability({
          dates: nuudleMerged.dates,
          mappings: mappingsPayload
        });
        document.getElementById('dialog-nuudle-import').close();
        if (res) {
          const parts = [];
          parts.push('Imported ' + (res.addedDates + res.updatedDates) + ' date(s) (' + res.addedDates + ' new, ' + res.updatedDates + ' updated)');
          if (res.matchedActors || res.createdActors) {
            parts.push(res.matchedActors + ' actor(s) matched, ' + res.createdActors + ' created');
          }
          if (res.skippedRows) {
            parts.push(res.skippedRows + ' skipped');
          }
          showToast(parts.join(' • ') + '.', 'success');
        }
      });
    }

    // Auto-Suggest Date-Range Dialog events
    ['as-stage', 'as-earliest-date', 'as-latest-date'].forEach(function (id) {
      const el = document.getElementById(id);
      if (el) {
        el.addEventListener('change', updateAutoSuggestPreview);
        el.addEventListener('input', updateAutoSuggestPreview);
      }
    });
    const asResetBtn = document.getElementById('as-reset-range-btn');
    if (asResetBtn) {
      asResetBtn.addEventListener('click', function () {
        const proj = StageCraft.Store.getState().project;
        const sorted = ((proj && proj.availabilityDates) || []).slice().sort(
          StageCraft.Nuudle
            ? StageCraft.Nuudle.compareDates
            : function (a, b) {
                return String(a.date || '').localeCompare(String(b.date || ''));
              }
        );
        const earlyInp = document.getElementById('as-earliest-date');
        const lateInp = document.getElementById('as-latest-date');
        if (earlyInp) earlyInp.value = sorted.length ? sorted[0].date : '';
        if (lateInp) lateInp.value = sorted.length ? sorted[sorted.length - 1].date : '';
        updateAutoSuggestPreview();
      });
    }
    const asForm = document.getElementById('form-auto-suggest');
    if (asForm) {
      asForm.addEventListener('submit', function (e) {
        e.preventDefault();
        const stageVal = document.getElementById('as-stage').value || 'all';
        const earliestVal = String(document.getElementById('as-earliest-date').value || '').trim();
        const latestVal = String(document.getElementById('as-latest-date').value || '').trim();
        if (earliestVal && latestVal && earliestVal > latestVal) {
          updateAutoSuggestPreview();
          return;
        }
        asLastStage = stageVal;
        asLastEarliest = earliestVal;
        asLastLatest = latestVal;

        const res = StageCraft.Store.autoSuggestReadingSchedule({
          stage: stageVal,
          earliestDate: earliestVal,
          latestDate: latestVal
        });
        document.getElementById('dialog-auto-suggest').close();

        const assigned = typeof res === 'number' ? res : ((res && res.assigned) || 0);
        const unplaced = typeof res === 'object' && res ? (res.unplaced || 0) : 0;
        const stageLabel = stageVal === 'all'
          ? 'across all stages'
          : ('for ' + StageCraft.getRehearsalType(stageVal).label);
        if (assigned > 0 && unplaced === 0) {
          showToast('Scheduled ' + assigned + ' scene run(s) ' + stageLabel + '.', 'success');
        } else if (assigned > 0 && unplaced > 0) {
          showToast('Scheduled ' + assigned + ' run(s) ' + stageLabel + '; ' + unplaced + ' could not fit in valid stage order within the selected dates.', 'info');
        } else if (assigned === 0 && unplaced > 0) {
          showToast('Could not schedule ' + unplaced + ' run(s) within the selected dates without violating stage order.', 'error');
        } else {
          showToast('All scene rehearsal goals in range are already scheduled or completed.', 'info');
        }
      });
    }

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
    const shlHideChk = document.getElementById('shl-hide-chk');
    if (shlHideChk) {
      shlHideChk.addEventListener('change', function (e) {
        StageCraft.Store.setHideHighlightedLines(e.target.checked);
      });
    }
    document.getElementById('shl-clear-btn').addEventListener('click', function () {
      StageCraft.Store.clearHighlightedCharacters();
      StageCraft.Store.setDimUnhighlighted(false);
      StageCraft.Store.setHideHighlightedLines(false);
    });

    // Google Drive Picker Dialog events
    document.getElementById('gd-signin-btn').addEventListener('click', async function () {
      const cid = document.getElementById('gd-client-id').value;
      try {
        await StageCraft.GoogleDrive.signIn(cid, {
          forceAccountSelect: StageCraft.GoogleDrive.isSignedIn()
        });
        updateGoogleDriveDialogUI();
        gdMode = 'mydrive';
        gdBreadcrumbs = [{ id: 'root', name: 'My Drive' }];
        await loadGoogleDriveFolders();
      } catch (err) {
        showToast(err.message || 'Google sign-in failed.', 'error');
      }
    });

    document.querySelectorAll('[data-gd-mode]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        gdMode = btn.getAttribute('data-gd-mode');
        document.querySelectorAll('[data-gd-mode]').forEach(function (b) {
          b.classList.toggle('active', b === btn);
        });
        gdBreadcrumbs = gdMode === 'shared'
          ? [{ id: 'shared', name: 'Shared with me' }]
          : [{ id: 'root', name: 'My Drive' }];
        loadGoogleDriveFolders();
      });
    });

    document.getElementById('gd-breadcrumbs').addEventListener('click', function (e) {
      const crumb = e.target.closest('[data-gd-crumb]');
      if (!crumb) return;
      const idx = Number(crumb.getAttribute('data-gd-crumb'));
      gdBreadcrumbs = gdBreadcrumbs.slice(0, idx + 1);
      loadGoogleDriveFolders();
    });

    document.getElementById('gd-folder-list').addEventListener('click', function (e) {
      const selBtn = e.target.closest('[data-gd-select]');
      if (selBtn) {
        connectGoogleDriveFolder(selBtn.getAttribute('data-gd-select'), selBtn);
        return;
      }
      const openBtn = e.target.closest('[data-gd-open]');
      if (openBtn) {
        gdBreadcrumbs.push({
          id: openBtn.getAttribute('data-gd-open'),
          name: openBtn.getAttribute('data-gd-name')
        });
        loadGoogleDriveFolders();
      }
    });

    document.getElementById('gd-new-folder-btn').addEventListener('click', async function () {
      const curr = gdBreadcrumbs[gdBreadcrumbs.length - 1];
      const currProj = StageCraft.Store.getState().project;
      const title = ((currProj && currProj.title) || 'StageCraft Production').trim();
      try {
        const created = await StageCraft.GoogleDrive.createFolder(title, curr.id);
        await connectGoogleDriveFolder(created.id);
      } catch (err) {
        showToast(err.message || 'Could not create Google Drive folder.', 'error');
      }
    });

    document.getElementById('gd-direct-form').addEventListener('submit', function (e) {
      e.preventDefault();
      const id = StageCraft.GoogleDrive.extractFolderId(document.getElementById('gd-direct-input').value);
      if (!id) {
        showToast('Please paste a valid Google Drive folder URL or folder ID.', 'error');
        return;
      }
      connectGoogleDriveFolder(id);
    });

    document.getElementById('dialog-gdrive').addEventListener('cancel', function (e) {
      if (gdSyncInFlight) e.preventDefault();
    });

    const gdSyncDlg = document.getElementById('dialog-gdrive-sync');
    if (gdSyncDlg) {
      gdSyncDlg.addEventListener('cancel', function (e) {
        if (gdSyncInFlight) e.preventDefault();
      });
    }

    document.getElementById('dialog-gdrive').addEventListener('close', function () {
      if (!StageCraft.Store.getState().project) {
        App.openOnboardingDialog();
      }
    });

    // Onboarding Dialog events
    const onbDlg = document.getElementById('dialog-onboarding');
    if (onbDlg) {
      onbDlg.addEventListener('cancel', function (e) {
        if (!StageCraft.Store.getState().project) {
          e.preventDefault();
        }
      });
      document.getElementById('onb-connect-gdrive').addEventListener('click', function () {
        closeOnboardingIfOpen();
        App.openGoogleDriveDialog();
      });
      document.getElementById('onb-link-local').addEventListener('click', function () {
        linkLocalFolderFlow(true);
      });
      document.getElementById('onb-load-sample').addEventListener('click', function () {
        StageCraft.Store.initProject(StageCraft.createDemoProject(), { save: true });
        closeOnboardingIfOpen();
        showToast('Loaded sample production.', 'success');
      });
      document.getElementById('onb-start-blank').addEventListener('click', function () {
        StageCraft.Store.initProject(StageCraft.createEmptyProject('New Theater Production'), { save: true });
        closeOnboardingIfOpen();
        showToast('Started a blank production.', 'info');
      });
    }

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

      if (state.ui.activeTab === 'script' && !StageCraft.ScriptUI.isEditingSource()) {
        if (e.code === 'Space') {
          e.preventDefault();
          if (e.shiftKey) StageCraft.ScriptUI.stepBackward();
          else StageCraft.ScriptUI.stepForward();
        } else if (e.key === 'ArrowDown' || e.key === 'ArrowRight') {
          e.preventDefault();
          StageCraft.ScriptUI.stepForward();
        } else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') {
          e.preventDefault();
          StageCraft.ScriptUI.stepBackward();
        }
        return;
      }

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

  function syncTopBarHeight() {
    const topBar = document.getElementById('top-bar');
    if (!topBar) return;
    const h = topBar.offsetHeight;
    if (h > 0) {
      document.documentElement.style.setProperty('--top-bar-height', h + 'px');
    }
  }

  async function bootstrap() {
    injectStaticUiIcons();
    syncTopBarHeight();
    const topBarEl = document.getElementById('top-bar');
    if (topBarEl && typeof ResizeObserver === 'function') {
      const roObserver = new ResizeObserver(syncTopBarHeight);
      roObserver.observe(topBarEl);
    } else {
      window.addEventListener('resize', syncTopBarHeight);
    }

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
    const params = new URLSearchParams(window.location.search);
    const roMode = params.get('mode') === 'readonly';

    if (!project) {
      if (roMode) {
        project = StageCraft.createDemoProject();
        const roSceneId = params.get('scene') || (project.scenes[0] && project.scenes[0].id);
        StageCraft.Store.initProject(project, {
          save: false,
          readOnlySceneId: roSceneId
        });
      } else {
        App.openOnboardingDialog();
      }
    } else {
      const roSceneId = roMode ? (params.get('scene') || (project.scenes[0] && project.scenes[0].id)) : null;

      StageCraft.Store.initProject(project, {
        save: false,
        readOnlySceneId: roSceneId
      });

      const folderName = await StageCraft.Storage.restoreLinkedHandleInfo();
      const gdInfo = StageCraft.GoogleDrive ? StageCraft.GoogleDrive.getLinkedInfo() : null;
      if (gdInfo) {
        StageCraft.Store.setSyncConnection({
          backend: 'gdrive',
          folderName: gdInfo.folderName,
          readOnly: gdInfo.readOnly
        });
      } else if (folderName) {
        StageCraft.Store.setLinkedFolderName(folderName);
      }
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
