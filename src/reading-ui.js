(function (global) {
  'use strict';

  const StageCraft = (global.StageCraft = global.StageCraft || {});
  let container = null;

  const SECTION_IDS = ['cast', 'progress', 'sessions', 'availability', 'readiness'];

  let selectedMonth = 'all';
  let showPastDates = false;
  let sessionsMonth = 'all';
  let sessionsType = 'all';
  let sessionsSearch = '';
  let sessionsStatus = 'all'; // 'all' | 'ready' | 'warnings'
  let sessionsPage = 1;
  let sessionsShowAll = false;
  let lastSessionsPageSize = 6;
  let collapsedSections = {};
  let pendingFocusSelector = null;

  function getSessionsPageSize() {
    let availWidth = 0;
    if (container) {
      const region = container.querySelector('#sessions-results-region') || container.querySelector('.reading-section-body');
      if (region && region.clientWidth > 0) availWidth = region.clientWidth;
    }
    if (!availWidth) {
      availWidth = Math.min((global.innerWidth || 1280) - 82, 1300);
    }
    const cols = Math.max(1, Math.floor((availWidth + 10) / 270));
    return cols >= 4 ? 8 : 6;
  }

  function availBadgeClass(status) {
    if (status === 'available') return 'avail-ok';
    if (status === 'maybe') return 'avail-maybe';
    if (status === 'unknown') return 'avail-unknown';
    return 'avail-no';
  }

  function availLabel(status) {
    if (status === 'available') return 'Available';
    if (status === 'maybe') return 'Maybe';
    if (status === 'unknown') return 'Unknown';
    return 'Unavailable';
  }

  function getTodayIso() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return y + '-' + m + '-' + day;
  }

  function isPastDate(dateStr, todayIso) {
    return Boolean(dateStr) && String(dateStr) < todayIso;
  }

  function formatMatrixDate(dateStr, includeYear) {
    if (!dateStr) return '';
    const d = new Date(dateStr + 'T12:00:00');
    if (isNaN(d.getTime())) return dateStr;
    if (!includeYear) return StageCraft.formatDateLabel(dateStr);
    const shortYr = "'" + String(d.getFullYear()).slice(-2);
    return d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' }) + ' ' + shortYr;
  }

  function formatSessionDate(dateStr) {
    if (!dateStr) return '';
    const d = new Date(dateStr + 'T12:00:00');
    if (isNaN(d.getTime())) return dateStr;
    return d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
  }

  function formatMonthLabel(ym) {
    const parts = String(ym || '').split('-');
    if (parts.length !== 2) return ym;
    const d = new Date(Number(parts[0]), Number(parts[1]) - 1, 1);
    if (isNaN(d.getTime())) return ym;
    return d.toLocaleDateString(undefined, { month: 'short', year: 'numeric' });
  }

  function buildReadinessTooltip(r) {
    const parts = [];
    if (r.missing && r.missing.length) parts.push('Unavailable: ' + r.missing.join(', '));
    if (r.maybe && r.maybe.length) parts.push('Maybe: ' + r.maybe.join(', '));
    if (r.unknown && r.unknown.length) parts.push('Unknown: ' + r.unknown.join(', '));
    return parts.length ? parts.join(' | ') : 'All cast available';
  }

  function areAllSectionsOpen() {
    return SECTION_IDS.every(function (id) {
      return !collapsedSections[id];
    });
  }

  function updateToggleAllButton() {
    if (!container) return;
    const btn = container.querySelector('#btn-toggle-all-sections');
    if (!btn) return;
    const allOpen = areAllSectionsOpen();
    btn.setAttribute('aria-expanded', String(allOpen));
    btn.textContent = allOpen ? 'Collapse All' : 'Expand All';
  }

  function buildSessionEntries(project, dates) {
    const dateById = {};
    dates.forEach(function (d) {
      dateById[d.id] = d;
    });
    const sceneById = {};
    (project.scenes || []).forEach(function (s) {
      sceneById[s.id] = s;
    });

    const cmpDates = StageCraft.Nuudle
      ? StageCraft.Nuudle.compareDates
      : function (a, b) {
          return (String(a.date || '') + String(a.time || '')).localeCompare(String(b.date || '') + String(b.time || ''));
        };

    const entries = (project.readingSessions || []).map(function (ses, idx) {
      const dt = dateById[ses.dateId] || null;
      const ym = dt && dt.date && dt.date.length >= 7 ? dt.date.slice(0, 7) : '';
      const sesType = StageCraft.getRehearsalType(ses.type);
      const completedSet = {};
      (ses.completedSceneIds || []).forEach(function (sid) {
        completedSet[sid] = true;
      });

      let totalMin = 0;
      let hasWarnings = false;
      const sceneTitles = [];
      const sceneMeta = [];

      (ses.sceneIds || []).forEach(function (sid) {
        const sc = sceneById[sid];
        if (!sc) return;
        const stageDur = StageCraft.Store.getSceneStageDuration(sc.id, sesType.id);
        totalMin += stageDur;
        sceneTitles.push(sc.title || '');
        const r = dt ? StageCraft.Store.getSceneReadiness(sid, dt.id) : { status: 'ready', missing: [], maybe: [], unknown: [] };
        if (r.status !== 'ready') hasWarnings = true;
        sceneMeta.push({
          scene: sc,
          durationMin: stageDur,
          readiness: r,
          completed: !!completedSet[sid]
        });
      });

      const capacityMin = dt && StageCraft.Nuudle
        ? StageCraft.Nuudle.getSlotDurationMin(dt.time, 120)
        : 120;

      return {
        ses: ses,
        typeObj: sesType,
        origIndex: idx,
        dt: dt,
        ym: ym,
        totalMin: totalMin,
        capacityMin: capacityMin,
        overCapacity: totalMin > capacityMin,
        hasWarnings: hasWarnings,
        sceneTitlesText: sceneTitles.join(' ').toLowerCase(),
        sceneMeta: sceneMeta
      };
    });

    entries.sort(function (a, b) {
      if (a.dt && b.dt) {
        const c = cmpDates(a.dt, b.dt);
        if (c !== 0) return c;
      } else if (a.dt && !b.dt) {
        return -1;
      } else if (!a.dt && b.dt) {
        return 1;
      }
      const titleCmp = String(a.ses.title || '').localeCompare(String(b.ses.title || ''));
      if (titleCmp !== 0) return titleCmp;
      return a.origIndex - b.origIndex;
    });

    return entries;
  }

  function renderSessionsContent(project, dates, ro) {
    const entries = buildSessionEntries(project, dates);
    const q = sessionsSearch.trim().toLowerCase();

    const filtered = entries.filter(function (entry) {
      if (sessionsType !== 'all' && entry.typeObj.id !== sessionsType) return false;
      if (sessionsMonth !== 'all' && entry.ym !== sessionsMonth) return false;
      if (sessionsStatus === 'ready' && entry.hasWarnings) return false;
      if (sessionsStatus === 'warnings' && !entry.hasWarnings) return false;
      if (q) {
        const dateStr = entry.dt ? (entry.dt.date + ' ' + formatSessionDate(entry.dt.date) + ' ' + (entry.dt.time || '') + ' ' + (entry.dt.label || '')).toLowerCase() : '';
        const hay = String(entry.ses.title || '').toLowerCase() + ' ' + entry.typeObj.label.toLowerCase() + ' ' + dateStr + ' ' + entry.sceneTitlesText;
        if (hay.indexOf(q) === -1) return false;
      }
      return true;
    });

    if (!entries.length) {
      return '<p class="muted small">No rehearsals scheduled yet. Use <strong>Auto-Suggest</strong> or add a rehearsal above.</p>';
    }

    if (!filtered.length) {
      return '<p class="muted small">No planned rehearsals match the current filters.</p>';
    }

    const total = filtered.length;
    const pageSize = getSessionsPageSize();
    lastSessionsPageSize = pageSize;
    const totalPages = sessionsShowAll ? 1 : Math.max(1, Math.ceil(total / pageSize));
    sessionsPage = StageCraft.clamp(sessionsPage, 1, totalPages);

    const startIdx = sessionsShowAll ? 0 : (sessionsPage - 1) * pageSize;
    const endIdx = sessionsShowAll ? total : Math.min(total, startIdx + pageSize);
    const pageItems = filtered.slice(startIdx, endIdx);

    const sessionCards = pageItems.map(function (entry) {
      const ses = entry.ses;
      const dt = entry.dt;
      const typeObj = entry.typeObj;

      const sceneBadges = entry.sceneMeta.map(function (item) {
        const sc = item.scene;
        const r = item.readiness;
        let warn = '<span class="ok-tag">Full Cast</span>';
        if (r.status === 'conflict') {
          warn = '<span class="conflict-tag" title="' + StageCraft.escapeHtml(buildReadinessTooltip(r)) + '">Missing: ' + StageCraft.escapeHtml(r.missing.join(', ')) + '</span>';
        } else if (r.status === 'maybe') {
          warn = '<span class="maybe-tag" title="' + StageCraft.escapeHtml(buildReadinessTooltip(r)) + '">Maybe: ' + StageCraft.escapeHtml(r.maybe.join(', ')) + '</span>';
        } else if (r.status === 'unknown') {
          warn = '<span class="unknown-tag" title="' + StageCraft.escapeHtml(buildReadinessTooltip(r)) + '">Unknown: ' + StageCraft.escapeHtml((r.unknown || []).join(', ')) + '</span>';
        }
        const doneTag = item.completed ? '<span class="done-tag">Done</span>' : '';
        return [
          '<div class="session-scene-item' + (item.completed ? ' is-done' : '') + '">',
          '  <label class="session-scene-check">',
          '    <input type="checkbox" data-toggle-ses-done="' + ses.id + '|' + sc.id + '"' + (item.completed ? ' checked' : '') + (ro ? ' disabled' : '') + ' aria-label="Mark ' + StageCraft.escapeHtml(sc.title) + ' completed">',
          '    <span><strong>' + StageCraft.escapeHtml(sc.title) + '</strong> (' + item.durationMin + 'm) ' + doneTag + ' ' + warn + '</span>',
          '  </label>',
          !ro ? '  <button type="button" class="btn-tiny text-danger" data-rem-ses-scene="' + ses.id + '|' + sc.id + '" title="Remove scene">&times;</button>' : '',
          '</div>'
        ].join('');
      }).join('') || '<p class="muted small">No scenes assigned yet.</p>';

      const addableScenes = project.scenes.filter(function (s) {
        return (ses.sceneIds || []).indexOf(s.id) === -1;
      });

      const capHtml = entry.overCapacity
        ? '<span class="over-cap-tag" title="Scheduled scenes exceed rehearsal slot duration">Total: ' + entry.totalMin + ' / ' + entry.capacityMin + ' min (over slot)</span>'
        : 'Total: ' + entry.totalMin + ' / ' + entry.capacityMin + ' min';

      const typeControlHtml = ro
        ? '<span class="rehearsal-type-badge" style="--rt-color:' + typeObj.color + '">' + StageCraft.escapeHtml(typeObj.shortLabel) + '</span>'
        : '<span class="rehearsal-type-dot" style="background:' + typeObj.color + '"></span>' +
          '<select class="select-xs ses-type-select" data-ses-type="' + ses.id + '" aria-label="Rehearsal type for ' + StageCraft.escapeHtml(ses.title) + '">' +
          StageCraft.REHEARSAL_TYPES.map(function (t) {
            return '<option value="' + t.id + '"' + (t.id === typeObj.id ? ' selected' : '') + '>' + StageCraft.escapeHtml(t.label) + '</option>';
          }).join('') +
          '</select>';

      return [
        '<div class="session-card">',
        '  <div class="session-card-head">',
        '    <div class="session-card-meta">',
        '      <h4>' + StageCraft.escapeHtml(ses.title) + '</h4>',
        '      <div class="session-type-row">' + typeControlHtml + '</div>',
        '      <span class="muted small">' + (dt ? StageCraft.escapeHtml(formatSessionDate(dt.date) + (dt.time ? ' at ' + dt.time : '')) : 'Date removed') + ' &bull; ' + capHtml + '</span>',
        '    </div>',
        !ro ? '    <button type="button" class="btn-tiny text-danger" data-del-session="' + ses.id + '" title="Delete rehearsal">&times;</button>' : '',
        '  </div>',
        '  <div class="session-scenes-list">' + sceneBadges + '</div>',
        !ro && addableScenes.length
          ? '<div class="session-add-row"><select class="select-sm" data-add-ses-scene="' + ses.id + '"><option value="">+ Add Scene to Rehearsal…</option>' +
            addableScenes.map(function (s) {
              const r = dt ? StageCraft.Store.getSceneReadiness(s.id, dt.id) : { pct: 100 };
              const stats = StageCraft.Store.getSceneStageStats(s.id, typeObj.id);
              const needTxt = stats.remaining > 0 ? (', needs ' + stats.remaining) : '';
              return '<option value="' + s.id + '">' + StageCraft.escapeHtml(s.title) + ' (' + r.pct + '% ready' + needTxt + ')</option>';
            }).join('') +
            '</select></div>'
          : '',
        '</div>'
      ].join('');
    }).join('');

    const paginationBar = total > pageSize
      ? [
          '<div class="sessions-pagination">',
          '  <span class="muted small">Showing ' + (startIdx + 1) + '–' + endIdx + ' of ' + total + ' rehearsal(s)</span>',
          '  <div class="sessions-page-controls">',
          !sessionsShowAll
            ? '    <button type="button" class="btn btn-xs btn-secondary" data-ses-page="prev"' + (sessionsPage <= 1 ? ' disabled' : '') + '>Prev</button>' +
              '    <span class="muted small">Page ' + sessionsPage + ' of ' + totalPages + '</span>' +
              '    <button type="button" class="btn btn-xs btn-secondary" data-ses-page="next"' + (sessionsPage >= totalPages ? ' disabled' : '') + '>Next</button>'
            : '',
          '    <button type="button" class="btn btn-xs btn-ghost" data-read-act="toggle-sessions-all">' + (sessionsShowAll ? 'Paginate (' + pageSize + '/page)' : 'Show All (' + total + ')') + '</button>',
          '  </div>',
          '</div>'
        ].join('')
      : '<div class="sessions-pagination"><span class="muted small">Showing ' + total + ' rehearsal(s)</span></div>';

    return '<div class="sessions-grid">' + sessionCards + '</div>' + paginationBar;
  }

  function render(state) {
    if (!container || !state.project) return;
    const project = state.project;
    const ro = !!(state.ui && state.ui.folderReadOnly);

    const dates = project.availabilityDates || [];
    const actors = project.actors || [];
    const stages = StageCraft.REHEARSAL_TYPES;
    const plan = project.rehearsalPlan || StageCraft.createDefaultRehearsalPlan();

    // 1. Cast & Characters Section
    const charCards = project.characters.map(function (ch) {
      const actor = actors.find(function (a) { return a.id === ch.actorId; });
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

    // 2. Scene Progress & Rehearsal Goals Section
    let overallDone = 0;
    let overallTarget = 0;
    let overallPlanned = 0;

    const progressRows = project.scenes.map(function (scene) {
      let sceneDone = 0;
      let sceneTarget = 0;

      const stageCells = stages.map(function (st) {
        const stats = StageCraft.Store.getSceneStageStats(scene.id, st.id);
        const isCustomTarget = StageCraft.Store.hasCustomSceneTarget(scene.id, st.id);
        const durMin = StageCraft.Store.getSceneStageDuration(scene.id, st.id);
        const isCustomDur = StageCraft.Store.hasCustomSceneDuration(scene.id, st.id);
        sceneDone += Math.min(stats.done, stats.target || stats.done);
        sceneTarget += stats.target;
        overallDone += Math.min(stats.done, stats.target || stats.done);
        overallTarget += stats.target;
        overallPlanned += stats.planned;

        let statusCls = 'progress-todo';
        if (stats.target === 0 && stats.done === 0) statusCls = 'progress-skip';
        else if (stats.done >= stats.target && stats.target > 0) statusCls = 'progress-done';
        else if (stats.done > 0 || stats.planned > 0) statusCls = 'progress-partial';

        return [
          '<td class="progress-cell">',
          '  <div class="progress-cell-top">',
          '    <div class="progress-stepper ' + statusCls + '">',
          !ro ? '      <button type="button" class="btn-step" data-prog-step="' + scene.id + '|' + st.id + '|-1" title="Decrease completed count" aria-label="Decrease ' + StageCraft.escapeHtml(st.shortLabel) + ' progress for ' + StageCraft.escapeHtml(scene.title) + '"' + (stats.done <= 0 ? ' disabled' : '') + '>&minus;</button>' : '',
          '      <span class="progress-ratio">' + stats.done + ' / ' + stats.target + '</span>',
          !ro ? '      <button type="button" class="btn-step" data-prog-step="' + scene.id + '|' + st.id + '|1" title="Mark one run completed" aria-label="Increase ' + StageCraft.escapeHtml(st.shortLabel) + ' progress for ' + StageCraft.escapeHtml(scene.title) + '">+</button>' : '',
          '    </div>',
          stats.planned > 0 ? '    <span class="progress-planned-tag">' + stats.planned + ' planned</span>' : '',
          '  </div>',
          '  <div class="progress-cell-inputs">',
          '    <label class="target-override-wrap" title="Target runs for this scene (' + StageCraft.escapeHtml(st.shortLabel) + ')">',
          '      <span class="muted small">Goal</span>',
          '      <input type="number" class="target-mini-input' + (isCustomTarget ? ' is-custom' : '') + '" min="0" max="20" value="' + stats.target + '" data-scene-target="' + scene.id + '|' + st.id + '"' + (ro ? ' disabled' : '') + ' aria-label="Goal runs for ' + StageCraft.escapeHtml(scene.title) + ' in ' + StageCraft.escapeHtml(st.shortLabel) + '">',
          '    </label>',
          '    <label class="target-override-wrap" title="Rehearsal duration in minutes for ' + StageCraft.escapeHtml(st.shortLabel) + '">',
          '      <span class="muted small">Min</span>',
          '      <input type="number" class="target-mini-input duration-mini-input' + (isCustomDur ? ' is-custom' : '') + '" min="5" max="480" step="5" value="' + durMin + '" data-scene-duration="' + scene.id + '|' + st.id + '"' + (ro ? ' disabled' : '') + ' aria-label="Duration minutes for ' + StageCraft.escapeHtml(scene.title) + ' in ' + StageCraft.escapeHtml(st.shortLabel) + '">',
          '    </label>',
          '  </div>',
          '</td>'
        ].join('');
      }).join('');

      const scenePct = sceneTarget > 0 ? Math.min(100, Math.round((sceneDone / sceneTarget) * 100)) : 100;

      return [
        '<tr>',
        '  <th scope="row" class="sticky-col">',
        '    <div class="scene-progress-label">',
        '      <div><strong>' + StageCraft.escapeHtml(scene.title) + '</strong> <small class="muted">(' + (scene.durationMin || 20) + 'm)</small></div>',
        '      <div class="scene-progress-meter">',
        '        <div class="progress-bar-track"><div class="progress-bar-fill" style="width:' + scenePct + '%"></div></div>',
        '        <span class="muted small">' + sceneDone + '/' + sceneTarget + ' (' + scenePct + '%)</span>',
        '      </div>',
        '    </div>',
        '  </th>',
        stageCells,
        '</tr>'
      ].join('');
    }).join('');

    const overallPct = overallTarget > 0 ? Math.min(100, Math.round((overallDone / overallTarget) * 100)) : 100;
    const hasCustomTargets = StageCraft.Store.hasAnyCustomSceneTargets();

    const defaultTargetInputs = stages.map(function (st) {
      const val = plan.defaultTargets && plan.defaultTargets[st.id] != null ? plan.defaultTargets[st.id] : st.defaultTarget;
      return [
        '<label class="default-target-field">',
        '  <span class="rehearsal-type-dot" style="background:' + st.color + '"></span>',
        '  <span>' + StageCraft.escapeHtml(st.shortLabel) + '</span>',
        '  <input type="number" class="input-sm" min="0" max="20" value="' + val + '" data-default-target="' + st.id + '"' + (ro ? ' disabled' : '') + '>',
        '</label>'
      ].join('');
    }).join('');

    const defaultMultInputs = stages.map(function (st) {
      const mult =
        plan.defaultDurationMultipliers && plan.defaultDurationMultipliers[st.id] != null
          ? plan.defaultDurationMultipliers[st.id]
          : st.defaultDurationMultiplier;
      return [
        '<label class="default-target-field">',
        '  <span class="rehearsal-type-dot" style="background:' + st.color + '"></span>',
        '  <span>' + StageCraft.escapeHtml(st.shortLabel) + '</span>',
        '  <input type="number" class="input-sm" min="0.25" max="10" step="0.25" value="' + mult + '" data-default-mult="' + st.id + '"' + (ro ? ' disabled' : '') + '>',
        '</label>'
      ].join('');
    }).join('');

    // 3. Availability Dates & Month Filter
    const todayIso = getTodayIso();
    const pastDatesCount = dates.filter(function (dt) {
      return isPastDate(dt.date, todayIso);
    }).length;
    const baseDates = showPastDates
      ? dates
      : dates.filter(function (dt) {
          return !isPastDate(dt.date, todayIso);
        });

    const yearSet = {};
    const monthCounts = {};
    const monthOrder = [];
    baseDates.forEach(function (dt) {
      const ds = String(dt.date || '');
      if (ds.length >= 4) yearSet[ds.slice(0, 4)] = true;
      const ym = ds.length >= 7 ? ds.slice(0, 7) : '';
      if (ym) {
        if (!monthCounts[ym]) {
          monthCounts[ym] = 0;
          monthOrder.push(ym);
        }
        monthCounts[ym]++;
      }
    });
    const spansMultipleYears = Object.keys(yearSet).length > 1;

    if (selectedMonth !== 'all' && !monthCounts[selectedMonth]) {
      selectedMonth = 'all';
    }
    const visibleDates = selectedMonth === 'all'
      ? baseDates
      : baseDates.filter(function (dt) {
          return String(dt.date || '').slice(0, 7) === selectedMonth;
        });

    const matrixHead = visibleDates.map(function (dt) {
      const pastCls = isPastDate(dt.date, todayIso) ? ' class="is-past-date"' : '';
      return [
        '<th scope="col"' + pastCls + ' title="' + StageCraft.escapeHtml(dt.date + (dt.time ? ' ' + dt.time : '')) + '">',
        '  <div class="date-col-head">',
        '    <span>' + StageCraft.escapeHtml(formatMatrixDate(dt.date, spansMultipleYears)) + '</span>',
        '    <small class="muted">' + StageCraft.escapeHtml(dt.time || '') + (dt.label ? ' • ' + StageCraft.escapeHtml(dt.label) : '') + '</small>',
        !ro ? '    <button type="button" class="btn-tiny text-danger" data-del-date="' + dt.id + '" title="Remove date">&times;</button>' : '',
        '  </div>',
        '</th>'
      ].join('');
    }).join('');

    const matrixRows = actors.map(function (actor) {
      const cells = visibleDates.map(function (dt) {
        const st = (project.availability[actor.id] && project.availability[actor.id][dt.id]) || 'available';
        return '<td><button type="button" class="avail-cell ' + availBadgeClass(st) + '" data-cycle-avail="' + actor.id + '|' + dt.id + '"' + (ro ? ' disabled' : '') + '>' + availLabel(st) + '</button></td>';
      }).join('');
      return [
        '<tr>',
        '  <th scope="row" class="sticky-col">',
        '    <div class="actor-name-cell">',
        '      <span>' + StageCraft.escapeHtml(actor.name) + '</span>',
        !ro ? '      <button type="button" class="btn-tiny text-danger" data-del-actor="' + actor.id + '" title="Remove actor">&times;</button>' : '',
        '    </div>',
        '  </th>',
        cells,
        '</tr>'
      ].join('');
    }).join('');

    // 4. Scene Readiness Matrix (Scenes vs Dates)
    const readinessRows = project.scenes.map(function (scene) {
      const reqCount = (scene.characterIds || []).length;
      const charChips = (scene.characterIds || []).map(function (cid) {
        const c = project.characters.find(function (x) { return x.id === cid; });
        return c ? '<span class="mini-char-pill" style="border-color:' + c.color + '">' + StageCraft.escapeHtml(c.name) + '</span>' : '';
      }).join('');

      const dateCells = visibleDates.map(function (dt) {
        const r = StageCraft.Store.getSceneReadiness(scene.id, dt.id);
        let cls = 'readiness-ok';
        let text = 'Ready (100%)';
        if (r.status === 'maybe') {
          cls = 'readiness-maybe';
          text = 'Tentative (' + r.pct + '%)';
        } else if (r.status === 'unknown') {
          cls = 'readiness-unknown';
          text = 'Unknown (' + r.unknown.length + ')';
        } else if (r.status === 'conflict') {
          cls = 'readiness-no';
          text = 'Missing ' + r.missing.length;
        }
        const tip = buildReadinessTooltip(r);
        return '<td><span class="readiness-pill ' + cls + '" title="' + StageCraft.escapeHtml(tip) + '">' + StageCraft.escapeHtml(text) + '</span></td>';
      }).join('');

      return [
        '<tr>',
        '  <th scope="row" class="sticky-col">',
        '    <div class="scene-readiness-label">',
        '      <div><strong>' + StageCraft.escapeHtml(scene.title) + '</strong> <small class="muted">(' + (scene.durationMin || 20) + 'm)</small></div>',
        '      <div class="scene-char-row">' + (charChips || '<span class="muted small">' + reqCount + ' characters assigned</span>') + '</div>',
        '    </div>',
        '  </th>',
        dateCells,
        '</tr>'
      ].join('');
    }).join('');

    // 5. Planned Rehearsals Meta & Filters
    const allSessionEntries = buildSessionEntries(project, dates);
    const sesMonthCounts = {};
    const sesMonthOrder = [];
    allSessionEntries.forEach(function (entry) {
      if (entry.ym) {
        if (!sesMonthCounts[entry.ym]) {
          sesMonthCounts[entry.ym] = 0;
          sesMonthOrder.push(entry.ym);
        }
        sesMonthCounts[entry.ym]++;
      }
    });
    if (sessionsMonth !== 'all' && !sesMonthCounts[sessionsMonth]) {
      sessionsMonth = 'all';
    }

    const sessionsMonthFilterHtml = sesMonthOrder.length > 1
      ? '<select id="sessions-month-filter" class="select-sm" aria-label="Filter planned rehearsals by month">' +
        '<option value="all"' + (sessionsMonth === 'all' ? ' selected' : '') + '>All Months (' + allSessionEntries.length + ')</option>' +
        sesMonthOrder.map(function (ym) {
          return '<option value="' + ym + '"' + (sessionsMonth === ym ? ' selected' : '') + '>' + StageCraft.escapeHtml(formatMonthLabel(ym)) + ' (' + sesMonthCounts[ym] + ')</option>';
        }).join('') +
        '</select>'
      : '';

    const sessionsTypeFilterHtml =
      '<select id="sessions-type-filter" class="select-sm" aria-label="Filter planned rehearsals by type">' +
      '<option value="all"' + (sessionsType === 'all' ? ' selected' : '') + '>All Types</option>' +
      stages.map(function (st) {
        return '<option value="' + st.id + '"' + (sessionsType === st.id ? ' selected' : '') + '>' + StageCraft.escapeHtml(st.label) + '</option>';
      }).join('') +
      '</select>';

    const showPastToggleHtml = pastDatesCount > 0
      ? '<label class="reading-past-toggle"><input type="checkbox" id="reading-show-past-dates"' + (showPastDates ? ' checked' : '') + '><span>Show past dates (' + pastDatesCount + ')</span></label>'
      : '';

    const monthFilterHtml = monthOrder.length > 1
      ? '<select id="reading-month-filter" class="select-sm" aria-label="Filter rehearsal dates by month">' +
        '<option value="all"' + (selectedMonth === 'all' ? ' selected' : '') + '>All Months (' + baseDates.length + ' dates)</option>' +
        monthOrder.map(function (ym) {
          return '<option value="' + ym + '"' + (selectedMonth === ym ? ' selected' : '') + '>' + StageCraft.escapeHtml(formatMonthLabel(ym)) + ' (' + monthCounts[ym] + ')</option>';
        }).join('') +
        '</select>'
      : '';

    // Save window scroll and per-table horizontal scroll before replacing DOM
    const prevWinX = global.scrollX || global.pageXOffset || 0;
    const prevWinY = global.scrollY || global.pageYOffset || 0;
    const tableScrollLeftByKey = {};
    container.querySelectorAll('.table-scroll[data-scroll-key]').forEach(function (el) {
      tableScrollLeftByKey[el.getAttribute('data-scroll-key')] = el.scrollLeft;
    });

    const allOpen = areAllSectionsOpen();

    container.innerHTML = [
      '<div class="reading-layout">',
      '  <div class="reading-subnav">',
      '    <div class="reading-subnav-left">',
      '      <h2>Rehearsal Planner</h2>',
      '      <nav class="reading-jump-links" aria-label="Rehearsal Planner Sections">',
      '        <button type="button" class="btn-tiny reading-jump-btn" data-jump-section="cast">Cast</button>',
      '        <button type="button" class="btn-tiny reading-jump-btn" data-jump-section="progress">Progress (' + overallPct + '%)</button>',
      '        <button type="button" class="btn-tiny reading-jump-btn" data-jump-section="sessions">Rehearsals (' + allSessionEntries.length + ')</button>',
      '        <button type="button" class="btn-tiny reading-jump-btn" data-jump-section="availability">Availability</button>',
      '        <button type="button" class="btn-tiny reading-jump-btn" data-jump-section="readiness">Readiness</button>',
      '      </nav>',
      '    </div>',
      '    <div class="reading-header-actions">',
      '      <button type="button" id="btn-toggle-all-sections" class="btn btn-sm btn-ghost" data-read-act="toggle-all-sections" aria-expanded="' + String(allOpen) + '">' + (allOpen ? 'Collapse All' : 'Expand All') + '</button>',
      !ro ? '      <button type="button" class="btn btn-sm btn-secondary" data-read-act="import-nuudle">Import Nuudle CSV…</button>' : '',
      '      <button type="button" class="btn btn-sm btn-secondary" data-read-act="print">Print Schedule</button>',
      !ro ? '      <button type="button" class="btn btn-sm btn-primary" data-read-act="auto-suggest">Auto-Suggest…</button>' : '',
      '    </div>',
      '  </div>',

      '  <details class="reading-section card" id="reading-sec-cast" data-section-id="cast"' + (!collapsedSections.cast ? ' open' : '') + '>',
      '    <summary class="reading-section-summary">',
      '      <span class="reading-section-title">Cast &amp; Characters</span>',
      '      <span class="pill-count">' + project.characters.length + ' characters &bull; ' + actors.length + ' actors</span>',
      '    </summary>',
      '    <div class="reading-section-body">',
      !ro
        ? '      <div class="reading-section-toolbar">' +
          '        <form id="form-quick-actor" class="inline-add-form">' +
          '          <input type="text" id="new-actor-input" placeholder="Add new actor name…" required>' +
          '          <button type="submit" class="btn btn-sm btn-ghost">+ Actor</button>' +
          '        </form>' +
          '        <button type="button" class="btn btn-sm btn-secondary" data-read-act="add-char">+ Character</button>' +
          '      </div>'
        : '',
      '      <div class="cast-grid">' + charCards + '</div>',
      '    </div>',
      '  </details>',

      '  <details class="reading-section card" id="reading-sec-progress" data-section-id="progress"' + (!collapsedSections.progress ? ' open' : '') + '>',
      '    <summary class="reading-section-summary">',
      '      <span class="reading-section-title">Scene Progress &amp; Rehearsal Goals</span>',
      '      <span class="pill-count">' + overallDone + ' / ' + overallTarget + ' runs done (' + overallPct + '%)</span>',
      '    </summary>',
      '    <div class="reading-section-body">',
      '      <div class="rehearsal-defaults-stack">',
      '        <div class="rehearsal-defaults-bar">',
      '          <span class="muted small"><strong>Default runs per stage:</strong></span>',
      '          <div class="rehearsal-defaults-inputs">' + defaultTargetInputs + '</div>',
      !ro && hasCustomTargets
        ? '          <button type="button" class="btn btn-xs btn-ghost" data-read-act="reset-overrides">Reset scene overrides</button>'
        : '',
      '        </div>',
      '        <div class="rehearsal-defaults-bar">',
      '          <span class="muted small"><strong>Duration multiplier (&times; base):</strong></span>',
      '          <div class="rehearsal-defaults-inputs">' + defaultMultInputs + '</div>',
      '        </div>',
      '      </div>',
      project.scenes.length
        ? '<div class="table-scroll" data-scroll-key="progress-matrix" tabindex="0" role="region" aria-label="Scene Progress and Rehearsal Goals">' +
          '<table class="matrix-table"><thead><tr><th scope="col" class="sticky-col">Scene &amp; Overall Progress</th>' +
          stages.map(function (st) {
            return '<th scope="col"><div class="stage-col-head"><span class="rehearsal-type-dot" style="background:' + st.color + '"></span><span>' + StageCraft.escapeHtml(st.label) + '</span></div></th>';
          }).join('') +
          '</tr></thead><tbody>' + progressRows + '</tbody></table></div>'
        : '<p class="muted small">Add scenes in Blocking or Script to track rehearsal progress.</p>',
      '    </div>',
      '  </details>',

      '  <details class="reading-section card" id="reading-sec-sessions" data-section-id="sessions"' + (!collapsedSections.sessions ? ' open' : '') + '>',
      '    <summary class="reading-section-summary">',
      '      <span class="reading-section-title">Planned Rehearsals</span>',
      '      <span class="pill-count">' + allSessionEntries.length + ' rehearsals &bull; ' + (overallDone + overallPlanned) + '/' + overallTarget + ' runs covered</span>',
      '    </summary>',
      '    <div class="reading-section-body">',
      '      <div class="sessions-toolbar">',
      '        <div class="sessions-filters">',
      '          <input type="search" id="sessions-search-input" class="input-sm" value="' + StageCraft.escapeHtml(sessionsSearch) + '" placeholder="Search rehearsals or scenes…" aria-label="Search planned rehearsals">',
      sessionsTypeFilterHtml,
      sessionsMonthFilterHtml,
      '          <select id="sessions-status-filter" class="select-sm" aria-label="Filter rehearsals by readiness">',
      '            <option value="all"' + (sessionsStatus === 'all' ? ' selected' : '') + '>All Statuses</option>',
      '            <option value="ready"' + (sessionsStatus === 'ready' ? ' selected' : '') + '>Full Cast Ready</option>',
      '            <option value="warnings"' + (sessionsStatus === 'warnings' ? ' selected' : '') + '>Has Conflicts / Maybe / Unknown</option>',
      '          </select>',
      '        </div>',
      !ro
        ? '        <form id="form-new-session" class="inline-add-form">' +
          '          <select id="ses-date-select" required>' +
          (dates.length
            ? dates.map(function (d) {
                return '<option value="' + d.id + '">' + StageCraft.escapeHtml(formatSessionDate(d.date) + (d.time ? ' ' + d.time : '')) + '</option>';
              }).join('')
            : '<option value="">Add a rehearsal date below first</option>') +
          '          </select>' +
          '          <select id="ses-type-select" aria-label="Rehearsal type">' +
          stages.map(function (st) {
            return '<option value="' + st.id + '">' + StageCraft.escapeHtml(st.label) + '</option>';
          }).join('') +
          '          </select>' +
          '          <input type="text" id="ses-title-input" placeholder="Title (optional)">' +
          '          <button type="submit" class="btn btn-sm btn-primary"' + (dates.length ? '' : ' disabled') + '>+ Rehearsal</button>' +
          '        </form>'
        : '',
      '      </div>',
      '      <div id="sessions-results-region">' + renderSessionsContent(project, dates, ro) + '</div>',
      '    </div>',
      '  </details>',

      '  <details class="reading-section card" id="reading-sec-availability" data-section-id="availability"' + (!collapsedSections.availability ? ' open' : '') + '>',
      '    <summary class="reading-section-summary">',
      '      <span class="reading-section-title">Cast Availability Matrix</span>',
      '      <span class="pill-count">' + actors.length + ' actors &bull; ' + visibleDates.length + (visibleDates.length !== dates.length ? '/' + dates.length : '') + ' dates</span>',
      '    </summary>',
      '    <div class="reading-section-body">',
      '      <div class="reading-section-toolbar">',
      '        <span class="muted small">' + (!ro ? 'Click any cell to cycle Available &rarr; Maybe &rarr; Unavailable &rarr; Unknown' : 'Read-only view') + '</span>',
      '        <div class="matrix-head-controls">',
      showPastToggleHtml,
      monthFilterHtml,
      !ro
        ? '          <form id="form-add-date" class="inline-add-form">' +
          '            <input type="date" id="new-date-val" required>' +
          '            <input type="time" id="new-date-time" value="18:30">' +
          '            <input type="text" id="new-date-label" placeholder="Label (optional)">' +
          '            <button type="submit" class="btn btn-sm btn-secondary">+ Add Date</button>' +
          '          </form>'
        : '',
      '        </div>',
      '      </div>',
      visibleDates.length && actors.length
        ? '<div class="table-scroll" data-scroll-key="avail-matrix" tabindex="0" role="region" aria-label="Cast Availability Matrix"><table class="matrix-table"><thead><tr><th scope="col" class="sticky-col">Actor</th>' + matrixHead + '</tr></thead><tbody>' + matrixRows + '</tbody></table></div>'
        : (actors.length && dates.length && !visibleDates.length && !showPastDates && pastDatesCount > 0
            ? '<p class="muted small">All ' + pastDatesCount + ' rehearsal date' + (pastDatesCount === 1 ? ' is' : 's are') + ' in the past. <button type="button" class="btn-link" data-read-act="show-past-dates">Show past dates</button></p>'
            : '<p class="muted small">Add actors and rehearsal dates to track availability' + (!ro ? ', or <button type="button" class="btn-link" data-read-act="import-nuudle">import a Nuudle poll CSV</button>.' : '.') + '</p>'),
      '    </div>',
      '  </details>',

      '  <details class="reading-section card" id="reading-sec-readiness" data-section-id="readiness"' + (!collapsedSections.readiness ? ' open' : '') + '>',
      '    <summary class="reading-section-summary">',
      '      <span class="reading-section-title">Scene Readiness by Rehearsal Date</span>',
      '      <span class="pill-count">' + project.scenes.length + ' scenes &bull; ' + visibleDates.length + (visibleDates.length !== dates.length ? '/' + dates.length : '') + ' dates</span>',
      '    </summary>',
      '    <div class="reading-section-body">',
      monthOrder.length > 1
        ? '<div class="reading-section-toolbar"><span class="muted small">' + (selectedMonth === 'all' ? 'Showing all ' + baseDates.length + ' dates' : 'Filtered to ' + formatMonthLabel(selectedMonth) + ' (' + visibleDates.length + ' dates)') + '</span></div>'
        : '',
      visibleDates.length && project.scenes.length
        ? '<div class="table-scroll" data-scroll-key="readiness-matrix" tabindex="0" role="region" aria-label="Scene Readiness by Rehearsal Date"><table class="matrix-table"><thead><tr><th scope="col" class="sticky-col">Scene &amp; Required Cast</th>' +
          visibleDates.map(function (dt) {
            const pastCls = isPastDate(dt.date, todayIso) ? ' class="is-past-date"' : '';
            return '<th scope="col"' + pastCls + ' title="' + StageCraft.escapeHtml(dt.date + (dt.time ? ' ' + dt.time : '')) + '"><div class="date-col-head"><span>' + StageCraft.escapeHtml(formatMatrixDate(dt.date, spansMultipleYears)) + '</span>' + (dt.time ? '<small class="muted">' + StageCraft.escapeHtml(dt.time) + '</small>' : '') + '</div></th>';
          }).join('') +
          '</tr></thead><tbody>' + readinessRows + '</tbody></table></div>'
        : (project.scenes.length && dates.length && !visibleDates.length && !showPastDates && pastDatesCount > 0
            ? '<p class="muted small">All ' + pastDatesCount + ' rehearsal date' + (pastDatesCount === 1 ? ' is' : 's are') + ' in the past. <button type="button" class="btn-link" data-read-act="show-past-dates">Show past dates</button></p>'
            : '<p class="muted small">Add dates and scenes to inspect readiness.</p>'),
      '    </div>',
      '  </details>',
      '</div>'
    ].join('');

    // Restore horizontal scroll inside matrices
    container.querySelectorAll('.table-scroll[data-scroll-key]').forEach(function (el) {
      const k = el.getAttribute('data-scroll-key');
      if (tableScrollLeftByKey[k] != null) {
        el.scrollLeft = tableScrollLeftByKey[k];
      }
    });

    // Restore document scroll position to prevent jump-to-top
    global.scrollTo(prevWinX, prevWinY);

    // Restore focus without scrolling
    if (pendingFocusSelector) {
      const targetEl = container.querySelector(pendingFocusSelector);
      pendingFocusSelector = null;
      if (targetEl && typeof targetEl.focus === 'function') {
        targetEl.focus({ preventScroll: true });
      }
    }
  }

  function refreshSessionsRegionOnly() {
    if (!container) return;
    const region = container.querySelector('#sessions-results-region');
    if (!region) return;
    const st = StageCraft.Store.getState();
    if (!st || !st.project) return;
    const ro = !!(st.ui && st.ui.folderReadOnly);
    region.innerHTML = renderSessionsContent(st.project, st.project.availabilityDates || [], ro);
  }

  function bindEvents() {
    // Sync <details> open/closed state without re-rendering
    container.addEventListener('toggle', function (e) {
      const details = e.target;
      if (!details || details.tagName !== 'DETAILS') return;
      const secId = details.getAttribute('data-section-id');
      if (!secId) return;
      collapsedSections[secId] = !details.open;
      updateToggleAllButton();
    }, true);

    container.addEventListener('click', function (e) {
      const jumpBtn = e.target.closest('[data-jump-section]');
      if (jumpBtn) {
        const secId = jumpBtn.getAttribute('data-jump-section');
        const details = container.querySelector('#reading-sec-' + secId);
        if (details) {
          collapsedSections[secId] = false;
          details.open = true;
          updateToggleAllButton();
          details.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
        return;
      }

      const pageBtn = e.target.closest('[data-ses-page]');
      if (pageBtn) {
        const dir = pageBtn.getAttribute('data-ses-page');
        if (dir === 'prev') sessionsPage = Math.max(1, sessionsPage - 1);
        else if (dir === 'next') sessionsPage = sessionsPage + 1;
        refreshSessionsRegionOnly();
        return;
      }

      const progBtn = e.target.closest('[data-prog-step]');
      if (progBtn) {
        const raw = progBtn.getAttribute('data-prog-step');
        const parts = raw.split('|');
        pendingFocusSelector = '[data-prog-step="' + raw + '"]';
        StageCraft.Store.adjustSceneStageProgress(parts[0], parts[1], Number(parts[2]));
        return;
      }

      const actBtn = e.target.closest('[data-read-act]');
      if (actBtn) {
        const act = actBtn.getAttribute('data-read-act');
        if (act === 'add-char') StageCraft.App.openCastDialog(null);
        else if (act === 'import-nuudle') StageCraft.App.openNuudleImportDialog();
        else if (act === 'print') window.print();
        else if (act === 'reset-overrides') {
          StageCraft.Store.resetSceneTargetOverrides();
          StageCraft.Store.toast('Cleared per-scene rehearsal goal overrides.', 'info');
        } else if (act === 'toggle-sessions-all') {
          sessionsShowAll = !sessionsShowAll;
          sessionsPage = 1;
          refreshSessionsRegionOnly();
        } else if (act === 'toggle-all-sections') {
          const expand = !areAllSectionsOpen();
          SECTION_IDS.forEach(function (id) {
            collapsedSections[id] = !expand;
            const det = container.querySelector('#reading-sec-' + id);
            if (det) det.open = expand;
          });
          updateToggleAllButton();
        } else if (act === 'auto-suggest') {
          StageCraft.App.openAutoSuggestDialog();
        } else if (act === 'show-past-dates') {
          showPastDates = true;
          pendingFocusSelector = '#reading-show-past-dates';
          render(StageCraft.Store.getState());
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
        const key = cycleCell.getAttribute('data-cycle-avail');
        pendingFocusSelector = '[data-cycle-avail="' + key + '"]';
        const parts = key.split('|');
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

    container.addEventListener('input', function (e) {
      if (e.target.id === 'sessions-search-input') {
        sessionsSearch = e.target.value || '';
        sessionsPage = 1;
        refreshSessionsRegionOnly();
      }
    });

    container.addEventListener('change', function (e) {
      if (e.target.id === 'reading-show-past-dates') {
        showPastDates = !!e.target.checked;
        pendingFocusSelector = '#reading-show-past-dates';
        render(StageCraft.Store.getState());
        return;
      }
      if (e.target.id === 'reading-month-filter') {
        selectedMonth = e.target.value || 'all';
        render(StageCraft.Store.getState());
        return;
      }
      if (e.target.id === 'sessions-type-filter') {
        sessionsType = e.target.value || 'all';
        sessionsPage = 1;
        refreshSessionsRegionOnly();
        return;
      }
      if (e.target.id === 'sessions-month-filter') {
        sessionsMonth = e.target.value || 'all';
        sessionsPage = 1;
        refreshSessionsRegionOnly();
        return;
      }
      if (e.target.id === 'sessions-status-filter') {
        sessionsStatus = e.target.value || 'all';
        sessionsPage = 1;
        refreshSessionsRegionOnly();
        return;
      }
      const defInp = e.target.closest('[data-default-target]');
      if (defInp) {
        const stageId = defInp.getAttribute('data-default-target');
        pendingFocusSelector = '[data-default-target="' + stageId + '"]';
        StageCraft.Store.setDefaultRehearsalTarget(stageId, defInp.value);
        return;
      }
      const scnInp = e.target.closest('[data-scene-target]');
      if (scnInp) {
        const raw = scnInp.getAttribute('data-scene-target');
        const parts = raw.split('|');
        pendingFocusSelector = '[data-scene-target="' + raw + '"]';
        StageCraft.Store.setSceneRehearsalTarget(parts[0], parts[1], scnInp.value);
        return;
      }
      const multInp = e.target.closest('[data-default-mult]');
      if (multInp) {
        const stageId = multInp.getAttribute('data-default-mult');
        pendingFocusSelector = '[data-default-mult="' + stageId + '"]';
        StageCraft.Store.setDefaultDurationMultiplier(stageId, multInp.value);
        return;
      }
      const durInp = e.target.closest('[data-scene-duration]');
      if (durInp) {
        const raw = durInp.getAttribute('data-scene-duration');
        const parts = raw.split('|');
        pendingFocusSelector = '[data-scene-duration="' + raw + '"]';
        StageCraft.Store.setSceneStageDuration(parts[0], parts[1], durInp.value);
        return;
      }
      const doneChk = e.target.closest('[data-toggle-ses-done]');
      if (doneChk) {
        const raw = doneChk.getAttribute('data-toggle-ses-done');
        const parts = raw.split('|');
        pendingFocusSelector = '[data-toggle-ses-done="' + raw + '"]';
        StageCraft.Store.toggleSessionSceneCompleted(parts[0], parts[1]);
        return;
      }
      const sesTypeSel = e.target.closest('[data-ses-type]');
      if (sesTypeSel) {
        const sesId = sesTypeSel.getAttribute('data-ses-type');
        pendingFocusSelector = '[data-ses-type="' + sesId + '"]';
        StageCraft.Store.updateReadingSession(sesId, { type: sesTypeSel.value });
        return;
      }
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
        if (d) {
          if (isPastDate(d, getTodayIso()) && !showPastDates) {
            showPastDates = true;
          }
          StageCraft.Store.addAvailabilityDate(d, t, l);
        }
      } else if (e.target.id === 'form-new-session') {
        const dateId = container.querySelector('#ses-date-select').value;
        const typeEl = container.querySelector('#ses-type-select');
        const sesType = typeEl ? typeEl.value : 'table_read';
        const title = container.querySelector('#ses-title-input').value;
        if (dateId) StageCraft.Store.addReadingSession(dateId, title, [], sesType);
      }
    });

    if (global.addEventListener) {
      global.addEventListener('resize', StageCraft.debounce(function () {
        const st = StageCraft.Store.getState();
        if (!st || !st.ui || st.ui.activeTab !== 'reading') return;
        const nextSize = getSessionsPageSize();
        if (nextSize !== lastSessionsPageSize) {
          refreshSessionsRegionOnly();
        }
      }, 150));
    }
  }

  StageCraft.ReadingUI = {
    init: function (el) {
      container = el;
      bindEvents();
    },
    render: render
  };
})(window);
