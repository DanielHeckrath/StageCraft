(function (global) {
  'use strict';

  const StageCraft = (global.StageCraft = global.StageCraft || {});

  const CATEGORIES = ['Blocking', 'Acting', 'Lighting', 'Props', 'Costume', 'Script'];

  let mainContainer = null;
  let drawerContainer = null;
  let activeNoteId = null;
  let filterCat = 'All';
  let searchQuery = '';
  let lastEditorNoteId = null;

  function filteredNotes(notes) {
    return (notes || []).filter(function (n) {
      if (filterCat !== 'All' && n.category !== filterCat) return false;
      if (searchQuery) {
        const q = searchQuery.toLowerCase();
        const hit =
          (n.title || '').toLowerCase().indexOf(q) !== -1 ||
          (n.content || '').toLowerCase().indexOf(q) !== -1;
        if (!hit) return false;
      }
      return true;
    });
  }

  function renderMain(state) {
    if (!mainContainer || !state.project) return;
    const notes = state.project.notes || [];
    const list = filteredNotes(notes);
    const ro = !!(state.ui && state.ui.folderReadOnly);

    if (!activeNoteId || !notes.some(function (n) { return n.id === activeNoteId; })) {
      activeNoteId = list[0] ? list[0].id : (notes[0] ? notes[0].id : null);
    }

    const activeNote = notes.find(function (n) { return n.id === activeNoteId; }) || null;

    if (!mainContainer.querySelector('.notepad-layout')) {
      mainContainer.innerHTML = [
        '<div class="notepad-layout">',
        '  <aside class="notes-sidebar">',
        '    <div class="notes-sidebar-top">',
        '      <button type="button" class="btn btn-primary full-w" id="np-new-btn">+ New Rehearsal Note</button>',
        '      <input type="search" id="np-search" class="input-sm mt-1" placeholder="Search notes…">',
        '      <div class="cat-pills" id="np-cat-pills"></div>',
        '    </div>',
        '    <div class="notes-list" id="np-list"></div>',
        '  </aside>',
        '  <div class="notes-editor-pane" id="np-editor"></div>',
        '</div>'
      ].join('');
    }

    const newBtn = mainContainer.querySelector('#np-new-btn');
    if (newBtn) newBtn.classList.toggle('hidden', ro);

    const pillsEl = mainContainer.querySelector('#np-cat-pills');
    pillsEl.innerHTML = ['All'].concat(CATEGORIES).map(function (cat) {
      return '<button type="button" class="cat-pill' + (filterCat === cat ? ' active' : '') + '" data-np-cat="' + cat + '">' + cat + '</button>';
    }).join('');

    const listEl = mainContainer.querySelector('#np-list');
    const prevListScroll = listEl.scrollTop;
    listEl.innerHTML = list.length
      ? list.map(function (n) {
          const dt = n.updatedAt ? new Date(n.updatedAt).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
          return [
            '<button type="button" class="note-list-item' + (n.id === activeNoteId ? ' active' : '') + '" data-np-select="' + n.id + '">',
            '  <div class="note-item-title">' + StageCraft.escapeHtml(n.title || 'Untitled Note') + '</div>',
            '  <div class="note-item-meta"><span class="note-cat-tag">' + StageCraft.escapeHtml(n.category) + '</span><span>' + dt + '</span></div>',
            '</button>'
          ].join('');
        }).join('')
      : '<p class="muted small p-2">No matching notes.</p>';
    listEl.scrollTop = prevListScroll;

    const editorEl = mainContainer.querySelector('#np-editor');
    if (!activeNote) {
      lastEditorNoteId = null;
      editorEl.innerHTML = '<div class="empty-state">Select a note or click <strong>+ New Rehearsal Note</strong> to start writing.</div>';
      return;
    }

    const editorKey = activeNote.id + '|' + (ro ? 'ro' : 'rw');
    if (lastEditorNoteId !== editorKey) {
      lastEditorNoteId = editorKey;
      const sceneOpts = ['<option value="">General (All Scenes)</option>']
        .concat(state.project.scenes.map(function (s) {
          return '<option value="' + s.id + '"' + (activeNote.sceneId === s.id ? ' selected' : '') + '>' + StageCraft.escapeHtml(s.title) + '</option>';
        }))
        .join('');

      const catOpts = CATEGORIES.map(function (c) {
        return '<option value="' + c + '"' + (activeNote.category === c ? ' selected' : '') + '>' + c + '</option>';
      }).join('');

      editorEl.innerHTML = [
        '<div class="note-editor-header">',
        '  <input type="text" id="np-edit-title" class="note-title-input" value="' + StageCraft.escapeHtml(activeNote.title) + '" placeholder="Note title…"' + (ro ? ' readonly' : '') + '>',
        '  <div class="note-editor-meta-row">',
        '    <select id="np-edit-cat" class="select-sm"' + (ro ? ' disabled' : '') + '>' + catOpts + '</select>',
        '    <select id="np-edit-scene" class="select-sm"' + (ro ? ' disabled' : '') + '>' + sceneOpts + '</select>',
        !ro ? '    <button type="button" class="btn btn-xs btn-secondary" id="np-insert-todo">+ Checklist Item</button>' : '',
        !ro ? '    <button type="button" class="btn btn-xs btn-danger ml-auto" id="np-delete-btn">Delete Note</button>' : '',
        '  </div>',
        '</div>',
        '<textarea id="np-edit-body" class="note-body-textarea" placeholder="Write rehearsal notes, actor reminders, cue adjustments, or checklists (- [ ] task)…"' + (ro ? ' readonly' : '') + '>' + StageCraft.escapeHtml(activeNote.content) + '</textarea>'
      ].join('');
    }
  }

  function renderDrawer(state) {
    if (!drawerContainer || !state.project) return;
    if (!state.ui.quickNotesOpen) return;

    const scene = StageCraft.Store.getActiveScene();
    const notes = state.project.notes || [];
    const recent = notes.slice(0, 6);
    const ro = !!(state.ui && state.ui.folderReadOnly);

    const prevDrawerScroll = drawerContainer.scrollTop;
    drawerContainer.innerHTML = [
      !ro
        ? '<form id="qn-add-form" class="qn-form">' +
          '  <input type="text" id="qn-title" placeholder="Quick note title…" required>' +
          '  <div class="form-row-2">' +
          '    <select id="qn-cat">' + CATEGORIES.map(function (c) { return '<option value="' + c + '">' + c + '</option>'; }).join('') + '</select>' +
          '    <select id="qn-scene"><option value="">General</option>' +
          state.project.scenes.map(function (s) {
            return '<option value="' + s.id + '"' + (scene && scene.id === s.id ? ' selected' : '') + '>' + StageCraft.escapeHtml(s.title) + '</option>';
          }).join('') +
          '    </select>' +
          '  </div>' +
          '  <textarea id="qn-body" rows="3" placeholder="Jot down blocking, line, or lighting note…"></textarea>' +
          '  <button type="submit" class="btn btn-sm btn-primary full-w">Save Quick Note</button>' +
          '</form><hr class="sep">'
        : '<p class="muted small">Read-only mode: editing notes is disabled.</p><hr class="sep">',
      '<div class="panel-title">Recent Notes</div>',
      '<div class="qn-list">',
      recent.length
        ? recent.map(function (n) {
            return [
              '<div class="qn-item">',
              '  <div class="qn-item-head"><strong>' + StageCraft.escapeHtml(n.title) + '</strong><span class="note-cat-tag">' + StageCraft.escapeHtml(n.category) + '</span></div>',
              '  <p class="muted small">' + StageCraft.escapeHtml((n.content || '').slice(0, 120)) + '</p>',
              '</div>'
            ].join('');
          }).join('')
        : '<p class="muted small">No notes yet.</p>',
      '</div>'
    ].join('');
    drawerContainer.scrollTop = prevDrawerScroll;
  }

  function bindEvents() {
    mainContainer.addEventListener('click', function (e) {
      if (e.target.id === 'np-new-btn') {
        const sc = StageCraft.Store.getActiveScene();
        activeNoteId = StageCraft.Store.addNote({
          title: 'Rehearsal Note',
          category: 'Blocking',
          sceneId: sc ? sc.id : '',
          content: '- [ ] '
        });
        lastEditorNoteId = null;
        renderMain(StageCraft.Store.getState());
        return;
      }

      const catBtn = e.target.closest('[data-np-cat]');
      if (catBtn) {
        filterCat = catBtn.getAttribute('data-np-cat');
        renderMain(StageCraft.Store.getState());
        return;
      }

      const selBtn = e.target.closest('[data-np-select]');
      if (selBtn) {
        activeNoteId = selBtn.getAttribute('data-np-select');
        lastEditorNoteId = null;
        renderMain(StageCraft.Store.getState());
        return;
      }

      if (e.target.id === 'np-delete-btn' && activeNoteId) {
        const idToDel = activeNoteId;
        activeNoteId = null;
        lastEditorNoteId = null;
        StageCraft.Store.deleteNote(idToDel);
        return;
      }

      if (e.target.id === 'np-insert-todo' && activeNoteId) {
        const ta = mainContainer.querySelector('#np-edit-body');
        if (ta) {
          const prefix = ta.value && !ta.value.endsWith('\n') ? '\n' : '';
          ta.value = ta.value + prefix + '- [ ] ';
          StageCraft.Store.updateNote(activeNoteId, { content: ta.value });
          ta.focus();
        }
      }
    });

    mainContainer.addEventListener('input', function (e) {
      if (e.target.id === 'np-search') {
        searchQuery = e.target.value;
        renderMain(StageCraft.Store.getState());
        return;
      }
      if (!activeNoteId) return;
      if (e.target.id === 'np-edit-title') StageCraft.Store.updateNote(activeNoteId, { title: e.target.value });
      else if (e.target.id === 'np-edit-body') StageCraft.Store.updateNote(activeNoteId, { content: e.target.value });
    });

    mainContainer.addEventListener('change', function (e) {
      if (!activeNoteId) return;
      if (e.target.id === 'np-edit-cat') StageCraft.Store.updateNote(activeNoteId, { category: e.target.value });
      else if (e.target.id === 'np-edit-scene') StageCraft.Store.updateNote(activeNoteId, { sceneId: e.target.value });
    });

    drawerContainer.addEventListener('submit', function (e) {
      if (e.target.id !== 'qn-add-form') return;
      e.preventDefault();
      const title = drawerContainer.querySelector('#qn-title').value;
      const category = drawerContainer.querySelector('#qn-cat').value;
      const sceneId = drawerContainer.querySelector('#qn-scene').value;
      const content = drawerContainer.querySelector('#qn-body').value;
      activeNoteId = StageCraft.Store.addNote({ title: title, category: category, sceneId: sceneId, content: content });
      lastEditorNoteId = null;
      StageCraft.Store.toast('Note saved to Rehearsal Notepad.', 'success');
    });
  }

  StageCraft.NotesUI = {
    init: function (mainEl, drawerEl) {
      mainContainer = mainEl;
      drawerContainer = drawerEl;
      bindEvents();
    },
    render: function (state) {
      renderMain(state);
      renderDrawer(state);
    }
  };
})(window);
