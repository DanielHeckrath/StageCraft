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
      !ro ? '  <button type="button" class="btn btn-sm btn-primary" data-scr-act="import">Import…</button>' : '',
      !ro ? '  <button type="button" class="btn btn-sm ' + (isEditSource ? 'btn-accent' : 'btn-secondary') + '" data-scr-act="toggle-edit">' + (isEditSource ? 'Reader View' : 'Edit Source') + '</button>' : '',
      !ro && hasText ? '<button type="button" class="btn btn-sm btn-secondary" data-scr-act="sync-entities" title="Detect INT./EXT. scenes &amp; characters missing from production">Sync Scenes &amp; Cast…</button>' : '',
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
    const elsHtml = visibleEls.map(function (el) {
      return StageCraft.Fountain.renderElementHtml(el, {
        project: state.project,
        highlights: state.ui.highlightedCharacters,
        dimOthers: state.ui.dimUnhighlighted,
        linksByScriptId: linksByScriptId
      });
    }).join('');

    const prevBodyScroll = body.scrollTop;
    body.innerHTML = '<div class="fountain-paper">' +
      (q ? '' : titlePageHtml) +
      (elsHtml || '<p class="muted">No matching script lines.</p>') +
      '</div>';
    if (rawText === lastBodyScriptText && q === lastBodySearchQuery) {
      body.scrollTop = prevBodyScroll;
    }
    lastBodyScriptText = rawText;
    lastBodySearchQuery = q;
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
        } else if (act === 'sync-entities') {
          const st = StageCraft.Store.getState();
          const parsed = getParsed(st.project.script && st.project.script.text);
          const analysis = StageCraft.Store.analyzeScriptImport(parsed);
          if (!analysis.missingScenes.length && !analysis.missingCharacters.length) {
            StageCraft.Store.toast('All INT./EXT. scenes and characters in this script already exist in your production.', 'info');
          } else {
            StageCraft.App.openScriptImportDialog(parsed, (st.project.script && st.project.script.filename) || 'script');
          }
        } else if (act === 'export') {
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
        const body = container.querySelector('#scr-body');
        const target = body && body.querySelector('[data-script-id="' + elId + '"]');
        if (target && target.scrollIntoView) {
          target.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
        return;
      }

      const jumpBtn = e.target.closest('[data-jump-cue]');
      if (jumpBtn) {
        const parts = jumpBtn.getAttribute('data-jump-cue').split('|');
        StageCraft.Store.setActiveScene(parts[0]);
        StageCraft.Store.setActiveBeatIndex(Number(parts[1]) || 0);
        StageCraft.Store.setActiveTab('blocking');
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
    }
  };
})(window);
