(function (global) {
  'use strict';

  const StageCraft = (global.StageCraft = global.StageCraft || {});

  let container = null;
  let stageView = null;
  let animator = null;
  let lastScrolledCursor = -1;

  function buildSkeleton() {
    container.innerHTML = [
      '<div class="director-layout">',
      '  <div class="director-toolbar" id="dir-toolbar"></div>',
      '  <div class="director-split">',
      '    <div class="director-script-pane" id="dir-script-pane"></div>',
      '    <div class="director-stage-pane">',
      '      <div class="cue-banner" id="dir-cue-banner"></div>',
      '      <div class="director-stage-wrap" id="dir-stage-host"></div>',
      '      <div class="director-legend" id="dir-legend"></div>',
      '    </div>',
      '  </div>',
      '</div>'
    ].join('');

    const stageHost = container.querySelector('#dir-stage-host');
    stageView = new StageCraft.StageView(stageHost, {
      forceReadOnly: true,
      isAnimating: function () {
        return animator ? animator.isAnimating() : false;
      }
    });

    animator = new StageCraft.Animator({
      stageView: stageView,
      onBeatReached: function () {
        const st = StageCraft.Store.getState();
        renderCueBanner(st);
        renderLegend(st);
      }
    });
  }

  function getParsed(state) {
    const raw = (state.project && state.project.script && state.project.script.text) || '';
    return StageCraft.ScriptUI.getParsed(raw);
  }

  function findMatchingCueForCursor(cursorIdx, parsed, linksByScriptId) {
    for (let i = Math.min(cursorIdx, parsed.elements.length - 1); i >= 0; i--) {
      const el = parsed.elements[i];
      const links = linksByScriptId[el.id];
      if (links && links.length) {
        return { elementIndex: i, link: links[0] };
      }
    }
    return null;
  }

  function syncStageToCursor(cursorIdx) {
    const state = StageCraft.Store.getState();
    const parsed = getParsed(state);
    const linksByScriptId = StageCraft.Store.getBeatLinksByScriptId();
    const match = findMatchingCueForCursor(cursorIdx, parsed, linksByScriptId);
    if (!match) return;

    const targetSceneId = match.link.sceneId;
    const targetBeatIdx = match.link.beatIndex;
    const currScene = StageCraft.Store.getActiveScene();

    if (currScene && currScene.id === targetSceneId) {
      if (state.ui.activeBeatIndex !== targetBeatIdx) {
        if (animator) animator.animateBetweenBeats(state.ui.activeBeatIndex, targetBeatIdx);
        else StageCraft.Store.setActiveBeatIndex(targetBeatIdx);
      }
    } else {
      if (animator) animator.stop();
      StageCraft.Store.setActiveScene(targetSceneId);
      StageCraft.Store.setActiveBeatIndex(targetBeatIdx);
    }
  }

  function stepCursor(delta) {
    const state = StageCraft.Store.getState();
    const parsed = getParsed(state);
    const total = parsed.elements.length;
    if (total === 0) return;

    const curr = StageCraft.clamp(state.ui.directorCursorIndex || 0, 0, total - 1);
    const linksByScriptId = StageCraft.Store.getBeatLinksByScriptId();
    let next = curr;

    if (state.ui.directorStepMode === 'cues') {
      const dir = delta >= 0 ? 1 : -1;
      for (let i = curr + dir; i >= 0 && i < total; i += dir) {
        if (linksByScriptId[parsed.elements[i].id]) {
          next = i;
          break;
        }
      }
    } else {
      next = StageCraft.clamp(curr + delta, 0, total - 1);
    }

    StageCraft.Store.setDirectorCursorIndex(next);
    syncStageToCursor(next);
  }

  function jumpToNextCue() {
    const state = StageCraft.Store.getState();
    const parsed = getParsed(state);
    const linksByScriptId = StageCraft.Store.getBeatLinksByScriptId();
    const curr = state.ui.directorCursorIndex || 0;
    for (let i = curr + 1; i < parsed.elements.length; i++) {
      if (linksByScriptId[parsed.elements[i].id]) {
        StageCraft.Store.setDirectorCursorIndex(i);
        syncStageToCursor(i);
        return;
      }
    }
    StageCraft.Store.toast('Reached the last linked cue in the script.', 'info');
  }

  function renderToolbar(state, parsed) {
    const bar = container.querySelector('#dir-toolbar');
    const hl = state.ui.highlightedCharacters || {};
    const total = parsed.elements.length;
    const curr = total ? Math.min(state.ui.directorCursorIndex + 1, total) : 0;

    const charPills = parsed.characters.slice(0, 8).map(function (ck) {
      const active = !!hl[ck];
      const color = StageCraft.Fountain.getCharacterColor(ck, state.project);
      return '<button type="button" class="hl-char-pill' + (active ? ' active' : '') + '" data-dir-hl="' + StageCraft.escapeHtml(ck) + '" style="--hl-color:' + color + '">' +
        '<span class="char-dot" style="background:' + color + '"></span>' +
        '<span>' + StageCraft.escapeHtml(ck) + '</span></button>';
    }).join('');

    bar.innerHTML = [
      '<div class="toolbar-group">',
      '  <button type="button" class="btn btn-sm btn-secondary" data-dir-act="prev" ' + (curr <= 1 ? 'disabled' : '') + '>&uarr; Prev</button>',
      '  <button type="button" class="btn btn-sm btn-primary" data-dir-act="next" ' + (curr >= total ? 'disabled' : '') + '>Next (Space)</button>',
      '  <button type="button" class="btn btn-sm btn-accent" data-dir-act="next-cue">Next Cue</button>',
      '  <button type="button" class="btn btn-sm btn-ghost" data-dir-act="reset">Reset</button>',
      '  <span class="stage-dim-pill">Line ' + curr + '/' + total + '</span>',
      '  <select id="dir-step-mode" class="select-sm" aria-label="Director Step Mode">',
      '    <option value="all"' + (state.ui.directorStepMode === 'all' ? ' selected' : '') + '>Space: Every Line</option>',
      '    <option value="cues"' + (state.ui.directorStepMode === 'cues' ? ' selected' : '') + '>Space: Linked Cues Only</option>',
      '  </select>',
      '</div>',
      '<div class="toolbar-group">',
      charPills,
      '  <button type="button" class="btn btn-sm ' + (state.project.stage.showZones ? 'btn-active' : 'btn-ghost') + '" data-dir-act="toggle-zones">' + StageCraft.UI_ICONS.grid + ' Zones</button>',
      '  <button type="button" class="btn btn-sm ' + (state.project.stage.showPaths ? 'btn-active' : 'btn-ghost') + '" data-dir-act="toggle-paths">Shadow &amp; Walk</button>',
      '</div>'
    ].join('');
  }

  function renderScriptPane(state, parsed) {
    const pane = container.querySelector('#dir-script-pane');
    if (!parsed.elements.length) {
      pane.innerHTML = '<div class="script-empty-card"><h3>No Script Loaded</h3><p class="muted">Open the <strong>Script</strong> tab to import a Fountain or Highland script first.</p></div>';
      return;
    }

    const cursorIdx = StageCraft.clamp(state.ui.directorCursorIndex || 0, 0, parsed.elements.length - 1);
    const linksByScriptId = StageCraft.Store.getBeatLinksByScriptId();

    const html = parsed.elements.map(function (el) {
      return StageCraft.Fountain.renderElementHtml(el, {
        project: state.project,
        highlights: state.ui.highlightedCharacters,
        dimOthers: state.ui.dimUnhighlighted,
        linksByScriptId: linksByScriptId,
        activeIndex: cursorIdx
      });
    }).join('');

    const prevScrollTop = pane.scrollTop;
    pane.innerHTML = '<div class="fountain-paper director-paper">' + html + '</div>';
    pane.scrollTop = prevScrollTop;

    if (lastScrolledCursor !== cursorIdx) {
      lastScrolledCursor = cursorIdx;
      const activeEl = pane.querySelector('[data-director-current="1"]');
      if (activeEl && activeEl.scrollIntoView) {
        activeEl.scrollIntoView({ block: 'center', behavior: 'smooth' });
      }
    }
  }

  function renderCueBanner(state) {
    const banner = container.querySelector('#dir-cue-banner');
    const scene = StageCraft.Store.getActiveScene();
    const beat = StageCraft.Store.getActiveBeat();
    if (!scene || !beat) {
      banner.innerHTML = '';
      return;
    }
    const idx = state.ui.activeBeatIndex + 1;
    const total = scene.beats.length;
    const voice = beat.voiceCue ? StageCraft.escapeHtml(beat.voiceCue) : '<span class="muted">No voice cue</span>';
    const light = beat.lightCue ? StageCraft.escapeHtml(beat.lightCue) : '<span class="muted">No light cue</span>';

    banner.innerHTML = [
      '<div class="cue-beat-tag"><span class="muted">' + StageCraft.escapeHtml(scene.title) + ' •</span> Beat ' + idx + '/' + total + ': <strong>' + StageCraft.escapeHtml(beat.title || 'Untitled') + '</strong></div>',
      '<div class="cue-badges">',
      '  <div class="cue-pill cue-voice"><span class="cue-kind">VOICE CUE</span><span class="cue-val">' + voice + '</span></div>',
      '  <div class="cue-pill cue-light"><span class="cue-kind">LIGHT CUE</span><span class="cue-val">' + light + '</span></div>',
      '</div>'
    ].join('');
  }

  function renderLegend(state) {
    const leg = container.querySelector('#dir-legend');
    const beat = StageCraft.Store.getActiveBeat();
    if (!beat) {
      leg.innerHTML = '';
      return;
    }
    const chips = Object.keys(beat.characters || {}).map(function (cid) {
      const ch = state.project.characters.find(function (c) { return c.id === cid; });
      if (!ch) return '';
      const pos = beat.characters[cid];
      const zone = StageCraft.getZoneForPoint(pos.x, pos.y, state.project.stage);
      return '<span class="dir-legend-chip"><span class="char-dot" style="background:' + ch.color + '"></span><strong>' + StageCraft.escapeHtml(ch.name) + '</strong> <span class="zone-chip">' + zone + '</span></span>';
    }).join('');
    leg.innerHTML = chips || '<span class="muted small">No characters on stage in this beat.</span>';
  }

  function bindEvents() {
    container.addEventListener('click', function (e) {
      const actBtn = e.target.closest('[data-dir-act]');
      if (actBtn) {
        const act = actBtn.getAttribute('data-dir-act');
        if (act === 'prev') stepCursor(-1);
        else if (act === 'next') stepCursor(1);
        else if (act === 'next-cue') jumpToNextCue();
        else if (act === 'reset') {
          StageCraft.Store.setDirectorCursorIndex(0);
          syncStageToCursor(0);
        } else if (act === 'toggle-zones') {
          StageCraft.Store.toggleStageOverlay('showZones');
        } else if (act === 'toggle-paths') {
          StageCraft.Store.toggleStageOverlay('showPaths');
        }
        return;
      }

      const hlBtn = e.target.closest('[data-dir-hl]');
      if (hlBtn) {
        StageCraft.Store.toggleHighlightCharacter(hlBtn.getAttribute('data-dir-hl'));
        return;
      }

      const jumpBtn = e.target.closest('[data-jump-cue]');
      if (jumpBtn) {
        e.stopPropagation();
        const elWrap = jumpBtn.closest('[data-script-idx]');
        if (elWrap) {
          const idx = Number(elWrap.getAttribute('data-script-idx'));
          StageCraft.Store.setDirectorCursorIndex(idx);
          syncStageToCursor(idx);
        }
        return;
      }

      const lineEl = e.target.closest('[data-script-idx]');
      if (lineEl) {
        const idx = Number(lineEl.getAttribute('data-script-idx'));
        StageCraft.Store.setDirectorCursorIndex(idx);
        syncStageToCursor(idx);
      }
    });

    container.addEventListener('change', function (e) {
      if (e.target.id === 'dir-step-mode') {
        StageCraft.Store.setDirectorStepMode(e.target.value);
      }
    });
  }

  function render(state) {
    if (!container || !state.project) return;
    const parsed = getParsed(state);
    renderToolbar(state, parsed);
    renderScriptPane(state, parsed);
    renderCueBanner(state);
    if (stageView && (!animator || !animator.isAnimatingTransition)) {
      stageView.render(state);
    }
    renderLegend(state);
  }

  StageCraft.DirectorUI = {
    init: function (el) {
      container = el;
      buildSkeleton();
      bindEvents();
    },
    render: render,
    stepForward: function () { stepCursor(1); },
    stepBackward: function () { stepCursor(-1); },
    syncToCursor: function () {
      const st = StageCraft.Store.getState();
      syncStageToCursor(st.ui.directorCursorIndex || 0);
    },
    stopAnimator: function () {
      if (animator) animator.stop();
    }
  };
})(window);
