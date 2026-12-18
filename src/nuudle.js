(function (global) {
  'use strict';

  const StageCraft = (global.StageCraft = global.StageCraft || {});

  function detectDelimiter(text) {
    const lines = String(text || '').split(/\r\n|\n|\r/);
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].trim();
      if (!line) continue;
      if (line.indexOf(',') !== -1) return ',';
      if (line.indexOf(';') !== -1) return ';';
      return ',';
    }
    return ',';
  }

  function parseCsvRows(rawText) {
    let text = String(rawText || '');
    if (text.charCodeAt(0) === 0xfeff) {
      text = text.slice(1);
    }
    const delimiter = detectDelimiter(text);
    const rows = [];
    let row = [];
    let cell = '';
    let inQuotes = false;

    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (inQuotes) {
        if (ch === '"') {
          if (text[i + 1] === '"') {
            cell += '"';
            i++;
          } else {
            inQuotes = false;
          }
        } else {
          cell += ch;
        }
      } else if (ch === '"') {
        inQuotes = true;
      } else if (ch === delimiter) {
        row.push(cell);
        cell = '';
      } else if (ch === '\r') {
        if (text[i + 1] === '\n') i++;
        row.push(cell);
        rows.push(row);
        row = [];
        cell = '';
      } else if (ch === '\n') {
        row.push(cell);
        rows.push(row);
        row = [];
        cell = '';
      } else {
        cell += ch;
      }
    }

    if (cell.length > 0 || row.length > 0) {
      row.push(cell);
      rows.push(row);
    }

    while (rows.length > 0 && rows[rows.length - 1].every(function (c) { return String(c || '').trim() === ''; })) {
      rows.pop();
    }
    return rows;
  }

  function formatTimePart(tok) {
    const m = String(tok || '').trim().match(/^(\d{1,2})(?:[:hH.](\d{2}))?[hH]?$/);
    if (!m) return null;
    const hh = Number(m[1]);
    const mm = m[2] != null ? Number(m[2]) : 0;
    if (hh < 0 || hh > 24 || mm < 0 || mm > 59) return null;
    return String(hh).padStart(2, '0') + ':' + String(mm).padStart(2, '0');
  }

  function normalizeTime(raw) {
    const trimmed = String(raw || '').trim();
    if (!trimmed) return '';
    const rangeParts = trimmed.split(/\s*[-–—]\s*/);
    if (rangeParts.length === 2) {
      const start = formatTimePart(rangeParts[0]);
      const end = formatTimePart(rangeParts[1]);
      if (start && end) return start + '-' + end;
    }
    const single = formatTimePart(trimmed);
    if (single) return single;
    return trimmed;
  }

  function parseTimeToMinutes(tok) {
    const formatted = formatTimePart(tok);
    if (!formatted) return null;
    const parts = formatted.split(':');
    if (parts.length !== 2) return null;
    return Number(parts[0]) * 60 + Number(parts[1]);
  }

  function getSlotDurationMin(timeStr, defaultMin) {
    const fallback = Number(defaultMin) > 0 ? Number(defaultMin) : 120;
    const trimmed = String(timeStr || '').trim();
    if (!trimmed) return fallback;
    const rangeParts = trimmed.split(/\s*[-–—]\s*/);
    if (rangeParts.length === 2) {
      const start = parseTimeToMinutes(rangeParts[0]);
      const end = parseTimeToMinutes(rangeParts[1]);
      if (start != null && end != null && end > start) {
        return end - start;
      }
    }
    return fallback;
  }

  function dateSlotKey(date, time) {
    return String(date || '').trim() + '|' + normalizeTime(time || '').toLowerCase();
  }

  function compareDates(a, b) {
    const da = String((a && a.date) || '');
    const db = String((b && b.date) || '');
    if (da !== db) return da.localeCompare(db);
    const ta = normalizeTime((a && a.time) || '');
    const tb = normalizeTime((b && b.time) || '');
    return ta.localeCompare(tb);
  }

  const ANSWER_MAP = {
    yes: 'available',
    y: 'available',
    ja: 'available',
    oui: 'available',
    available: 'available',
    '1': 'available',
    'under reserve': 'maybe',
    ifneedbe: 'maybe',
    'if need be': 'maybe',
    maybe: 'maybe',
    'unter vorbehalt': 'maybe',
    vorbehalt: 'maybe',
    'sous réserve': 'maybe',
    'sous reserve': 'maybe',
    'si nécessaire': 'maybe',
    'si necessaire': 'maybe',
    no: 'unavailable',
    n: 'unavailable',
    nein: 'unavailable',
    non: 'unavailable',
    unavailable: 'unavailable',
    '0': 'unavailable',
    unknown: 'unknown',
    '': 'unknown',
    '?': 'unknown',
    '-': 'unknown',
    unbekannt: 'unknown',
    inconnu: 'unknown'
  };

  function normalizeAnswer(raw, warnings, contextLabel) {
    const trimmed = String(raw == null ? '' : raw).trim();
    const key = trimmed.toLowerCase();
    if (Object.prototype.hasOwnProperty.call(ANSWER_MAP, key)) {
      return ANSWER_MAP[key];
    }
    if (warnings) {
      warnings.push(
        (contextLabel ? contextLabel + ': ' : '') +
        'Unrecognized answer "' + trimmed + '" treated as Unknown.'
      );
    }
    return 'unknown';
  }

  function isKnownAnswerToken(raw) {
    const key = String(raw == null ? '' : raw).trim().toLowerCase();
    return key !== '' && Object.prototype.hasOwnProperty.call(ANSWER_MAP, key);
  }

  function isIsoDate(val) {
    return /^\d{4}-\d{2}-\d{2}$/.test(String(val || '').trim());
  }

  function isSummaryRow(row, dateCols) {
    const name = String(row[0] || '').trim().toLowerCase();
    if (!name) return true;
    if (name === 'sum' || name === 'summe' || name === 'total' || name === 'anzahl' || name === 'count') {
      const allNumeric = dateCols.every(function (col) {
        const v = String(row[col.colIndex] || '').trim();
        return v === '' || /^\d+$/.test(v);
      });
      if (allNumeric) return true;
    }
    return false;
  }

  function parseNuudleCsv(text, filename) {
    const rows = parseCsvRows(text);
    const label = filename || 'Nuudle CSV';
    if (rows.length < 2) {
      throw new Error('"' + label + '" does not have enough rows for a Nuudle poll export.');
    }

    const row0 = rows[0] || [];
    const row1 = rows[1] || [];
    const warnings = [];

    // Determine whether row 1 is a Time header row
    const row1Col0 = String(row1[0] || '').trim().toLowerCase();
    const timeHeaderTokens = { '': true, time: true, times: true, uhrzeit: true, zeit: true, heure: true, horaires: true };
    const maxCols = Math.max(row0.length, row1.length);

    let row1HasAnswerToken = false;
    let row1HasNonAnswerValue = false;
    for (let c = 1; c < maxCols; c++) {
      const v0 = String(row0[c] || '').trim();
      const v1 = String(row1[c] || '').trim();
      if (!isIsoDate(v0) && !v1) continue;
      if (v1) {
        if (isKnownAnswerToken(v1)) row1HasAnswerToken = true;
        else row1HasNonAnswerValue = true;
      }
    }

    const hasTimeRow =
      Object.prototype.hasOwnProperty.call(timeHeaderTokens, row1Col0) ||
      (row1HasNonAnswerValue && !row1HasAnswerToken);

    const participantStartRow = hasTimeRow ? 2 : 1;

    // Build date/time columns (carrying forward date if Nuudle/Framadate splits multi-slots on same day)
    const columns = [];
    const seenKeys = {};
    let lastDate = '';

    for (let c = 1; c < maxCols; c++) {
      const rawDate = String(row0[c] || '').trim();
      const rawTime = hasTimeRow ? String(row1[c] || '').trim() : '';

      if (!rawDate && !rawTime) {
        continue;
      }

      let colDate = '';
      if (isIsoDate(rawDate)) {
        colDate = rawDate;
        lastDate = rawDate;
      } else if (!rawDate && rawTime && lastDate) {
        colDate = lastDate;
      } else if (rawDate) {
        warnings.push(label + ': Skipped column ' + (c + 1) + ' ("' + rawDate + '") because it is not in YYYY-MM-DD format.');
        continue;
      } else {
        continue;
      }

      const normTime = normalizeTime(rawTime);
      const key = dateSlotKey(colDate, normTime);
      if (seenKeys[key]) {
        warnings.push(label + ': Duplicate date/time column ' + colDate + (normTime ? ' ' + normTime : '') + ' merged.');
      }
      seenKeys[key] = true;

      columns.push({
        colIndex: c,
        key: key,
        date: colDate,
        time: normTime,
        rawTime: rawTime
      });
    }

    if (columns.length === 0) {
      throw new Error('"' + label + '" contains no valid YYYY-MM-DD rehearsal date columns.');
    }

    // Parse participant rows
    const participants = [];
    const byKey = {};

    for (let r = participantStartRow; r < rows.length; r++) {
      const row = rows[r];
      if (!row || row.every(function (cell) { return String(cell || '').trim() === ''; })) {
        continue;
      }
      if (isSummaryRow(row, columns)) {
        continue;
      }
      const csvName = String(row[0] || '').trim();
      if (!csvName) continue;

      const pKey = csvName.toLowerCase();
      let entry = byKey[pKey];
      if (!entry) {
        entry = {
          key: pKey,
          csvName: csvName,
          answers: {},
          sourceFiles: [label]
        };
        byKey[pKey] = entry;
        participants.push(entry);
      }

      for (let i = 0; i < columns.length; i++) {
        const col = columns[i];
        const rawVal = row[col.colIndex];
        const ans = normalizeAnswer(rawVal, warnings, label + ' (' + csvName + ' @ ' + col.date + ')');
        if (!Object.prototype.hasOwnProperty.call(entry.answers, col.key) || String(rawVal || '').trim() !== '') {
          entry.answers[col.key] = ans;
        }
      }
    }

    if (participants.length === 0) {
      warnings.push(label + ': No participant rows were found in this CSV.');
    }

    // Deduplicate columns metadata list while keeping all column indices mapped above
    const uniqueDates = [];
    const dateMap = {};
    columns.forEach(function (col) {
      if (!dateMap[col.key]) {
        const dObj = { key: col.key, date: col.date, time: col.time, rawTime: col.rawTime };
        dateMap[col.key] = dObj;
        uniqueDates.push(dObj);
      }
    });

    return {
      filename: label,
      dates: uniqueDates,
      participants: participants,
      warnings: warnings
    };
  }

  function mergeBatches(parsedFiles) {
    const files = Array.isArray(parsedFiles) ? parsedFiles : [];
    const datesMap = {};
    const dates = [];
    const partMap = {};
    const participants = [];
    const warnings = [];

    files.forEach(function (pf) {
      if (!pf) return;
      (pf.warnings || []).forEach(function (w) {
        warnings.push(w);
      });

      (pf.dates || []).forEach(function (d) {
        if (!datesMap[d.key]) {
          const copy = { key: d.key, date: d.date, time: d.time, rawTime: d.rawTime };
          datesMap[d.key] = copy;
          dates.push(copy);
        }
      });

      (pf.participants || []).forEach(function (p) {
        let target = partMap[p.key];
        if (!target) {
          target = {
            key: p.key,
            csvName: p.csvName,
            answers: {},
            sourceFiles: []
          };
          partMap[p.key] = target;
          participants.push(target);
        }
        if (target.sourceFiles.indexOf(pf.filename) === -1) {
          target.sourceFiles.push(pf.filename);
        }
        Object.keys(p.answers || {}).forEach(function (slotKey) {
          target.answers[slotKey] = p.answers[slotKey];
        });
      });
    });

    dates.sort(compareDates);

    participants.forEach(function (p) {
      const counts = { available: 0, maybe: 0, unavailable: 0, unknown: 0, total: dates.length };
      dates.forEach(function (d) {
        const st = Object.prototype.hasOwnProperty.call(p.answers, d.key) ? p.answers[d.key] : 'unknown';
        if (Object.prototype.hasOwnProperty.call(counts, st)) counts[st]++;
        else counts.unknown++;
      });
      p.counts = counts;
    });

    return {
      files: files,
      dates: dates,
      participants: participants,
      warnings: warnings
    };
  }

  function firstToken(str) {
    const parts = String(str || '').trim().toLowerCase().split(/\s+/);
    return parts[0] || '';
  }

  function suggestActorMatches(participants, existingActors) {
    const actors = Array.isArray(existingActors) ? existingActors : [];
    const suggestions = {};
    const pendingFirstName = [];

    (participants || []).forEach(function (p) {
      const pLower = String(p.csvName || '').trim().toLowerCase();

      // 1. Exact case-insensitive match on actor.name
      const exact = actors.find(function (a) {
        return String(a.name || '').trim().toLowerCase() === pLower;
      });
      if (exact) {
        suggestions[p.key] = {
          action: 'match',
          actorId: exact.id,
          newActorName: p.csvName,
          matchType: 'exact'
        };
        return;
      }

      // 2. Exact case-insensitive match on actor.aliases
      const aliasMatch = actors.find(function (a) {
        return Array.isArray(a.aliases) && a.aliases.some(function (al) {
          return String(al || '').trim().toLowerCase() === pLower;
        });
      });
      if (aliasMatch) {
        suggestions[p.key] = {
          action: 'match',
          actorId: aliasMatch.id,
          newActorName: p.csvName,
          matchType: 'alias'
        };
        return;
      }

      pendingFirstName.push(p);
    });

    // 3. Unambiguous whitespace-delimited first-token match
    const claimedActorIds = {};
    Object.keys(suggestions).forEach(function (k) {
      if (suggestions[k].actorId) claimedActorIds[suggestions[k].actorId] = true;
    });

    const candidatesByActorId = {};
    const candidateActorForParticipant = {};

    pendingFirstName.forEach(function (p) {
      const pFirst = firstToken(p.csvName);
      if (!pFirst) return;
      const matches = actors.filter(function (a) {
        return !claimedActorIds[a.id] && firstToken(a.name) === pFirst;
      });
      if (matches.length === 1) {
        const actor = matches[0];
        candidateActorForParticipant[p.key] = actor;
        candidatesByActorId[actor.id] = candidatesByActorId[actor.id] || [];
        candidatesByActorId[actor.id].push(p.key);
      }
    });

    pendingFirstName.forEach(function (p) {
      const actor = candidateActorForParticipant[p.key];
      if (actor && candidatesByActorId[actor.id] && candidatesByActorId[actor.id].length === 1) {
        suggestions[p.key] = {
          action: 'match',
          actorId: actor.id,
          newActorName: p.csvName,
          matchType: 'first-name'
        };
      } else {
        suggestions[p.key] = {
          action: 'create',
          actorId: '',
          newActorName: p.csvName,
          matchType: 'new'
        };
      }
    });

    return suggestions;
  }

  StageCraft.Nuudle = {
    parseCsvRows: parseCsvRows,
    normalizeTime: normalizeTime,
    getSlotDurationMin: getSlotDurationMin,
    dateSlotKey: dateSlotKey,
    compareDates: compareDates,
    normalizeAnswer: normalizeAnswer,
    parseNuudleCsv: parseNuudleCsv,
    mergeBatches: mergeBatches,
    suggestActorMatches: suggestActorMatches
  };
})(window);
