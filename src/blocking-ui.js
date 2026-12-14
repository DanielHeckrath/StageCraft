(function (global) {
  'use strict';

  const StageCraft = (global.StageCraft = global.StageCraft || {});

  let container = null;
  let stageView = null;
  let animator = null;
  let propIconFilter = '';
  let lastRenderedContextKey = '';
  let lastTimelineSceneId = '';
  let lastInspectorSceneId = '';
  let lastInspectorBeatId = '';

  function syncInputValue(inputEl, val) {
    if (!inputEl) return;
    if (document.activeElement !== inputEl && inputEl.value !== String(val)) {
      inputEl.value = String(val);
    }
  }

  function buildSkeleton() {
    container.innerHTML = [
      '<div class="blocking-layout">',
      '  <div class="blocking-toolbar" id="blk-toolbar"></div>',
      '  <div class="cue-banner" id="blk-cue-banner"></div>',
      '  <div class="blocking-workspace">',
      '    <aside class="blocking-palette" id="blk-palette"></aside>',
      '    <div class="blocking-stage-wrap" id="blk-stage-host"></div>',
      '    <aside class="blocking-inspector" id="blk-inspector"></aside>',
      '  </div>',
      '  <div class="beat-timeline-bar" id="blk-timeline"></div>',
      '</div>'
    ].join('');

    const stageHost = container.querySelector('#blk-stage-host');
    stageView = new StageCraft.StageView(stageHost, {
      isAnimating: function () {
        return animator ? animator.isAnimating() : false;
      },
      onLiveDrag: function (st) {
        renderInspector(st, true);
      },
      onDragEnd: function (st) {
        renderInspector(st, false);
        renderTimeline(st);
      }
    });

    animator = new StageCraft.Animator({
      stageView: stageView,
      onBeatReached: function () {
        const st = StageCraft.Store.getState();
        renderCueBanner(st);
        renderTimeline(st);
        renderInspector(st, false);
      },
      onPlaybackChange: function () {
        renderTimeline(StageCraft.Store.getState());
      }
    });
  }

  function isEffectiveReadOnly(state) {
    return !!(state && state.ui && (state.ui.readOnly || state.ui.folderReadOnly)) || StageCraft.isMobileViewport();
  }

  function renderToolbar(state) {
    const bar = container.querySelector('#blk-toolbar');
    const ui = state.ui;
    const project = state.project;
    const scene = StageCraft.Store.getActiveScene();

    if (ui.readOnly) {
      bar.innerHTML = [
        '<div class="toolbar-group">',
        '  <span class="readonly-badge">' + StageCraft.UI_ICONS.eye + ' Read-Only Scene View</span>',
        '  <strong class="readonly-scene-title">' + StageCraft.escapeHtml(scene ? scene.title : '') + '</strong>',
        '  <span class="stage-dim-pill">' + project.stage.width + ' × ' + project.stage.depth + ' ' + project.stage.unit + '</span>',
        '</div>',
        '<div class="toolbar-group">',
        '  <button type="button" class="btn btn-sm ' + (project.stage.showZones ? 'btn-active' : 'btn-ghost') + '" data-blk-act="toggle-zones">' + StageCraft.UI_ICONS.grid + ' Zones</button>',
        '  <button type="button" class="btn btn-sm ' + (project.stage.showPaths ? 'btn-active' : 'btn-ghost') + '" data-blk-act="toggle-paths">Shadow &amp; Walk</button>',
        '  <button type="button" class="btn btn-sm btn-secondary" data-blk-act="copy-ro-link">Copy Scene Link</button>',
        '  <button type="button" class="btn btn-sm btn-primary" data-blk-act="exit-ro">Exit Read-Only</button>',
        '</div>'
      ].join('');
      return;
    }

    const sceneOpts = project.scenes
      .map(function (s) {
        return '<option value="' + s.id + '"' + (scene && s.id === scene.id ? ' selected' : '') + '>' + StageCraft.escapeHtml(s.title) + '</option>';
      })
      .join('');

    if (StageCraft.isMobileViewport() || ui.folderReadOnly) {
      bar.innerHTML = [
        '<div class="toolbar-group toolbar-group-mobile-grow">',
        '  <label class="sr-only" for="blk-scene-select">Active Scene</label>',
        '  <select id="blk-scene-select" class="scene-select">' + sceneOpts + '</select>',
        '</div>',
        '<div class="toolbar-group">',
        '  <button type="button" class="btn btn-sm ' + (project.stage.showZones ? 'btn-active' : 'btn-ghost') + '" data-blk-act="toggle-zones">' + StageCraft.UI_ICONS.grid + ' Zones</button>',
        '  <button type="button" class="btn btn-sm ' + (project.stage.showPaths ? 'btn-active' : 'btn-ghost') + '" data-blk-act="toggle-paths">Shadow &amp; Walk</button>',
        ui.folderReadOnly && !StageCraft.isMobileViewport()
          ? '  <button type="button" class="btn btn-sm btn-accent" data-blk-act="enter-ro">' + StageCraft.UI_ICONS.eye + ' Read-Only Scene</button>'
          : '',
        '</div>'
      ].join('');
      return;
    }

    const otherScenes = project.scenes.filter(function (s) {
      return !scene || s.id !== scene.id;
    });
    const copySelect = otherScenes.length
      ? '<select id="blk-copy-set-sel" class="select-sm" aria-label="Copy fixed props from scene"><option value="">Copy Set From…</option>' +
        otherScenes.map(function (s) {
          return '<option value="' + s.id + '">' + StageCraft.escapeHtml(s.title) + '</option>';
        }).join('') +
        '</select>'
      : '';

    bar.innerHTML = [
      '<div class="toolbar-group">',
      '  <label class="sr-only" for="blk-scene-select">Active Scene</label>',
      '  <select id="blk-scene-select" class="scene-select">' + sceneOpts + '</select>',
      '  <button type="button" class="btn btn-sm btn-ghost" data-blk-act="new-scene" title="New Scene">+ Scene</button>',
      '  <button type="button" class="btn btn-sm btn-ghost" data-blk-act="edit-scene" title="Edit Scene & Cast">Edit Scene</button>',
      copySelect,
      project.scenes.length > 1
        ? '<button type="button" class="btn btn-sm btn-ghost text-danger" data-blk-act="delete-scene" title="Delete Scene">Delete</button>'
        : '',
      '</div>',
      '<div class="toolbar-group">',
      '  <button type="button" class="btn btn-sm btn-secondary" data-blk-act="stage-settings">' + StageCraft.UI_ICONS.settings + ' Stage: ' + project.stage.width + '×' + project.stage.depth + ' ' + project.stage.unit + '</button>',
      '  <button type="button" class="btn btn-sm btn-ghost" data-blk-act="undo" ' + (state.canUndo ? '' : 'disabled') + ' title="Undo (Ctrl/Cmd+Z)">' + StageCraft.UI_ICONS.undo + '</button>',
      '  <button type="button" class="btn btn-sm btn-ghost" data-blk-act="redo" ' + (state.canRedo ? '' : 'disabled') + ' title="Redo">' + StageCraft.UI_ICONS.redo + '</button>',
      '  <button type="button" class="btn btn-sm ' + (project.stage.showZones ? 'btn-active' : 'btn-ghost') + '" data-blk-act="toggle-zones">' + StageCraft.UI_ICONS.grid + ' Zones</button>',
      '  <button type="button" class="btn btn-sm ' + (project.stage.showPaths ? 'btn-active' : 'btn-ghost') + '" data-blk-act="toggle-paths">Shadow &amp; Walk</button>',
      '  <button type="button" class="btn btn-sm btn-accent" data-blk-act="enter-ro">' + StageCraft.UI_ICONS.eye + ' Read-Only Scene</button>',
      '</div>'
    ].join('');
  }

  function renderCueBanner(state) {
    const banner = container.querySelector('#blk-cue-banner');
    const scene = StageCraft.Store.getActiveScene();
    const beat = StageCraft.Store.getActiveBeat();
    if (!scene || !beat) {
      banner.innerHTML = '';
      return;
    }
    const idx = state.ui.activeBeatIndex + 1;
    const total = scene.beats.length;
    const voice = beat.voiceCue ? StageCraft.escapeHtml(beat.voiceCue) : '<span class="muted">No voice cue set</span>';
    const light = beat.lightCue ? StageCraft.escapeHtml(beat.lightCue) : '<span class="muted">No light cue set</span>';

    banner.innerHTML = [
      '<div class="cue-beat-tag">Beat ' + idx + '/' + total + ': <strong>' + StageCraft.escapeHtml(beat.title || 'Untitled') + '</strong></div>',
      '<div class="cue-badges">',
      '  <div class="cue-pill cue-voice"><span class="cue-kind">VOICE CUE</span><span class="cue-val">' + voice + '</span></div>',
      '  <div class="cue-pill cue-light"><span class="cue-kind">LIGHT CUE</span><span class="cue-val">' + light + '</span></div>',
      '</div>',
      beat.notes ? '<div class="cue-note-preview" title="' + StageCraft.escapeHtml(beat.notes) + '">' + StageCraft.escapeHtml(beat.notes) + '</div>' : ''
    ].join('');
  }

  function renderPalette(state) {
    const pal = container.querySelector('#blk-palette');
    if (isEffectiveReadOnly(state)) {
      pal.classList.add('hidden');
      pal.innerHTML = '';
      return;
    }
    pal.classList.remove('hidden');

    const project = state.project;
    const scene = StageCraft.Store.getActiveScene();
    const beat = StageCraft.Store.getActiveBeat();
    if (!scene || !beat) return;

    // Order characters: scene cast first, then rest
    const sceneCharSet = {};
    (scene.characterIds || []).forEach(function (id) { sceneCharSet[id] = true; });
    const sortedChars = project.characters.slice().sort(function (a, b) {
      const ia = sceneCharSet[a.id] ? 0 : 1;
      const ib = sceneCharSet[b.id] ? 0 : 1;
      return ia - ib;
    });

    const charRows = sortedChars.length
      ? sortedChars.map(function (ch) {
          const onStage = !!(beat.characters && beat.characters[ch.id]);
          const inScene = !!sceneCharSet[ch.id];
          const isSel = state.ui.selected && state.ui.selected.type === 'character' && state.ui.selected.id === ch.id;
          return [
            '<div class="palette-char-row' + (isSel ? ' is-selected' : '') + '">',
            '  <button type="button" class="palette-char-btn" data-place-char="' + ch.id + '">',
            '    <span class="char-dot" style="background:' + ch.color + '"></span>',
            '    <span class="char-name">' + StageCraft.escapeHtml(ch.name) + (inScene ? '' : ' <small class="muted">(off-scene)</small>') + '</span>',
            '    <span class="char-state">' + (onStage ? 'On Stage' : '+ Place') + '</span>',
            '  </button>',
            onStage
              ? '<button type="button" class="btn-tiny" data-remove-char="' + ch.id + '" title="Remove from beat">&times;</button>'
              : '',
            '</div>'
          ].join('');
        }).join('')
      : '<p class="muted small">No characters yet. Add characters in Reading Rehearsals.</p>';

    const shapes = [
      { id: 'rect', label: 'Rectangle' },
      { id: 'ellipse', label: 'Circle / Oval' },
      { id: 'triangle', label: 'Triangle' },
      { id: 'lshape', label: 'L-Shape' },
      { id: 'arch', label: 'Archway' },
      { id: 'line', label: 'Wall / Flat' }
    ];

    const iconKeys = Object.keys(StageCraft.PROP_ICONS).filter(function (k) {
      if (!propIconFilter) return true;
      const q = propIconFilter.toLowerCase();
      return k.indexOf(q) !== -1 || StageCraft.PROP_ICONS[k].label.toLowerCase().indexOf(q) !== -1;
    });

    const prevScrollTop = pal.scrollTop;
    pal.innerHTML = [
      '<div class="panel-section">',
      '  <div class="panel-title">Characters</div>',
      '  <div class="palette-char-list">' + charRows + '</div>',
      '</div>',
      '<div class="panel-section">',
      '  <div class="panel-title">Fixed Stage Props</div>',
      '  <div class="shape-btn-grid">',
      shapes.map(function (sh) {
        return '<button type="button" class="btn btn-xs btn-secondary" data-add-fixed="' + sh.id + '">+ ' + sh.label + '</button>';
      }).join(''),
      '  </div>',
      '</div>',
      '<div class="panel-section">',
      '  <div class="panel-title">Mobile Props (Click to Add)</div>',
      '  <input type="search" id="blk-prop-search" class="input-sm" placeholder="Filter 24 prop icons…" value="' + StageCraft.escapeHtml(propIconFilter) + '">',
      '  <div class="prop-icon-grid">',
      iconKeys.map(function (key) {
        const meta = StageCraft.PROP_ICONS[key];
        return '<button type="button" class="prop-icon-btn" data-add-mobile="' + key + '" title="Add ' + StageCraft.escapeHtml(meta.label) + '">' +
          StageCraft.renderPropIconSvg(key, 18) +
          '<span>' + StageCraft.escapeHtml(meta.label) + '</span></button>';
      }).join(''),
      '  </div>',
      '</div>'
    ].join('');
    pal.scrollTop = prevScrollTop;
  }

  function describeCharacterMovement(cid, state) {
    const scene = StageCraft.Store.getActiveScene();
    const idx = state.ui.activeBeatIndex;
    const beat = StageCraft.Store.getActiveBeat();
    if (!scene || !beat || !beat.characters || !beat.characters[cid]) {
      return { kind: 'none', text: '', waypoints: [], canAddWaypoint: false };
    }
    if (idx === 0) {
      return { kind: 'initial', text: 'Initial position (Beat 1)', waypoints: [], canAddWaypoint: false };
    }
    const prevBeat = scene.beats[idx - 1];
    const prev = prevBeat && prevBeat.characters ? prevBeat.characters[cid] : null;
    const curr = beat.characters[cid];
    const waypoints = curr.waypoints || [];
    if (!prev) {
      return { kind: 'enter', text: 'Enters stage in this beat', waypoints: [], canAddWaypoint: false };
    }

    const pts = [prev].concat(waypoints).concat([curr]);
    let totalDist = 0;
    for (let i = 0; i < pts.length - 1; i++) {
      totalDist += Math.hypot(pts[i + 1].x - pts[i].x, pts[i + 1].y - pts[i].y);
    }

    const lastAnchor = waypoints.length ? waypoints[waypoints.length - 1] : prev;
    const distFromLast = Math.hypot(curr.x - lastAnchor.x, curr.y - lastAnchor.y);
    const canAddWaypoint = distFromLast >= 0.08;

    if (totalDist < 0.08 && waypoints.length === 0) {
      return { kind: 'stationary', text: 'Stationary (same as Beat ' + idx + ')', waypoints: waypoints, canAddWaypoint: false };
    }

    const dx = distFromLast >= 0.05 ? (curr.x - lastAnchor.x) : (curr.x - prev.x);
    const dy = distFromLast >= 0.05 ? (curr.y - lastAnchor.y) : (curr.y - prev.y);
    const angle = Math.hypot(dx, dy) >= 0.05 ? StageCraft.vectorToAngle(dx, dy) : 0;
    const prevZone = StageCraft.getZoneForPoint(prev.x, prev.y, state.project.stage);
    const currZone = StageCraft.getZoneForPoint(curr.x, curr.y, state.project.stage);
    const dirLabel = StageCraft.angleToStageLabel(angle, state.project.stage.flipStageLR);
    const viaText = waypoints.length ? ' via ' + waypoints.length + ' waypoint' + (waypoints.length > 1 ? 's' : '') : '';
    return {
      kind: 'moved',
      dist: totalDist,
      angle: angle,
      prevZone: prevZone,
      currZone: currZone,
      dirLabel: dirLabel,
      waypoints: waypoints,
      canAddWaypoint: canAddWaypoint,
      text: 'Walks ' + prevZone + ' \u2192 ' + currZone + viaText + ' (' + totalDist.toFixed(1) + ' ' + state.project.stage.unit + ', ' + dirLabel + ')'
    };
  }

  function renderReadOnlyPanel(state) {
    const ins = container.querySelector('#blk-inspector');
    const scene = StageCraft.Store.getActiveScene();
    const beat = StageCraft.Store.getActiveBeat();
    if (!scene || !beat) {
      ins.innerHTML = '';
      return;
    }

    const charsOnBeat = Object.keys(beat.characters || {}).map(function (cid) {
      const ch = state.project.characters.find(function (c) { return c.id === cid; });
      const pos = beat.characters[cid];
      if (!ch) return '';
      const zone = StageCraft.getZoneForPoint(pos.x, pos.y, state.project.stage);
      const move = describeCharacterMovement(cid, state);
      const lookLbl = StageCraft.angleToStageLabel(pos.lookAngle || 0, state.project.stage.flipStageLR);
      return [
        '<div class="ro-char-card">',
        '  <span class="char-dot" style="background:' + ch.color + '"></span>',
        '  <div class="ro-char-meta">',
        '    <strong>' + StageCraft.escapeHtml(ch.name) + '</strong> <span class="zone-chip">' + zone + '</span>',
        '    <div class="muted small">' + StageCraft.escapeHtml(move.text) + ' • Look: ' + lookLbl + '</div>',
        '  </div>',
        '</div>'
      ].join('');
    }).join('') || '<p class="muted small">No characters placed in this beat.</p>';

    const beatRows = scene.beats.map(function (b, idx) {
      const active = idx === state.ui.activeBeatIndex;
      return [
        '<button type="button" class="ro-beat-row' + (active ? ' active' : '') + '" data-go-beat="' + idx + '">',
        '  <div class="ro-beat-head"><span>#' + (idx + 1) + '</span> <strong>' + StageCraft.escapeHtml(b.title) + '</strong></div>',
        b.voiceCue ? '<div class="ro-cue voice">Voice: ' + StageCraft.escapeHtml(b.voiceCue) + '</div>' : '',
        b.lightCue ? '<div class="ro-cue light">Light: ' + StageCraft.escapeHtml(b.lightCue) + '</div>' : '',
        '</button>'
      ].join('');
    }).join('');

    const prevScrollTop = (lastInspectorSceneId === scene.id) ? ins.scrollTop : 0;
    lastInspectorSceneId = scene.id;
    lastInspectorBeatId = beat.id;

    ins.innerHTML = [
      '<div class="panel-section">',
      '  <div class="panel-title">On Stage (Beat ' + (state.ui.activeBeatIndex + 1) + ')</div>',
      '  <div class="ro-char-list">' + charsOnBeat + '</div>',
      '</div>',
      '<div class="panel-section">',
      '  <div class="panel-title">Scene Beats &amp; Cues</div>',
      '  <div class="ro-beat-list">' + beatRows + '</div>',
      '</div>'
    ].join('');
    ins.scrollTop = prevScrollTop;
  }

  function renderInspector(state) {
    const ins = container.querySelector('#blk-inspector');
    if (StageCraft.isMobileViewport() && !state.ui.readOnly) {
      lastRenderedContextKey = '';
      ins.classList.add('hidden');
      ins.innerHTML = '';
      return;
    }
    if (state.ui.readOnly || state.ui.folderReadOnly) {
      ins.classList.remove('hidden');
      lastRenderedContextKey = '';
      renderReadOnlyPanel(state);
      return;
    }
    ins.classList.remove('hidden');
    ins.classList.remove('hidden');

    const scene = StageCraft.Store.getActiveScene();
    const beat = StageCraft.Store.getActiveBeat();
    if (!scene || !beat) {
      lastRenderedContextKey = '';
      ins.innerHTML = '';
      return;
    }

    const sel = state.ui.selected;
    const wpCount = (sel && sel.type === 'character' && beat.characters[sel.id])
      ? (beat.characters[sel.id].waypoints || []).length
      : 0;
    const contextKey = [
      scene.id,
      beat.id,
      state.ui.activeBeatIndex,
      state.project.stage.unit,
      sel ? sel.type + ':' + sel.id + ':' + wpCount : 'beat:' + (beat.scriptCueId || '')
    ].join('|');

    // Update form controls in-place when staying on the same inspector context so focused inputs never lose focus or cursor position
    if (contextKey === lastRenderedContextKey && ins.firstElementChild) {
      if (sel && sel.type === 'character' && beat.characters[sel.id]) {
        const c = beat.characters[sel.id];
        const zone = StageCraft.getZoneForPoint(c.x, c.y, state.project.stage);
        const move = describeCharacterMovement(sel.id, state);
        const zEl = ins.querySelector('#ins-char-zone');
        if (zEl) zEl.textContent = zone;
        syncInputValue(ins.querySelector('#ins-char-x'), c.x);
        syncInputValue(ins.querySelector('#ins-char-y'), c.y);
        syncInputValue(ins.querySelector('#ins-char-look'), c.lookAngle || 0);
        const walkInfoEl = ins.querySelector('#ins-char-walk-info');
        if (walkInfoEl) walkInfoEl.textContent = move.text;
        const addWpBtn = ins.querySelector('[data-add-waypoint]');
        if (addWpBtn) addWpBtn.disabled = !move.canAddWaypoint;
        const moveActions = ins.querySelector('#ins-char-move-actions');
        if (moveActions) moveActions.classList.toggle('hidden', move.kind !== 'moved');
        (c.waypoints || []).forEach(function (wp, k) {
          const wz = ins.querySelector('#ins-wp-zone-' + k);
          const wc = ins.querySelector('#ins-wp-coords-' + k);
          if (wz) wz.textContent = StageCraft.getZoneForPoint(wp.x, wp.y, state.project.stage);
          if (wc) wc.textContent = '(' + wp.x + ', ' + wp.y + ')';
        });
        const lLbl = ins.querySelector('#ins-look-lbl');
        if (lLbl) lLbl.textContent = (c.lookAngle || 0) + '° (' + StageCraft.angleToStageLabel(c.lookAngle || 0, state.project.stage.flipStageLR) + ')';
        return;
      }
      if (sel && sel.type === 'fixedProp') {
        const fp = scene.fixedProps.find(function (p) { return p.id === sel.id; });
        if (fp) {
          syncInputValue(ins.querySelector('#ins-fp-label'), fp.label || '');
          syncInputValue(ins.querySelector('#ins-fp-shape'), fp.shape || 'rect');
          syncInputValue(ins.querySelector('#ins-fp-w'), fp.width);
          syncInputValue(ins.querySelector('#ins-fp-h'), fp.height);
          syncInputValue(ins.querySelector('#ins-fp-rot'), fp.rotation || 0);
          syncInputValue(ins.querySelector('#ins-fp-color'), fp.color || '#64748b');
          const rotLbl = ins.querySelector('#ins-fp-rot-lbl');
          if (rotLbl) rotLbl.textContent = String(fp.rotation || 0);
          const lockedEl = ins.querySelector('#ins-fp-locked');
          if (lockedEl && document.activeElement !== lockedEl) lockedEl.checked = !!fp.locked;
          return;
        }
      }
      if (sel && sel.type === 'mobileProp' && beat.mobileProps && beat.mobileProps[sel.id]) {
        const mp = beat.mobileProps[sel.id];
        syncInputValue(ins.querySelector('#ins-mp-label'), mp.label || '');
        syncInputValue(ins.querySelector('#ins-mp-size'), mp.size || 0.55);
        syncInputValue(ins.querySelector('#ins-mp-rot'), mp.rotation || 0);
        syncInputValue(ins.querySelector('#ins-mp-color'), mp.color || '#e8a838');
        const sizeLbl = ins.querySelector('#ins-mp-size-lbl');
        if (sizeLbl) sizeLbl.textContent = String(mp.size || 0.55);
        const mpRotLbl = ins.querySelector('#ins-mp-rot-lbl');
        if (mpRotLbl) mpRotLbl.textContent = String(mp.rotation || 0);
        ins.querySelectorAll('[data-mp-icon]').forEach(function (btn) {
          btn.classList.toggle('active', btn.getAttribute('data-mp-icon') === mp.icon);
        });
        return;
      }
      if (!sel) {
        syncInputValue(ins.querySelector('#ins-beat-title'), beat.title || '');
        syncInputValue(ins.querySelector('#ins-beat-voice'), beat.voiceCue || '');
        syncInputValue(ins.querySelector('#ins-beat-light'), beat.lightCue || '');
        syncInputValue(ins.querySelector('#ins-beat-dur'), beat.durationMs || 1200);
        syncInputValue(ins.querySelector('#ins-beat-notes'), beat.notes || '');
        const durLbl = ins.querySelector('#ins-beat-dur-lbl');
        if (durLbl) durLbl.textContent = ((beat.durationMs || 1200) / 1000).toFixed(1) + 's';
        return;
      }
    }

    lastRenderedContextKey = contextKey;
    const sameSceneAndBeat = (lastInspectorSceneId === scene.id && lastInspectorBeatId === beat.id);
    const prevScrollTop = sameSceneAndBeat ? ins.scrollTop : 0;
    lastInspectorSceneId = scene.id;
    lastInspectorBeatId = beat.id;

    renderInspectorContent(state, ins, scene, beat, sel);
    ins.scrollTop = prevScrollTop;
  }

  function renderInspectorContent(state, ins, scene, beat, sel) {

    // 1. Character Inspector
    if (sel && sel.type === 'character' && beat.characters[sel.id]) {
      const ch = state.project.characters.find(function (c) { return c.id === sel.id; });
      const pos = beat.characters[sel.id];
      const zone = StageCraft.getZoneForPoint(pos.x, pos.y, state.project.stage);
      const move = describeCharacterMovement(sel.id, state);
      const lookTargets = Object.keys(beat.characters).filter(function (id) { return id !== sel.id; });

      const waypointsHtml = move.waypoints.length
        ? '<div id="ins-char-waypoints" class="waypoint-list">' +
          move.waypoints.map(function (wp, k) {
            const wZone = StageCraft.getZoneForPoint(wp.x, wp.y, state.project.stage);
            return [
              '<div class="waypoint-row">',
              '  <span class="wp-badge">' + (k + 1) + '</span>',
              '  <span class="zone-chip" id="ins-wp-zone-' + k + '">' + wZone + '</span>',
              '  <span class="muted small" id="ins-wp-coords-' + k + '">(' + wp.x + ', ' + wp.y + ')</span>',
              '  <button type="button" class="btn-tiny text-danger ml-auto" data-del-waypoint="' + sel.id + '|' + k + '" title="Remove intermediate point">&times;</button>',
              '</div>'
            ].join('');
          }).join('') +
          '<button type="button" class="btn btn-xs btn-ghost full-w mt-1" data-clear-waypoints="' + sel.id + '">Clear All Intermediate Points</button>' +
          '</div>'
        : '';

      ins.innerHTML = [
        '<div class="panel-section">',
        '  <div class="inspector-head">',
        '    <span class="char-dot" style="background:' + (ch ? ch.color : '#4da6ff') + '"></span>',
        '    <strong>' + StageCraft.escapeHtml(ch ? ch.name : sel.id) + '</strong>',
        '    <span class="zone-chip" id="ins-char-zone">' + zone + '</span>',
        '    <button type="button" class="btn-tiny ml-auto" data-clear-sel title="Back to Beat Cues">&times;</button>',
        '  </div>',
        '  <div class="form-row-2">',
        '    <label class="field"><span>X (' + state.project.stage.unit + ')</span><input type="number" step="0.1" id="ins-char-x" value="' + pos.x + '"></label>',
        '    <label class="field"><span>Y (' + state.project.stage.unit + ')</span><input type="number" step="0.1" id="ins-char-y" value="' + pos.y + '"></label>',
        '  </div>',
        '  <div class="walk-info-box">',
        '    <div class="walk-info-title">Walking Path (Auto from Previous Beat)</div>',
        '    <div class="walk-info-text" id="ins-char-walk-info">' + StageCraft.escapeHtml(move.text) + '</div>',
        state.ui.activeBeatIndex > 0
          ? '<button type="button" class="btn btn-xs btn-accent full-w mt-1" data-add-waypoint="' + sel.id + '"' + (move.canAddWaypoint ? '' : ' disabled') + ' title="Pin current position as an intermediate point, then drag character to continue the path">+ Add Intermediate Point</button>'
          : '',
        waypointsHtml,
        '    <div id="ins-char-move-actions" class="btn-row mt-1' + (move.kind === 'moved' ? '' : ' hidden') + '">',
        '      <button type="button" class="btn btn-xs btn-secondary" data-look-walk="' + sel.id + '">Look Where Walking</button>',
        '      <button type="button" class="btn btn-xs btn-ghost" data-reset-prev="' + sel.id + '">Reset to Previous Pos</button>',
        '    </div>',
        '  </div>',
        '  <label class="field mt-2">',
        '    <span>Looking Direction: <strong id="ins-look-lbl">' + (pos.lookAngle || 0) + '° (' + StageCraft.angleToStageLabel(pos.lookAngle || 0, state.project.stage.flipStageLR) + ')</strong></span>',
        '    <input type="range" min="0" max="359" id="ins-char-look" value="' + (pos.lookAngle || 0) + '">',
        '  </label>',
        '  <div class="btn-row">',
        '    <button type="button" class="btn btn-xs btn-ghost" data-face-audience="' + sel.id + '">Face Audience (0°)</button>',
        lookTargets.length
          ? '<select id="ins-look-target" class="select-xs"><option value="">Look at…</option>' +
            lookTargets.map(function (tid) {
              const tc = state.project.characters.find(function (x) { return x.id === tid; });
              return '<option value="' + tid + '">' + StageCraft.escapeHtml(tc ? tc.name : tid) + '</option>';
            }).join('') +
            '</select>'
          : '',
        '  </div>',
        '  <hr class="sep">',
        '  <button type="button" class="btn btn-xs btn-danger full-w" data-remove-char="' + sel.id + '">Remove from This Beat</button>',
        '</div>'
      ].join('');
      return;
    }

    // 2. Fixed Prop Inspector
    if (sel && sel.type === 'fixedProp') {
      const fp = scene.fixedProps.find(function (p) { return p.id === sel.id; });
      if (fp) {
        const shapes = [
          { id: 'rect', label: 'Rectangle' },
          { id: 'ellipse', label: 'Circle / Oval' },
          { id: 'triangle', label: 'Triangle' },
          { id: 'lshape', label: 'L-Shape' },
          { id: 'arch', label: 'Archway' },
          { id: 'line', label: 'Wall / Flat' }
        ];
        ins.innerHTML = [
          '<div class="panel-section">',
          '  <div class="inspector-head">',
          '    <strong>Fixed Stage Prop</strong>',
          '    <button type="button" class="btn-tiny ml-auto" data-clear-sel>&times;</button>',
          '  </div>',
          '  <label class="field"><span>Label</span><input type="text" id="ins-fp-label" value="' + StageCraft.escapeHtml(fp.label) + '"></label>',
          '  <label class="field"><span>Shape</span><select id="ins-fp-shape">' +
          shapes.map(function (s) {
            return '<option value="' + s.id + '"' + (fp.shape === s.id ? ' selected' : '') + '>' + s.label + '</option>';
          }).join('') +
          '</select></label>',
          '  <div class="form-row-2">',
          '    <label class="field"><span>Width (' + state.project.stage.unit + ')</span><input type="number" step="0.1" min="0.3" id="ins-fp-w" value="' + fp.width + '"></label>',
          '    <label class="field"><span>Depth (' + state.project.stage.unit + ')</span><input type="number" step="0.1" min="0.2" id="ins-fp-h" value="' + fp.height + '"></label>',
          '  </div>',
          '  <label class="field"><span>Rotation (<span id="ins-fp-rot-lbl">' + (fp.rotation || 0) + '</span>°)</span><input type="range" min="0" max="359" id="ins-fp-rot" value="' + (fp.rotation || 0) + '"></label>',
          '  <label class="field"><span>Color</span><div class="color-row"><input type="color" id="ins-fp-color" value="' + (fp.color || '#64748b') + '"><div class="color-swatches">' +
          StageCraft.PROP_COLORS.map(function (c) {
            return '<button type="button" class="swatch-btn" style="background:' + c + '" data-fp-swatch="' + c + '"></button>';
          }).join('') +
          '</div></div></label>',
          '  <label class="field checkbox-field"><input type="checkbox" id="ins-fp-locked"' + (fp.locked ? ' checked' : '') + '><span>Lock Position &amp; Size</span></label>',
          '  <hr class="sep">',
          '  <button type="button" class="btn btn-xs btn-danger full-w" data-delete-fp="' + fp.id + '">Delete Fixed Prop</button>',
          '</div>'
        ].join('');
        return;
      }
    }

    // 3. Mobile Prop Inspector
    if (sel && sel.type === 'mobileProp' && beat.mobileProps && beat.mobileProps[sel.id]) {
      const mp = beat.mobileProps[sel.id];
      ins.innerHTML = [
        '<div class="panel-section">',
        '  <div class="inspector-head">',
        '    <strong>Mobile Prop</strong>',
        '    <button type="button" class="btn-tiny ml-auto" data-clear-sel>&times;</button>',
        '  </div>',
        '  <label class="field"><span>Label</span><input type="text" id="ins-mp-label" value="' + StageCraft.escapeHtml(mp.label) + '"></label>',
        '  <div class="field"><span>Assign Icon</span><div class="prop-icon-grid prop-icon-grid-compact">',
        Object.keys(StageCraft.PROP_ICONS).map(function (key) {
          return '<button type="button" class="prop-icon-btn' + (mp.icon === key ? ' active' : '') + '" data-mp-icon="' + key + '" title="' + StageCraft.escapeHtml(StageCraft.PROP_ICONS[key].label) + '">' +
            StageCraft.renderPropIconSvg(key, 16) + '</button>';
        }).join(''),
        '  </div></div>',
        '  <label class="field"><span>Size (<span id="ins-mp-size-lbl">' + (mp.size || 0.55) + '</span>)</span><input type="range" min="0.3" max="1.4" step="0.05" id="ins-mp-size" value="' + (mp.size || 0.55) + '"></label>',
        '  <label class="field"><span>Rotation (<span id="ins-mp-rot-lbl">' + (mp.rotation || 0) + '</span>°)</span><input type="range" min="0" max="359" id="ins-mp-rot" value="' + (mp.rotation || 0) + '"></label>',
        '  <label class="field"><span>Color</span><input type="color" id="ins-mp-color" value="' + (mp.color || '#e8a838') + '"></label>',
        '  <button type="button" class="btn btn-xs btn-secondary full-w" data-mp-propagate="' + sel.id + '">Apply Label &amp; Icon to All Beats</button>',
        '  <hr class="sep">',
        '  <div class="btn-row">',
        '    <button type="button" class="btn btn-xs btn-danger" data-delete-mp="' + sel.id + '">Remove Beat</button>',
        '    <button type="button" class="btn btn-xs btn-danger" data-delete-mp-all="' + sel.id + '">Delete All Beats</button>',
        '  </div>',
        '</div>'
      ].join('');
      return;
    }

    // 4. Default: Beat & Cue Editor
    const scriptText = (state.project.script && state.project.script.text) || '';
    const parsedScript = StageCraft.ScriptUI ? StageCraft.ScriptUI.getParsed(scriptText) : { cueableElements: [] };
    const linkedEl = beat.scriptCueId
      ? parsedScript.cueableElements.find(function (el) { return el.id === beat.scriptCueId; })
      : null;

    const linkedCueHtml = linkedEl
      ? '<div class="script-link-card">' +
        '  <div class="script-link-head">' +
        '    <span class="cue-kind-pill">' + (linkedEl.type === 'dialogue_block' ? 'DIALOGUE' : 'ACTION') + '</span>' +
        '    <div class="btn-row ml-auto">' +
        '      <button type="button" class="btn btn-xs btn-secondary" data-open-script-cue>Change</button>' +
        '      <button type="button" class="btn btn-xs btn-ghost text-danger" data-unlink-script-cue>Unlink</button>' +
        '    </div>' +
        '  </div>' +
        '  <div class="script-link-preview">' + StageCraft.escapeHtml(linkedEl.cuePreview || linkedEl.rawText || '') + '</div>' +
        '</div>'
      : '<div class="script-link-empty">' +
        '  <button type="button" class="btn btn-xs btn-secondary full-w" data-open-script-cue>Link Dialogue / Action from Script…</button>' +
        '</div>';

    ins.innerHTML = [
      '<div class="panel-section">',
      '  <div class="panel-title">Beat ' + (state.ui.activeBeatIndex + 1) + ' &amp; Cues</div>',
      '  <label class="field"><span>Beat Title</span><input type="text" id="ins-beat-title" value="' + StageCraft.escapeHtml(beat.title || '') + '" placeholder="e.g., Julian Enters"></label>',
      '  <div class="field"><span>Linked Script Cue</span>' + linkedCueHtml + '</div>',
      '  <label class="field"><span>Voice Cue (Starts Beat)</span><input type="text" id="ins-beat-voice" value="' + StageCraft.escapeHtml(beat.voiceCue || '') + '" placeholder="Line or sound trigger…"></label>',
      '  <label class="field"><span>Light Cue (LX)</span><input type="text" id="ins-beat-light" value="' + StageCraft.escapeHtml(beat.lightCue || '') + '" placeholder="e.g., LX 102 — Warm Special"></label>',
      '  <label class="field"><span>Transition Animation: <strong id="ins-beat-dur-lbl">' + ((beat.durationMs || 1200) / 1000).toFixed(1) + 's</strong></span><input type="range" min="300" max="4000" step="100" id="ins-beat-dur" value="' + (beat.durationMs || 1200) + '"></label>',
      '  <label class="field"><span>Beat Blocking Notes</span><textarea id="ins-beat-notes" rows="4" placeholder="Movement, pacing, or cue timing notes…">' + StageCraft.escapeHtml(beat.notes || '') + '</textarea></label>',
      '</div>'
    ].join('');
  }

  function renderTimeline(state, reason) {
    const bar = container.querySelector('#blk-timeline');
    const scene = StageCraft.Store.getActiveScene();
    if (!scene) {
      lastTimelineSceneId = '';
      bar.innerHTML = '';
      return;
    }

    const prevStrip = bar.querySelector('.beat-strip');
    const prevScrollLeft = (prevStrip && lastTimelineSceneId === scene.id) ? prevStrip.scrollLeft : 0;
    lastTimelineSceneId = scene.id;

    const playing = state.ui.playback.isPlaying;
    const ro = isEffectiveReadOnly(state);
    const activeIdx = state.ui.activeBeatIndex;

    const beatCards = scene.beats.map(function (b, idx) {
      const active = idx === activeIdx;
      return [
        '<div class="beat-card' + (active ? ' active' : '') + '" data-beat-idx="' + idx + '">',
        '  <div class="beat-card-top">',
        '    <span class="beat-num">#' + (idx + 1) + '</span>',
        '    <span class="beat-title">' + StageCraft.escapeHtml(b.title || 'Beat ' + (idx + 1)) + '</span>',
        '  </div>',
        b.voiceCue ? '<div class="beat-cue-mini voice" title="Voice Cue">' + StageCraft.escapeHtml(b.voiceCue) + '</div>' : '',
        b.lightCue ? '<div class="beat-cue-mini light" title="Light Cue">' + StageCraft.escapeHtml(b.lightCue) + '</div>' : '',
        !ro && active
          ? '<div class="beat-card-actions">' +
            '<button type="button" class="btn-tiny" data-move-beat="-1" ' + (idx === 0 ? 'disabled' : '') + ' title="Move Left">&larr;</button>' +
            '<button type="button" class="btn-tiny" data-move-beat="1" ' + (idx === scene.beats.length - 1 ? 'disabled' : '') + ' title="Move Right">&rarr;</button>' +
            '<button type="button" class="btn-tiny" data-dup-beat="' + idx + '" title="Duplicate Beat">Dup</button>' +
            (scene.beats.length > 1 ? '<button type="button" class="btn-tiny text-danger" data-del-beat="' + idx + '" title="Delete Beat">&times;</button>' : '') +
            '</div>'
          : '',
        '</div>'
      ].join('');
    }).join('');

    bar.innerHTML = [
      '<div class="playback-controls">',
      '  <button type="button" class="btn btn-sm btn-ghost" data-play-act="prev" ' + (activeIdx === 0 ? 'disabled' : '') + ' title="Previous Beat">' + StageCraft.UI_ICONS.prev + '</button>',
      '  <button type="button" class="btn btn-sm ' + (playing ? 'btn-accent' : 'btn-primary') + '" data-play-act="toggle" ' + (scene.beats.length < 2 ? 'disabled' : '') + ' title="Play/Pause Scene">' + (playing ? StageCraft.UI_ICONS.pause + ' Pause' : StageCraft.UI_ICONS.play + ' Play') + '</button>',
      '  <button type="button" class="btn btn-sm btn-ghost" data-play-act="next" ' + (activeIdx >= scene.beats.length - 1 ? 'disabled' : '') + ' title="Next Beat">' + StageCraft.UI_ICONS.next + '</button>',
      '  <select id="blk-speed-sel" class="select-xs" aria-label="Playback speed">',
      [0.5, 1, 1.5, 2].map(function (spd) {
        return '<option value="' + spd + '"' + (state.ui.playback.speed === spd ? ' selected' : '') + '>' + spd + '×</option>';
      }).join(''),
      '  </select>',
      '  <label class="loop-toggle"><input type="checkbox" id="blk-loop-chk"' + (state.ui.playback.loop ? ' checked' : '') + '><span>Loop</span></label>',
      '</div>',
      '<div class="beat-strip">' + beatCards + '</div>',
      !ro
        ? '<button type="button" class="btn btn-sm btn-secondary add-beat-btn" data-blk-act="add-beat">+ Add Beat</button>'
        : ''
    ].join('');

    const nextStrip = bar.querySelector('.beat-strip');
    if (nextStrip) {
      nextStrip.scrollLeft = prevScrollLeft;
      if (reason === 'beat-add') {
        const activeCard = nextStrip.querySelector('.beat-card.active');
        if (activeCard && activeCard.scrollIntoView) {
          activeCard.scrollIntoView({ inline: 'nearest', block: 'nearest' });
        }
      }
    }
  }

  function bindEvents() {
    // Click delegation
    container.addEventListener('click', function (e) {
      const state = StageCraft.Store.getState();

      // Toolbar & general actions
      const actBtn = e.target.closest('[data-blk-act]');
      if (actBtn) {
        const act = actBtn.getAttribute('data-blk-act');
        if (act === 'toggle-zones') StageCraft.Store.toggleStageOverlay('showZones');
        else if (act === 'toggle-paths') StageCraft.Store.toggleStageOverlay('showPaths');
        else if (act === 'stage-settings') StageCraft.App.openStageSettings();
        else if (act === 'new-scene') StageCraft.App.openSceneDialog(null);
        else if (act === 'edit-scene') StageCraft.App.openSceneDialog(StageCraft.Store.getActiveScene());
        else if (act === 'delete-scene') {
          const sc = StageCraft.Store.getActiveScene();
          if (sc) {
            StageCraft.App.confirm('Delete Scene', 'Delete "' + sc.title + '" and all its beats?', function () {
              StageCraft.Store.deleteScene(sc.id);
            });
          }
        }
        else if (act === 'undo') StageCraft.Store.undo();
        else if (act === 'redo') StageCraft.Store.redo();
        else if (act === 'enter-ro') {
          if (animator) animator.stop();
          StageCraft.Store.enterReadOnly(StageCraft.Store.getActiveScene().id);
        }
        else if (act === 'exit-ro') {
          if (animator) animator.stop();
          StageCraft.Store.exitReadOnly();
        }
        else if (act === 'copy-ro-link') {
          const sc = StageCraft.Store.getActiveScene();
          const url = new URL(window.location.href);
          url.searchParams.set('mode', 'readonly');
          if (sc) url.searchParams.set('scene', sc.id);
          if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(url.toString()).then(function () {
              StageCraft.Store.toast('Read-Only Scene link copied!', 'success');
            }).catch(function () {
              StageCraft.Store.toast('URL: ' + url.toString(), 'info');
            });
          } else {
            StageCraft.Store.toast('URL: ' + url.toString(), 'info');
          }
        }
        else if (act === 'add-beat') {
          if (animator) animator.stop();
          StageCraft.Store.addBeat();
        }
        return;
      }

      // Playback controls
      const playBtn = e.target.closest('[data-play-act]');
      if (playBtn && animator) {
        const pAct = playBtn.getAttribute('data-play-act');
        if (pAct === 'toggle') animator.togglePlay();
        else if (pAct === 'prev') { animator.stop(); animator.stepPrev(); }
        else if (pAct === 'next') { animator.stop(); animator.stepNext(); }
        return;
      }

      // Beat timeline actions
      if (e.target.closest('[data-move-beat]')) {
        e.stopPropagation();
        const delta = Number(e.target.closest('[data-move-beat]').getAttribute('data-move-beat'));
        StageCraft.Store.moveBeat(state.ui.activeBeatIndex, delta);
        return;
      }
      if (e.target.closest('[data-dup-beat]')) {
        e.stopPropagation();
        const idx = Number(e.target.closest('[data-dup-beat]').getAttribute('data-dup-beat'));
        StageCraft.Store.duplicateBeat(idx);
        return;
      }
      if (e.target.closest('[data-del-beat]')) {
        e.stopPropagation();
        const idx = Number(e.target.closest('[data-del-beat]').getAttribute('data-del-beat'));
        StageCraft.Store.deleteBeat(idx);
        return;
      }

      const beatCard = e.target.closest('[data-beat-idx]');
      if (beatCard && animator) {
        const idx = Number(beatCard.getAttribute('data-beat-idx'));
        animator.stop();
        animator.goToBeat(idx, true);
        return;
      }

      const roBeat = e.target.closest('[data-go-beat]');
      if (roBeat && animator) {
        const idx = Number(roBeat.getAttribute('data-go-beat'));
        animator.stop();
        animator.goToBeat(idx, true);
        return;
      }

      // Palette actions
      const placeChar = e.target.closest('[data-place-char]');
      if (placeChar) {
        StageCraft.Store.placeCharacterInBeat(placeChar.getAttribute('data-place-char'));
        return;
      }
      const remChar = e.target.closest('[data-remove-char]');
      if (remChar) {
        StageCraft.Store.removeCharacterFromBeat(remChar.getAttribute('data-remove-char'));
        return;
      }
      const addFixed = e.target.closest('[data-add-fixed]');
      if (addFixed) {
        StageCraft.Store.addFixedProp(addFixed.getAttribute('data-add-fixed'));
        return;
      }
      const addMob = e.target.closest('[data-add-mobile]');
      if (addMob) {
        StageCraft.Store.addMobileProp(addMob.getAttribute('data-add-mobile'));
        return;
      }

      // Inspector actions
      if (e.target.closest('[data-open-script-cue]')) {
        StageCraft.App.openScriptCueDialog();
        return;
      }
      if (e.target.closest('[data-unlink-script-cue]')) {
        StageCraft.Store.unlinkBeatScriptCue();
        return;
      }
      if (e.target.closest('[data-clear-sel]')) {
        StageCraft.Store.setSelected(null);
        return;
      }
      const addWpBtn = e.target.closest('[data-add-waypoint]');
      if (addWpBtn) {
        const cid = addWpBtn.getAttribute('data-add-waypoint');
        const count = StageCraft.Store.addCharacterWaypoint(cid);
        if (count > 0) {
          StageCraft.Store.toast('Pinned intermediate point #' + count + ' — drag the character to continue the path.', 'success');
        }
        return;
      }
      const delWpBtn = e.target.closest('[data-del-waypoint]');
      if (delWpBtn) {
        const parts = delWpBtn.getAttribute('data-del-waypoint').split('|');
        StageCraft.Store.removeCharacterWaypoint(parts[0], Number(parts[1]));
        return;
      }
      const clearWpBtn = e.target.closest('[data-clear-waypoints]');
      if (clearWpBtn) {
        StageCraft.Store.clearCharacterWaypoints(clearWpBtn.getAttribute('data-clear-waypoints'));
        return;
      }
      const lookWalkBtn = e.target.closest('[data-look-walk]');
      if (lookWalkBtn) {
        const cid = lookWalkBtn.getAttribute('data-look-walk');
        const move = describeCharacterMovement(cid, state);
        if (move.kind === 'moved') {
          StageCraft.Store.updateCharacterInBeat(cid, { lookAngle: move.angle });
        }
        return;
      }
      const resetPrevBtn = e.target.closest('[data-reset-prev]');
      if (resetPrevBtn) {
        const cid = resetPrevBtn.getAttribute('data-reset-prev');
        const scene = StageCraft.Store.getActiveScene();
        const prevBeat = scene && state.ui.activeBeatIndex > 0 ? scene.beats[state.ui.activeBeatIndex - 1] : null;
        if (prevBeat && prevBeat.characters && prevBeat.characters[cid]) {
          StageCraft.Store.updateCharacterInBeat(cid, {
            x: prevBeat.characters[cid].x,
            y: prevBeat.characters[cid].y,
            clearWaypoints: true
          });
        }
        return;
      }
      const faceBtn = e.target.closest('[data-face-audience]');
      if (faceBtn) {
        StageCraft.Store.updateCharacterInBeat(faceBtn.getAttribute('data-face-audience'), { lookAngle: 0 });
        return;
      }
      const fpSwatch = e.target.closest('[data-fp-swatch]');
      if (fpSwatch && state.ui.selected) {
        StageCraft.Store.updateFixedProp(state.ui.selected.id, { color: fpSwatch.getAttribute('data-fp-swatch') });
        return;
      }
      const delFp = e.target.closest('[data-delete-fp]');
      if (delFp) {
        StageCraft.Store.deleteFixedProp(delFp.getAttribute('data-delete-fp'));
        return;
      }
      const mpIcon = e.target.closest('[data-mp-icon]');
      if (mpIcon && state.ui.selected && state.ui.selected.type === 'mobileProp') {
        StageCraft.Store.updateMobileProp(state.ui.selected.id, { icon: mpIcon.getAttribute('data-mp-icon') });
        return;
      }
      const mpPropAll = e.target.closest('[data-mp-propagate]');
      if (mpPropAll) {
        const beat = StageCraft.Store.getActiveBeat();
        const id = mpPropAll.getAttribute('data-mp-propagate');
        if (beat && beat.mobileProps && beat.mobileProps[id]) {
          StageCraft.Store.updateMobileProp(id, beat.mobileProps[id], false, false, true);
          StageCraft.Store.toast('Applied icon & label to all beats in this scene.', 'success');
        }
        return;
      }
      const delMp = e.target.closest('[data-delete-mp]');
      if (delMp) {
        StageCraft.Store.deleteMobileProp(delMp.getAttribute('data-delete-mp'), false);
        return;
      }
      const delMpAll = e.target.closest('[data-delete-mp-all]');
      if (delMpAll) {
        StageCraft.Store.deleteMobileProp(delMpAll.getAttribute('data-delete-mp-all'), true);
        return;
      }
    });

    // Change / Input delegation
    container.addEventListener('change', function (e) {
      const target = e.target;
      const state = StageCraft.Store.getState();

      if (target.id === 'blk-scene-select') {
        if (animator) animator.stop();
        StageCraft.Store.setActiveScene(target.value);
      } else if (target.id === 'blk-copy-set-sel' && target.value) {
        StageCraft.Store.copyFixedPropsFromScene(target.value);
        target.value = '';
        StageCraft.Store.toast('Copied fixed stage props into scene.', 'success');
      } else if (target.id === 'blk-speed-sel') {
        state.ui.playback.speed = Number(target.value) || 1;
      } else if (target.id === 'blk-loop-chk') {
        state.ui.playback.loop = target.checked;
      } else if (target.id === 'ins-look-target' && target.value && state.ui.selected) {
        StageCraft.Store.lookCharacterAtTarget(state.ui.selected.id, target.value);
        target.value = '';
      } else if (target.id === 'ins-fp-shape' && state.ui.selected) {
        StageCraft.Store.updateFixedProp(state.ui.selected.id, { shape: target.value });
      } else if (target.id === 'ins-fp-locked' && state.ui.selected) {
        StageCraft.Store.updateFixedProp(state.ui.selected.id, { locked: target.checked });
      }
    });

    container.addEventListener('input', function (e) {
      const target = e.target;
      const state = StageCraft.Store.getState();
      const sel = state.ui.selected;

      if (target.id === 'blk-prop-search') {
        propIconFilter = target.value;
        const val = target.value;
        renderPalette(state);
        const newSearch = container.querySelector('#blk-prop-search');
        if (newSearch) {
          newSearch.focus();
          newSearch.setSelectionRange(val.length, val.length);
        }
        return;
      }

      // Beat fields
      if (target.id === 'ins-beat-title') StageCraft.Store.updateBeat({ title: target.value });
      else if (target.id === 'ins-beat-voice') StageCraft.Store.updateBeat({ voiceCue: target.value });
      else if (target.id === 'ins-beat-light') StageCraft.Store.updateBeat({ lightCue: target.value });
      else if (target.id === 'ins-beat-notes') StageCraft.Store.updateBeat({ notes: target.value });
      else if (target.id === 'ins-beat-dur') StageCraft.Store.updateBeat({ durationMs: Number(target.value) });

      // Character fields
      else if (sel && sel.type === 'character') {
        if (target.id === 'ins-char-x') StageCraft.Store.updateCharacterInBeat(sel.id, { x: Number(target.value) }, true);
        else if (target.id === 'ins-char-y') StageCraft.Store.updateCharacterInBeat(sel.id, { y: Number(target.value) }, true);
        else if (target.id === 'ins-char-look') StageCraft.Store.updateCharacterInBeat(sel.id, { lookAngle: Number(target.value) }, true);
      }

      // Fixed prop fields
      else if (sel && sel.type === 'fixedProp') {
        if (target.id === 'ins-fp-label') StageCraft.Store.updateFixedProp(sel.id, { label: target.value }, true);
        else if (target.id === 'ins-fp-w') StageCraft.Store.updateFixedProp(sel.id, { width: Number(target.value) }, true);
        else if (target.id === 'ins-fp-h') StageCraft.Store.updateFixedProp(sel.id, { height: Number(target.value) }, true);
        else if (target.id === 'ins-fp-rot') StageCraft.Store.updateFixedProp(sel.id, { rotation: Number(target.value) }, true);
        else if (target.id === 'ins-fp-color') StageCraft.Store.updateFixedProp(sel.id, { color: target.value }, true);
      }

      // Mobile prop fields
      else if (sel && sel.type === 'mobileProp') {
        if (target.id === 'ins-mp-label') StageCraft.Store.updateMobileProp(sel.id, { label: target.value }, true);
        else if (target.id === 'ins-mp-size') StageCraft.Store.updateMobileProp(sel.id, { size: Number(target.value) }, true);
        else if (target.id === 'ins-mp-rot') StageCraft.Store.updateMobileProp(sel.id, { rotation: Number(target.value) }, true);
        else if (target.id === 'ins-mp-color') StageCraft.Store.updateMobileProp(sel.id, { color: target.value }, true);
      }
    });
  }

  StageCraft.BlockingUI = {
    init: function (el) {
      container = el;
      buildSkeleton();
      bindEvents();
    },

    render: function (state, reason) {
      if (!container) return;
      if (reason === 'init' || reason === 'undo' || reason === 'redo') {
        lastRenderedContextKey = '';
      }
      renderToolbar(state);
      renderCueBanner(state);
      renderPalette(state);
      if (stageView && (!animator || !animator.isAnimatingTransition)) {
        stageView.render(state);
      }
      renderInspector(state);
      renderTimeline(state, reason);
    },

    getAnimator: function () {
      return animator;
    }
  };
})(window);
