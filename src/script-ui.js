(function (global) {
  'use strict';

  const StageCraft = (global.StageCraft = global.StageCraft || {});

  let container = null;
  let isEditSource = false;
  let isDrawerOpen = false;
  let activeSceneNavId = '';
  let searchQuery = '';
  let lastParsedRaw = null;
  let lastParsedObj = null;
  let lastBodyScriptText = null;
  let lastBodySearchQuery = null;
  let lastScrolledCursor = 0;
  let pendingScrollBlock = 'center';
  let peekedIndices = {};

  function getActiveHighlightKeys(state) {
    const hl = (state && state.ui && state.ui.highlightedCharacters) || {};
    return Object.keys(hl).filter(function (k) { return !!hl[k]; });
  }

  function clampCursor(idx, total) {
    if (!total) return 0;
    return StageCraft.clamp(Number(idx) || 0, 0, total);
  }

  function setCursor(nextIdx, scrollBlock) {
    peekedIndices = {};
    pendingScrollBlock = scrollBlock || 'center';
    lastScrolledCursor = -1;
    StageCraft.Store.setScriptCursorIndex(nextIdx);
  }

  function stepCursor(delta) {
    if (isEditSource) return;
    const state = StageCraft.Store.getState();
    const parsed = getParsed(state.project && state.project.script && state.project.script.text);
    const total = parsed.elements.length;
    if (!total) return;
    const curr = clampCursor(state.ui.scriptCursorIndex, total);
    const next = StageCraft.clamp(curr + delta, 0, total);
    if (next !== curr) {
      setCursor(next, 'center');
    }
  }

  function jumpToNextHighlightedCue() {
    if (isEditSource) return;
    const state = StageCraft.Store.getState();
    const parsed = getParsed(state.project && state.project.script && state.project.script.text);
    const activeKeys = getActiveHighlightKeys(state);
    if (!activeKeys.length) {
      StageCraft.Store.toast('Highlight at least one character first to jump to their next cue.', 'info');
      StageCraft.App.openScriptHighlightsDialog();
      return;
    }
    const hl = state.ui.highlightedCharacters || {};
    const total = parsed.elements.length;
    const curr = clampCursor(state.ui.scriptCursorIndex, total);
    let anyHl = false;
    for (let h = 0; h < total; h++) {
      const el = parsed.elements[h];
      if (el.type === 'dialogue_block' && !!hl[el.characterKey]) {
        anyHl = true;
        const cueIdx = Math.max(0, h - 1);
        if (cueIdx > curr) {
          setCursor(cueIdx, 'center');
          return;
        }
      }
    }
    StageCraft.Store.toast(
      !anyHl
        ? 'No lines found in this script for the highlighted character(s).'
        : 'Reached the last highlighted cue in the script.',
      'info'
    );
  }

  function toggleHideMyLines() {
    const state = StageCraft.Store.getState();
    const next = !state.ui.hideHighlightedLines;
    if (next && !getActiveHighlightKeys(state).length) {
      StageCraft.Store.toast('Highlight your character(s) first to hide their lines.', 'info');
      StageCraft.App.openScriptHighlightsDialog();
      return;
    }
    peekedIndices = {};
    StageCraft.Store.setHideHighlightedLines(next);
  }

  function getParsed(text) {
    const raw = String(text || '');
    if (raw === lastParsedRaw && lastParsedObj) return lastParsedObj;
    lastParsedRaw = raw;
    lastParsedObj = StageCraft.Fountain.parse(raw);
    return lastParsedObj;
  }

  function buildSkeleton() {
    container.innerHTML = [
      '<div class="script-layout">',
      '  <div class="script-toolbar" id="scr-toolbar"></div>',
      '  <div class="script-progress-bar hidden" id="scr-progress-bar"></div>',
      '  <div class="script-workspace">',
      '    <div class="scr-drawer-backdrop" id="scr-drawer-backdrop" data-scr-act="close-drawer"></div>',
      '    <aside class="scr-nav-drawer" id="scr-nav-drawer" aria-label="Script Scenes &amp; Highlights"></aside>',
      '    <div class="script-body" id="scr-body"></div>',
      '  </div>',
      '  <input type="file" id="scr-file-input" accept=".fountain,.highland,.txt,.md,.zip" class="sr-only" aria-hidden="true">',
      '</div>'
    ].join('');
  }

  function renderToolbar(state, parsed) {
    const bar = container.querySelector('#scr-toolbar');
    const filename = (state.project.script && state.project.script.filename) || 'No script loaded';
    const hasText = !!(state.project.script && state.project.script.text);
    const ro = !!(state.ui && state.ui.folderReadOnly);
    if (ro) isEditSource = false;

    bar.innerHTML = [
      '<div class="toolbar-group">',
      '  <button type="button" class="btn btn-sm btn-secondary scr-drawer-toggle-btn" data-scr-act="toggle-drawer">&#9776; Scenes</button>',
      '  <span class="stage-dim-pill hide-on-mobile" title="Current Script File">' + StageCraft.escapeHtml(filename) + '</span>',
      !ro ? '  <button type="button" class="btn btn-sm btn-primary' + (hasText ? ' hide-on-mobile' : '') + '" data-scr-act="import">Import…</button>' : '',
      !ro ? '  <button type="button" class="btn btn-sm ' + (isEditSource ? 'btn-accent' : 'btn-secondary') + '" data-scr-act="toggle-edit">' + (isEditSource ? 'Reader View' : 'Edit Source') + '</button>' : '',
      !ro && hasText ? '<button type="button" class="btn btn-sm btn-secondary hide-on-mobile" data-scr-act="sync-entities" title="Detect INT./EXT. scenes &amp; characters missing from production">Sync Scenes &amp; Cast…</button>' : '',
      hasText ? '<button type="button" class="btn btn-sm btn-ghost hide-on-mobile" data-scr-act="export">Export .fountain</button>' : '',
      '</div>',
      '<div class="toolbar-group scr-toolbar-right">',
      '  <span class="muted small hide-on-mobile">' + parsed.elements.length + ' blocks • ' + parsed.characters.length + ' chars</span>',
      !isEditSource
        ? '<input type="search" id="scr-search" class="input-sm" placeholder="Filter script lines…" value="' + StageCraft.escapeHtml(searchQuery) + '">'
        : '',
      '</div>'
    ].join('');
  }

  function renderNavDrawer(state, parsed) {
    const drawer = container.querySelector('#scr-nav-drawer');
    const backdrop = container.querySelector('#scr-drawer-backdrop');
    if (!drawer || !backdrop) return;

    drawer.classList.toggle('is-open', isDrawerOpen);
    backdrop.classList.toggle('is-open', isDrawerOpen);

    const hl = state.ui.highlightedCharacters || {};
    const activeHlKeys = Object.keys(hl).filter(function (k) { return !!hl[k]; });
    const hlDots = activeHlKeys.slice(0, 5).map(function (ck) {
      const col = StageCraft.Fountain.getCharacterColor(ck, state.project);
      return '<span class="char-dot" style="background:' + col + '" title="' + StageCraft.escapeHtml(ck) + '"></span>';
    }).join('');

    // Build scene & act jump list from parsed elements
    const navItems = [];
    let sceneCounter = 0;
    const sceneMetaById = {};
    (parsed.scenes || []).forEach(function (sc) {
      sceneMetaById[sc.scriptElementId] = sc;
    });

    (parsed.elements || []).forEach(function (el) {
      if (el.type === 'section') {
        navItems.push(
          '<div class="scr-nav-section depth-' + Math.min(3, el.depth || 1) + '">' +
          StageCraft.escapeHtml(el.text) +
          '</div>'
        );
      } else if (el.type === 'scene_heading') {
        sceneCounter++;
        const meta = sceneMetaById[el.id];
        const castList = meta && meta.characterKeys && meta.characterKeys.length
          ? meta.characterKeys.map(StageCraft.Fountain.toTitleCaseName).join(', ')
          : '';
        const isCurr = activeSceneNavId === el.id;
        navItems.push(
          '<button type="button" class="scr-scene-nav-item' + (isCurr ? ' active' : '') + '" data-scroll-el="' + el.id + '">' +
          '  <span class="scr-scene-num">' + sceneCounter + '</span>' +
          '  <div class="scr-scene-nav-meta">' +
          '    <strong>' + StageCraft.escapeHtml(el.text) + '</strong>' +
          (castList ? '<span class="muted small">' + StageCraft.escapeHtml(castList) + '</span>' : '') +
          '  </div>' +
          '</button>'
        );
      }
    });

    const prevNavList = drawer.querySelector('#scr-scene-nav-list');
    const prevNavScroll = prevNavList ? prevNavList.scrollTop : 0;
    const ro = !!(state.ui && state.ui.folderReadOnly);
    const hasText = !!(state.project.script && state.project.script.text);
    const mobileActionsHtml = (!ro || hasText)
      ? '<div class="scr-drawer-mobile-actions">' +
        (!ro ? '<button type="button" class="btn btn-sm btn-secondary" data-scr-act="import">Import…</button>' : '') +
        (!ro && hasText ? '<button type="button" class="btn btn-sm btn-secondary" data-scr-act="sync-entities">Sync Cast &amp; Scenes…</button>' : '') +
        (hasText ? '<button type="button" class="btn btn-sm btn-ghost" data-scr-act="export">Export .fountain</button>' : '') +
        '</div>'
      : '';

    drawer.innerHTML = [
      '<div class="scr-drawer-head">',
      '  <strong>Script Navigation</strong>',
      '  <button type="button" class="btn btn-ghost btn-icon-only scr-drawer-close" data-scr-act="close-drawer" aria-label="Close Scene Navigation">&times;</button>',
      '</div>',
      '<div class="scr-drawer-highlights">',
      '  <button type="button" class="btn btn-sm btn-secondary full-w sci-hl-trigger" data-scr-act="open-highlights">',
      '    <span>Highlight Characters</span>',
      activeHlKeys.length ? '<span class="pill-count">' + activeHlKeys.length + '</span>' : '',
      hlDots ? '<span class="hl-dots-inline">' + hlDots + '</span>' : '',
      '  </button>',
      '</div>',
      mobileActionsHtml,
      '<div class="scr-drawer-scenes-title">Scenes (' + sceneCounter + ')</div>',
      '<div class="scr-scene-nav-list" id="scr-scene-nav-list">',
      navItems.length
        ? navItems.join('')
        : '<p class="muted small p-2">No INT./EXT. scene headings found in script.</p>',
      '</div>'
    ].join('');

    const nextNavList = drawer.querySelector('#scr-scene-nav-list');
    if (nextNavList) nextNavList.scrollTop = prevNavScroll;
  }

  function renderProgressBar(state, parsed) {
    const bar = container.querySelector('#scr-progress-bar');
    if (!bar) return;
    const total = (parsed && parsed.elements && parsed.elements.length) || 0;
    const shouldHide = isEditSource || !total;
    bar.classList.toggle('hidden', shouldHide);
    if (shouldHide) return;

    const cursorIdx = clampCursor(state.ui.scriptCursorIndex, total);
    const activeHlKeys = getActiveHighlightKeys(state);
    const hideActive = !!state.ui.hideHighlightedLines && activeHlKeys.length > 0;
    const counterLabel = cursorIdx >= total
      ? ('Done (' + total + '/' + total + ')')
      : ('Line ' + (cursorIdx + 1) + '/' + total);

    bar.innerHTML = [
      '<progress class="scr-progress-track" max="' + total + '" value="' + Math.min(cursorIdx, total) + '" aria-label="Script reading progress"></progress>',
      '<div class="scr-prog-steps">',
      '  <button type="button" class="btn btn-sm btn-secondary scr-step-prev" data-scr-act="step-prev"' + (cursorIdx <= 0 ? ' disabled' : '') + '>&larr; Prev</button>',
      '  <button type="button" class="btn btn-sm btn-accent scr-step-cue" data-scr-act="next-hl-cue" title="Jump to the line before the next highlighted character\'s line">Next Cue</button>',
      '  <button type="button" class="btn btn-sm btn-primary scr-step-next" data-scr-act="step-next"' + (cursorIdx >= total ? ' disabled' : '') + '>Next <span class="hide-on-mobile">(Space)</span><span class="show-on-mobile" aria-hidden="true">&rarr;</span></button>',
      '</div>',
      '<div class="scr-prog-secondary">',
      '  <div class="scr-prog-meta">',
      '    <button type="button" class="btn btn-sm btn-ghost scr-step-reset" data-scr-act="step-reset"' + (cursorIdx <= 0 ? ' disabled' : '') + '>Reset</button>',
      '    <span class="stage-dim-pill" id="scr-step-counter">' + counterLabel + '</span>',
      '  </div>',
      '  <div class="scr-prog-learn">',
      '    <button type="button" class="btn btn-sm ' + (hideActive ? 'btn-active' : 'btn-secondary') + ' scr-hide-btn" data-scr-act="toggle-hide-lines" aria-pressed="' + String(hideActive) + '" title="Hide lines for highlighted characters until stepped past">Hide <span class="hide-on-mobile">My </span>Lines' + (hideActive ? ' <span class="pill-count">' + activeHlKeys.length + '</span>' : '') + '</button>',
      '    <button type="button" class="btn btn-sm btn-ghost scr-hl-btn" data-scr-act="open-highlights" title="Choose highlighted characters"><span class="hide-on-mobile">Highlights</span><span class="show-on-mobile">Cast</span>' + (activeHlKeys.length ? ' <span class="pill-count">' + activeHlKeys.length + '</span>' : '') + '</button>',
      '  </div>',
      '</div>'
    ].join('');
  }

  function renderBody(state, parsed) {
    const body = container.querySelector('#scr-body');
    const rawText = (state.project.script && state.project.script.text) || '';

    if (isEditSource) {
      let ta = body.querySelector('#scr-source-editor');
      if (!ta) {
        body.innerHTML = '<div class="script-source-wrap"><textarea id="scr-source-editor" class="script-source-textarea" placeholder="Paste or write Fountain script here…"></textarea></div>';
        ta = body.querySelector('#scr-source-editor');
      }
      if (document.activeElement !== ta && ta.value !== rawText) {
        ta.value = rawText;
      }
      return;
    }

    if (!rawText.trim()) {
      body.innerHTML = [
        '<div class="script-empty-card">',
        '  <h3>No Script Loaded</h3>',
        '  <p class="muted">Import a <code>.fountain</code> file or a <code>.highland</code> (Highland 2/Pro) archive, or click <strong>Edit Source</strong> to paste a script.</p>',
        '  <button type="button" class="btn btn-primary" data-scr-act="import">Import .fountain / .highland…</button>',
        '</div>'
      ].join('');
      return;
    }

    const tp = parsed.titlePage || {};
    const tpKeys = Object.keys(tp);
    const titlePageHtml = tpKeys.length
      ? '<div class="fountain-title-page">' +
        (tp.title ? '<h1 class="ftp-title">' + StageCraft.Fountain.formatInlineMarkdown(tp.title) + '</h1>' : '') +
        (tp.credit ? '<div class="ftp-meta">' + StageCraft.Fountain.formatInlineMarkdown(tp.credit) + '</div>' : '') +
        (tp.author ? '<div class="ftp-author">' + StageCraft.Fountain.formatInlineMarkdown(tp.author) + '</div>' : '') +
        tpKeys.filter(function (k) { return k !== 'title' && k !== 'credit' && k !== 'author'; }).map(function (k) {
          return '<div class="ftp-extra"><strong>' + StageCraft.escapeHtml(k) + ':</strong> ' + StageCraft.Fountain.formatInlineMarkdown(tp[k]) + '</div>';
        }).join('') +
        '</div>'
      : '';

    const q = searchQuery.trim().toLowerCase();
    const visibleEls = q
      ? parsed.elements.filter(function (el) {
          return (el.rawText || el.text || '').toLowerCase().indexOf(q) !== -1 ||
            (el.characterKey && el.characterKey.toLowerCase().indexOf(q) !== -1);
        })
      : parsed.elements;

    const linksByScriptId = StageCraft.Store.getBeatLinksByScriptId();
    const cursorIdx = clampCursor(state.ui.scriptCursorIndex, parsed.elements.length);
    const hideActive = !!state.ui.hideHighlightedLines && getActiveHighlightKeys(state).length > 0;
    const elsHtml = StageCraft.Fountain.renderElementsHtml(visibleEls, {
      project: state.project,
      highlights: state.ui.highlightedCharacters,
      dimOthers: state.ui.dimUnhighlighted,
      linksByScriptId: linksByScriptId,
      activeIndex: cursorIdx,
      hideHighlightedLines: hideActive,
      peekedIndices: peekedIndices
    });

    const endBannerHtml = parsed.elements.length > 0 && cursorIdx >= parsed.elements.length && !q
      ? '<div class="fountain-end-banner" data-script-end="1">End of script &mdash; all lines revealed</div>'
      : '';

    const prevBodyScroll = body.scrollTop;
    body.innerHTML = '<div class="fountain-paper script-paper">' +
      (q ? '' : titlePageHtml) +
      (elsHtml || '<p class="muted">No matching script lines.</p>') +
      endBannerHtml +
      '</div>';
    if (rawText === lastBodyScriptText && q === lastBodySearchQuery) {
      body.scrollTop = prevBodyScroll;
    }
    lastBodyScriptText = rawText;
    lastBodySearchQuery = q;

    if (lastScrolledCursor !== cursorIdx) {
      lastScrolledCursor = cursorIdx;
      const scrollMode = pendingScrollBlock || 'center';
      pendingScrollBlock = 'center';
      if (cursorIdx >= parsed.elements.length) {
        const endEl = body.querySelector('[data-script-end="1"]');
        if (endEl && endEl.scrollIntoView) {
          endEl.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
        }
      } else if (cursorIdx === 0 && scrollMode === 'start') {
        body.scrollTop = 0;
      } else {
        const activeEl = body.querySelector('[data-director-current="1"]');
        if (activeEl && activeEl.scrollIntoView) {
          activeEl.scrollIntoView({ block: scrollMode, behavior: 'smooth' });
        }
      }
    }
  }

  function setDrawerOpen(open) {
    isDrawerOpen = !!open;
    const drawer = container.querySelector('#scr-nav-drawer');
    const backdrop = container.querySelector('#scr-drawer-backdrop');
    if (drawer) drawer.classList.toggle('is-open', isDrawerOpen);
    if (backdrop) backdrop.classList.toggle('is-open', isDrawerOpen);
  }

  function bindEvents() {
    container.addEventListener('click', function (e) {
      const actBtn = e.target.closest('[data-scr-act]');
      if (actBtn) {
        const act = actBtn.getAttribute('data-scr-act');
        if (act === 'import') {
          setDrawerOpen(false);
          container.querySelector('#scr-file-input').click();
        } else if (act === 'toggle-edit') {
          isEditSource = !isEditSource;
          setDrawerOpen(false);
          render(StageCraft.Store.getState());
        } else if (act === 'toggle-drawer') {
          setDrawerOpen(!isDrawerOpen);
        } else if (act === 'close-drawer') {
          setDrawerOpen(false);
        } else if (act === 'open-highlights') {
          setDrawerOpen(false);
          StageCraft.App.openScriptHighlightsDialog();
        } else if (act === 'step-prev') {
          stepCursor(-1);
        } else if (act === 'step-next') {
          stepCursor(1);
        } else if (act === 'step-reset') {
          setCursor(0, 'start');
        } else if (act === 'next-hl-cue') {
          jumpToNextHighlightedCue();
        } else if (act === 'toggle-hide-lines') {
          toggleHideMyLines();
        } else if (act === 'sync-entities') {
          setDrawerOpen(false);
          const st = StageCraft.Store.getState();
          const parsed = getParsed(st.project.script && st.project.script.text);
          const analysis = StageCraft.Store.analyzeScriptImport(parsed);
          if (!analysis.missingScenes.length && !analysis.missingCharacters.length) {
            StageCraft.Store.toast('All INT./EXT. scenes and characters in this script already exist in your production.', 'info');
          } else {
            StageCraft.App.openScriptImportDialog(parsed, (st.project.script && st.project.script.filename) || 'script');
          }
        } else if (act === 'export') {
          setDrawerOpen(false);
          const st = StageCraft.Store.getState();
          const text = (st.project.script && st.project.script.text) || '';
          const name = (st.project.script && st.project.script.filename) || 'script.fountain';
          const outName = name.endsWith('.fountain') ? name : name.replace(/\.[^.]+$/, '') + '.fountain';
          const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = outName;
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);
          setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
        }
        return;
      }

      const peekBtn = e.target.closest('[data-scr-peek]');
      if (peekBtn) {
        e.stopPropagation();
        const idx = Number(peekBtn.getAttribute('data-scr-peek'));
        peekedIndices[idx] = !peekedIndices[idx];
        const st = StageCraft.Store.getState();
        const parsed = getParsed(st.project && st.project.script && st.project.script.text);
        renderBody(st, parsed);
        return;
      }

      const scrollBtn = e.target.closest('[data-scroll-el]');
      if (scrollBtn) {
        const elId = scrollBtn.getAttribute('data-scroll-el');
        activeSceneNavId = elId;
        if (isEditSource) {
          isEditSource = false;
          render(StageCraft.Store.getState());
        } else {
          container.querySelectorAll('.scr-scene-nav-item').forEach(function (btn) {
            btn.classList.toggle('active', btn.getAttribute('data-scroll-el') === elId);
          });
        }
        setDrawerOpen(false);
        const st = StageCraft.Store.getState();
        const parsed = getParsed(st.project && st.project.script && st.project.script.text);
        const foundEl = (parsed.elements || []).find(function (el) { return el.id === elId; });
        if (foundEl) {
          setCursor(foundEl.index, 'start');
        } else {
          const body = container.querySelector('#scr-body');
          const target = body && body.querySelector('[data-script-id="' + elId + '"]');
          if (target && target.scrollIntoView) {
            target.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }
        }
        return;
      }

      const jumpBtn = e.target.closest('[data-jump-cue]');
      if (jumpBtn) {
        const parts = jumpBtn.getAttribute('data-jump-cue').split('|');
        StageCraft.Store.setActiveScene(parts[0]);
        StageCraft.Store.setActiveBeatIndex(Number(parts[1]) || 0);
        StageCraft.Store.setActiveTab('blocking');
        return;
      }

      if (!isEditSource && !e.target.closest('button, a, input')) {
        const lineEl = e.target.closest('[data-script-idx]');
        if (lineEl) {
          const idx = Number(lineEl.getAttribute('data-script-idx'));
          setCursor(idx, 'nearest');
        }
      }
    });

    container.addEventListener('change', async function (e) {
      if (e.target.id === 'scr-file-input') {
        const file = e.target.files && e.target.files[0];
        if (!file) return;
        try {
          let text = '';
          const lower = file.name.toLowerCase();
          if (lower.endsWith('.highland') || lower.endsWith('.zip')) {
            const buf = await file.arrayBuffer();
            text = await StageCraft.Fountain.extractFromHighlandZip(buf);
          } else {
            const buf = await file.arrayBuffer();
            const head = new Uint8Array(buf.slice(0, 2));
            if (head[0] === 0x50 && head[1] === 0x4b) {
              text = await StageCraft.Fountain.extractFromHighlandZip(buf);
            } else {
              text = new TextDecoder('utf-8').decode(buf);
            }
          }
          StageCraft.Store.setScript(text, file.name);
          isEditSource = false;
          StageCraft.Store.toast('Imported script "' + file.name + '".', 'success');
          const parsedImport = getParsed(text);
          const analysis = StageCraft.Store.analyzeScriptImport(parsedImport);
          if (analysis.missingScenes.length > 0 || analysis.missingCharacters.length > 0) {
            StageCraft.App.openScriptImportDialog(parsedImport, file.name);
          }
        } catch (err) {
          StageCraft.Store.toast(err.message || 'Could not read script file.', 'error');
        } finally {
          e.target.value = '';
        }
      }
    });

    container.addEventListener('input', function (e) {
      if (e.target.id === 'scr-search') {
        searchQuery = e.target.value;
        const st = StageCraft.Store.getState();
        const parsed = getParsed(st.project.script && st.project.script.text);
        renderBody(st, parsed);
        return;
      }
      if (e.target.id === 'scr-source-editor') {
        StageCraft.Store.setScript(e.target.value);
      }
    });
  }

  function render(state) {
    if (!container || !state.project) return;
    const parsed = getParsed(state.project.script && state.project.script.text);
    renderToolbar(state, parsed);
    renderProgressBar(state, parsed);
    renderNavDrawer(state, parsed);
    renderBody(state, parsed);
  }

  StageCraft.ScriptUI = {
    init: function (el) {
      container = el;
      buildSkeleton();
      bindEvents();
    },
    render: render,
    getParsed: function (text) {
      return getParsed(text);
    },
    stepForward: function () {
      stepCursor(1);
    },
    stepBackward: function () {
      stepCursor(-1);
    },
    jumpToNextHighlightedCue: jumpToNextHighlightedCue,
    isEditingSource: function () {
      return isEditSource;
    }
  };
})(window);
