(function (global) {
  'use strict';

  const StageCraft = (global.StageCraft = global.StageCraft || {});
  let container = null;

  function availBadgeClass(status) {
    if (status === 'available') return 'avail-ok';
    if (status === 'maybe') return 'avail-maybe';
    return 'avail-no';
  }

  function availLabel(status) {
    if (status === 'available') return 'Available';
    if (status === 'maybe') return 'Maybe';
    return 'Unavailable';
  }

  function render(state) {
    if (!container || !state.project) return;
    const project = state.project;
    const ro = !!(state.ui && state.ui.folderReadOnly);

    // 1. Cast & Characters Section
    const charCards = project.characters.map(function (ch) {
      const actor = project.actors.find(function (a) { return a.id === ch.actorId; });
      return [
        '<div class="cast-card">',
        '  <span class="char-dot lg" style="background:' + ch.color + '"></span>',
        '  <div class="cast-card-info">',
        '    <strong>' + StageCraft.escapeHtml(ch.name) + '</strong>',
        '    <span class="muted small">' + (actor ? StageCraft.escapeHtml(actor.name) : 'Unassigned Actor') + '</span>',
        '  </div>',
        !ro
          ? '  <div class="cast-card-actions">' +
            '    <button type="button" class="btn-tiny" data-edit-char="' + ch.id + '">Edit</button>' +
            '    <button type="button" class="btn-tiny text-danger" data-del-char="' + ch.id + '">&times;</button>' +
            '  </div>'
          : '',
        '</div>'
      ].join('');
    }).join('') || '<p class="muted small">No characters defined yet.</p>';

    // 2. Availability Matrix
    const dates = project.availabilityDates || [];
    const actors = project.actors || [];

    const matrixHead = dates.map(function (dt) {
      return [
        '<th>',
        '  <div class="date-col-head">',
        '    <span>' + StageCraft.escapeHtml(StageCraft.formatDateLabel(dt.date)) + '</span>',
        '    <small class="muted">' + StageCraft.escapeHtml(dt.time || '') + (dt.label ? ' • ' + StageCraft.escapeHtml(dt.label) : '') + '</small>',
        !ro ? '    <button type="button" class="btn-tiny text-danger" data-del-date="' + dt.id + '" title="Remove date">&times;</button>' : '',
        '  </div>',
        '</th>'
      ].join('');
    }).join('');

    const matrixRows = actors.map(function (actor) {
      const cells = dates.map(function (dt) {
        const st = (project.availability[actor.id] && project.availability[actor.id][dt.id]) || 'available';
        return '<td><button type="button" class="avail-cell ' + availBadgeClass(st) + '" data-cycle-avail="' + actor.id + '|' + dt.id + '"' + (ro ? ' disabled' : '') + '>' + availLabel(st) + '</button></td>';
      }).join('');
      return [
        '<tr>',
        '  <td class="actor-name-cell">',
        '    <span>' + StageCraft.escapeHtml(actor.name) + '</span>',
        !ro ? '    <button type="button" class="btn-tiny text-danger" data-del-actor="' + actor.id + '" title="Remove actor">&times;</button>' : '',
        '  </td>',
        cells,
        '</tr>'
      ].join('');
    }).join('');

    // 3. Scene Readiness Matrix (Scenes vs Dates)
    const readinessRows = project.scenes.map(function (scene) {
      const reqCount = (scene.characterIds || []).length;
      const charChips = (scene.characterIds || []).map(function (cid) {
        const c = project.characters.find(function (x) { return x.id === cid; });
        return c ? '<span class="mini-char-pill" style="border-color:' + c.color + '">' + StageCraft.escapeHtml(c.name) + '</span>' : '';
      }).join('');

      const dateCells = dates.map(function (dt) {
        const r = StageCraft.Store.getSceneReadiness(scene.id, dt.id);
        let cls = 'readiness-ok';
        let text = 'Ready (100%)';
        let tip = 'All cast available';
        if (r.status === 'maybe') {
          cls = 'readiness-maybe';
          text = 'Tentative (' + r.pct + '%)';
          tip = 'Maybe: ' + r.maybe.join(', ');
        } else if (r.status === 'conflict') {
          cls = 'readiness-no';
          text = 'Missing ' + r.missing.length;
          tip = 'Unavailable: ' + r.missing.join(', ');
        }
        return '<td><span class="readiness-pill ' + cls + '" title="' + StageCraft.escapeHtml(tip) + '">' + StageCraft.escapeHtml(text) + '</span></td>';
      }).join('');

      return [
        '<tr>',
        '  <td>',
        '    <strong>' + StageCraft.escapeHtml(scene.title) + '</strong> <small class="muted">(' + (scene.durationMin || 20) + 'm)</small>',
        '    <div class="scene-char-row">' + (charChips || '<span class="muted small">' + reqCount + ' characters assigned</span>') + '</div>',
        '  </td>',
        dateCells,
        '</tr>'
      ].join('');
    }).join('');

    // 4. Planned Reading Rehearsal Sessions
    const sessionCards = (project.readingSessions || []).map(function (ses) {
      const dt = dates.find(function (d) { return d.id === ses.dateId; });
      const totalMin = (ses.sceneIds || []).reduce(function (acc, sid) {
        const sc = project.scenes.find(function (s) { return s.id === sid; });
        return acc + (sc ? Number(sc.durationMin) || 20 : 20);
      }, 0);

      const sceneBadges = (ses.sceneIds || []).map(function (sid) {
        const sc = project.scenes.find(function (s) { return s.id === sid; });
        if (!sc) return '';
        const r = dt ? StageCraft.Store.getSceneReadiness(sid, dt.id) : { status: 'ready', missing: [], maybe: [] };
        const warn = r.status === 'conflict'
          ? '<span class="conflict-tag" title="' + StageCraft.escapeHtml(r.missing.join(', ')) + '">Missing: ' + StageCraft.escapeHtml(r.missing.join(', ')) + '</span>'
          : (r.status === 'maybe' ? '<span class="maybe-tag">Maybe: ' + StageCraft.escapeHtml(r.maybe.join(', ')) + '</span>' : '<span class="ok-tag">Full Cast</span>');
        return [
          '<div class="session-scene-item">',
          '  <div><strong>' + StageCraft.escapeHtml(sc.title) + '</strong> (' + (sc.durationMin || 20) + 'm) ' + warn + '</div>',
          !ro ? '  <button type="button" class="btn-tiny text-danger" data-rem-ses-scene="' + ses.id + '|' + sid + '" title="Remove scene">&times;</button>' : '',
          '</div>'
        ].join('');
      }).join('') || '<p class="muted small">No scenes assigned yet.</p>';

      const addableScenes = project.scenes.filter(function (s) {
        return (ses.sceneIds || []).indexOf(s.id) === -1;
      });

      return [
        '<div class="session-card">',
        '  <div class="session-card-head">',
        '    <div>',
        '      <h4>' + StageCraft.escapeHtml(ses.title) + '</h4>',
        '      <span class="muted small">' + (dt ? StageCraft.escapeHtml(StageCraft.formatDateLabel(dt.date) + ' at ' + dt.time) : 'Date removed') + ' • Total: ' + totalMin + ' min</span>',
        '    </div>',
        !ro ? '    <button type="button" class="btn-tiny text-danger" data-del-session="' + ses.id + '" title="Delete session">&times;</button>' : '',
        '  </div>',
        '  <div class="session-scenes-list">' + sceneBadges + '</div>',
        !ro && addableScenes.length
          ? '<div class="session-add-row"><select class="select-sm" data-add-ses-scene="' + ses.id + '"><option value="">+ Add Scene to Reading…</option>' +
            addableScenes.map(function (s) {
              const r = dt ? StageCraft.Store.getSceneReadiness(s.id, dt.id) : { pct: 100 };
              return '<option value="' + s.id + '">' + StageCraft.escapeHtml(s.title) + ' (' + r.pct + '% ready)</option>';
            }).join('') +
            '</select></div>'
          : '',
        '</div>'
      ].join('');
    }).join('') || '<p class="muted">No reading sessions scheduled yet.</p>';

    const prevTop = container.scrollTop;
    const prevLeft = container.scrollLeft;
    const tableScrolls = Array.from(container.querySelectorAll('.table-scroll')).map(function (el) {
      return { left: el.scrollLeft, top: el.scrollTop };
    });

    container.innerHTML = [
      '<div class="reading-layout">',
      '  <div class="reading-header">',
      '    <div><h2>Script Reading Rehearsal Planner</h2><p class="muted">Match scenes to rehearsal dates using real-time cast availability.</p></div>',
      '    <div class="reading-header-actions">',
      '      <button type="button" class="btn btn-secondary" data-read-act="print">Print Schedule</button>',
      !ro ? '      <button type="button" class="btn btn-primary" data-read-act="auto-suggest">Auto-Suggest Schedule</button>' : '',
      '    </div>',
      '  </div>',

      '  <div class="reading-grid">',
      '    <section class="card">',
      '      <div class="card-head">',
      '        <h3>Cast &amp; Characters</h3>',
      !ro ? '        <button type="button" class="btn btn-sm btn-secondary" data-read-act="add-char">+ Character</button>' : '',
      '      </div>',
      '      <div class="cast-grid">' + charCards + '</div>',
      !ro
        ? '      <form id="form-quick-actor" class="inline-add-form mt-2">' +
          '        <input type="text" id="new-actor-input" placeholder="Add new actor name…" required>' +
          '        <button type="submit" class="btn btn-sm btn-ghost">+ Actor</button>' +
          '      </form>'
        : '',
      '    </section>',

      '    <section class="card">',
      '      <div class="card-head">',
      '        <h3>Planned Reading Sessions</h3>',
      '      </div>',
      !ro
        ? '      <form id="form-new-session" class="inline-add-form mb-2">' +
          '        <select id="ses-date-select" required>' +
          (dates.length
            ? dates.map(function (d) {
                return '<option value="' + d.id + '">' + StageCraft.escapeHtml(StageCraft.formatDateLabel(d.date) + ' ' + d.time) + '</option>';
              }).join('')
            : '<option value="">Add a rehearsal date below first</option>') +
          '        </select>' +
          '        <input type="text" id="ses-title-input" placeholder="Session title (e.g. Act I Table Read)">' +
          '        <button type="submit" class="btn btn-sm btn-primary"' + (dates.length ? '' : ' disabled') + '>+ Session</button>' +
          '      </form>'
        : '',
      '      <div class="sessions-list">' + sessionCards + '</div>',
      '    </section>',
      '  </div>',

      '  <section class="card mt-2">',
      '    <div class="card-head">',
      '      <div><h3>Cast Availability Matrix</h3>' + (!ro ? '<span class="muted small">Click any cell to cycle Available &rarr; Maybe &rarr; Unavailable</span>' : '<span class="muted small">Read-only view</span>') + '</div>',
      !ro
        ? '      <form id="form-add-date" class="inline-add-form">' +
          '        <input type="date" id="new-date-val" required>' +
          '        <input type="time" id="new-date-time" value="18:30">' +
          '        <input type="text" id="new-date-label" placeholder="Label (optional)">' +
          '        <button type="submit" class="btn btn-sm btn-secondary">+ Add Date</button>' +
          '      </form>'
        : '',
      '    </div>',
      dates.length && actors.length
        ? '<div class="table-scroll"><table class="matrix-table"><thead><tr><th>Actor</th>' + matrixHead + '</tr></thead><tbody>' + matrixRows + '</tbody></table></div>'
        : '<p class="muted small">Add actors and rehearsal dates to track availability.</p>',
      '  </section>',

      '  <section class="card mt-2">',
      '    <div class="card-head"><h3>Scene Readiness by Rehearsal Date</h3></div>',
      dates.length && project.scenes.length
        ? '<div class="table-scroll"><table class="matrix-table"><thead><tr><th>Scene &amp; Required Cast</th>' +
          dates.map(function (dt) {
            return '<th>' + StageCraft.escapeHtml(StageCraft.formatDateLabel(dt.date)) + '</th>';
          }).join('') +
          '</tr></thead><tbody>' + readinessRows + '</tbody></table></div>'
        : '<p class="muted small">Add dates and scenes to inspect readiness.</p>',
      '  </section>',
      '</div>'
    ].join('');

    container.scrollTop = prevTop;
    container.scrollLeft = prevLeft;
    container.querySelectorAll('.table-scroll').forEach(function (el, idx) {
      if (tableScrolls[idx]) {
        el.scrollLeft = tableScrolls[idx].left;
        el.scrollTop = tableScrolls[idx].top;
      }
    });
  }

  function bindEvents() {
    container.addEventListener('click', function (e) {
      const actBtn = e.target.closest('[data-read-act]');
      if (actBtn) {
        const act = actBtn.getAttribute('data-read-act');
        if (act === 'add-char') StageCraft.App.openCastDialog(null);
        else if (act === 'print') window.print();
        else if (act === 'auto-suggest') {
          const count = StageCraft.Store.autoSuggestReadingSchedule();
          if (count > 0) {
            StageCraft.Store.toast('Assigned ' + count + ' unscheduled scene(s) to best available dates.', 'success');
          } else {
            StageCraft.Store.toast('All scenes are already assigned to reading sessions (or no dates available).', 'info');
          }
        }
        return;
      }

      const editChar = e.target.closest('[data-edit-char]');
      if (editChar) {
        const id = editChar.getAttribute('data-edit-char');
        const ch = StageCraft.Store.getState().project.characters.find(function (c) { return c.id === id; });
        if (ch) StageCraft.App.openCastDialog(ch);
        return;
      }

      const delChar = e.target.closest('[data-del-char]');
      if (delChar) {
        const id = delChar.getAttribute('data-del-char');
        StageCraft.Store.deleteCharacter(id);
        return;
      }

      const delActor = e.target.closest('[data-del-actor]');
      if (delActor) {
        StageCraft.Store.deleteActor(delActor.getAttribute('data-del-actor'));
        return;
      }

      const delDate = e.target.closest('[data-del-date]');
      if (delDate) {
        StageCraft.Store.removeAvailabilityDate(delDate.getAttribute('data-del-date'));
        return;
      }

      const cycleCell = e.target.closest('[data-cycle-avail]');
      if (cycleCell) {
        const parts = cycleCell.getAttribute('data-cycle-avail').split('|');
        StageCraft.Store.cycleAvailability(parts[0], parts[1]);
        return;
      }

      const delSes = e.target.closest('[data-del-session]');
      if (delSes) {
        StageCraft.Store.deleteReadingSession(delSes.getAttribute('data-del-session'));
        return;
      }

      const remSesScene = e.target.closest('[data-rem-ses-scene]');
      if (remSesScene) {
        const parts = remSesScene.getAttribute('data-rem-ses-scene').split('|');
        const ses = StageCraft.Store.getState().project.readingSessions.find(function (s) { return s.id === parts[0]; });
        if (ses) {
          StageCraft.Store.updateReadingSession(ses.id, {
            sceneIds: (ses.sceneIds || []).filter(function (id) { return id !== parts[1]; })
          });
        }
      }
    });

    container.addEventListener('change', function (e) {
      const sel = e.target.closest('[data-add-ses-scene]');
      if (sel && sel.value) {
        const sesId = sel.getAttribute('data-add-ses-scene');
        const ses = StageCraft.Store.getState().project.readingSessions.find(function (s) { return s.id === sesId; });
        if (ses) {
          const nextIds = (ses.sceneIds || []).concat([sel.value]);
          StageCraft.Store.updateReadingSession(ses.id, { sceneIds: nextIds });
        }
      }
    });

    container.addEventListener('submit', function (e) {
      e.preventDefault();
      if (e.target.id === 'form-quick-actor') {
        const inp = container.querySelector('#new-actor-input');
        if (inp && inp.value.trim()) {
          StageCraft.Store.addActor(inp.value);
          inp.value = '';
        }
      } else if (e.target.id === 'form-add-date') {
        const d = container.querySelector('#new-date-val').value;
        const t = container.querySelector('#new-date-time').value;
        const l = container.querySelector('#new-date-label').value;
        if (d) StageCraft.Store.addAvailabilityDate(d, t, l);
      } else if (e.target.id === 'form-new-session') {
        const dateId = container.querySelector('#ses-date-select').value;
        const title = container.querySelector('#ses-title-input').value;
        if (dateId) StageCraft.Store.addReadingSession(dateId, title, []);
      }
    });
  }

  StageCraft.ReadingUI = {
    init: function (el) {
      container = el;
      bindEvents();
    },
    render: render
  };
})(window);
