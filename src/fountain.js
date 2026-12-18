(function (global) {
  'use strict';

  const StageCraft = (global.StageCraft = global.StageCraft || {});

  function hash8(str) {
    let h = 0x811c9dc5;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
    return (h >>> 0).toString(16).padStart(8, '0');
  }

  function normalizeCharacterKey(rawHeader) {
    let s = String(rawHeader || '').trim();
    if (s.startsWith('@')) s = s.slice(1).trim();
    if (s.endsWith('^')) s = s.slice(0, -1).trim();
    // Strip character extensions such as (V.O.), (O.S.), (CONT'D)
    s = s.replace(/\s*\([^)]*\)\s*/g, ' ').trim();
    return s.toUpperCase();
  }

  function normalizeHeading(text) {
    return String(text || '')
      .replace(/\s*#[^#]+#\s*$/, '')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase();
  }

  function toTitleCaseName(charKey) {
    return String(charKey || '')
      .trim()
      .toLowerCase()
      .replace(/(^|[\s\-'’])([a-z])/g, function (_, sep, ch) {
        return sep + ch.toUpperCase();
      });
  }

  function formatInlineMarkdown(text) {
    let html = StageCraft.escapeHtml(text || '');
    // Inline Fountain notes [[...]]
    html = html.replace(/\[\[([\s\S]*?)\]\]/g, '<span class="fountain-inline-note">[[$1]]</span>');
    // Bold + Italic ***text***
    html = html.replace(/\*\*\*(.+?)\*\*\*/g, '<strong><em>$1</em></strong>');
    // Bold **text**
    html = html.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
    // Italic *text*
    html = html.replace(/(^|[^*])\*([^*\n]+?)\*(?!\*)/g, '$1<em>$2</em>');
    // Underline _text_
    html = html.replace(/(^|[^_])_([^_\n]+?)_(?!_)/g, '$1<u>$2</u>');
    // Line breaks
    html = html.replace(/\n/g, '<br>');
    return html;
  }

  function parseTitlePage(lines) {
    const titlePage = {};
    let idx = 0;
    // Skip leading blank lines
    while (idx < lines.length && lines[idx].trim() === '') idx++;

    // Title page exists only if first non-blank line matches Key: value (or Key:)
    if (idx >= lines.length || !/^[A-Za-z][A-Za-z0-9 _-]{0,30}:\s*.*$/.test(lines[idx])) {
      return { titlePage: titlePage, bodyStartIndex: 0 };
    }

    let currentKey = null;
    while (idx < lines.length) {
      const line = lines[idx];
      if (line.trim() === '') {
        idx++;
        break;
      }
      const keyMatch = line.match(/^([A-Za-z][A-Za-z0-9 _-]{0,30}):\s*(.*)$/);
      if (keyMatch && !/^\s/.test(line)) {
        currentKey = keyMatch[1].trim().toLowerCase();
        const val = keyMatch[2].trim();
        titlePage[currentKey] = val ? [val] : [];
      } else if (currentKey && (/^\s{2,}|\t/.test(line) || line.trim())) {
        titlePage[currentKey].push(line.trim());
      }
      idx++;
    }

    const flat = {};
    Object.keys(titlePage).forEach(function (k) {
      flat[k] = titlePage[k].join('\n').trim();
    });
    return { titlePage: flat, bodyStartIndex: idx };
  }

  function isSceneHeadingLine(line, prevBlank) {
    if (!prevBlank) return false;
    const t = line.trim();
    if (!t) return false;
    if (/^\.[^.]/.test(t)) return true;
    return /^(INT|EXT|EST|INT\.\/EXT|INT\/EXT|I\/E)([\.\s\/]|$)/i.test(t);
  }

  function isTransitionLine(line, prevBlank, nextBlank) {
    const t = line.trim();
    if (!t) return false;
    if (t.startsWith('>') && !t.endsWith('<')) return true;
    if (prevBlank && nextBlank && /^[^a-z]*TO:$/.test(t) && /[A-Z]/.test(t)) return true;
    return false;
  }

  function isCharacterCueLine(line, prevBlank, nextLine) {
    if (!prevBlank) return false;
    if (!nextLine || nextLine.trim() === '') return false;
    const t = line.trim();
    if (!t) return false;
    if (t.startsWith('@')) return true;
    if (/^[.!>=#~]/.test(t)) return false;
    if (/^[^a-z]*TO:$/.test(t)) return false;
    // Standard Fountain uppercase cue: has at least one uppercase letter and zero lowercase letters
    return /[A-Z]/.test(t) && !/[a-z]/.test(t);
  }

  function parse(rawText) {
    const normalized = String(rawText || '').replace(/\r\n?/g, '\n');
    // Strip Fountain boneyard /* ... */
    const withoutBoneyard = normalized.replace(/\/\*[\s\S]*?\*\//g, '');
    const allLines = withoutBoneyard.split('\n');

    const tpRes = parseTitlePage(allLines);
    const lines = allLines.slice(tpRes.bodyStartIndex);

    const elements = [];
    const seenOcc = {};
    const charSet = {};
    const characters = [];

    function pushElement(elObj) {
      const key = elObj.type + ':' + (elObj.rawText || elObj.text || elObj.characterKey || '').trim().slice(0, 120);
      seenOcc[key] = (seenOcc[key] || 0) + 1;
      elObj.id = 'sc_' + elObj.type + '_' + hash8(key) + '_' + seenOcc[key];
      elObj.index = elements.length;
      elements.push(elObj);
    }

    let i = 0;
    while (i < lines.length) {
      const line = lines[i];
      const trimmed = line.trim();
      const prevBlank = i === 0 || lines[i - 1].trim() === '';
      const nextBlank = i === lines.length - 1 || lines[i + 1].trim() === '';

      if (trimmed === '') {
        i++;
        continue;
      }

      // Page break ===
      if (/^={3,}$/.test(trimmed)) {
        pushElement({ type: 'page_break', text: '---', rawText: trimmed });
        i++;
        continue;
      }

      // Section # .. ######
      const secMatch = trimmed.match(/^(#{1,6})\s*(.+)$/);
      if (secMatch) {
        pushElement({
          type: 'section',
          depth: secMatch[1].length,
          text: secMatch[2].trim(),
          rawText: trimmed
        });
        i++;
        continue;
      }

      // Synopsis = ...
      if (trimmed.startsWith('=')) {
        pushElement({
          type: 'synopsis',
          text: trimmed.slice(1).trim(),
          rawText: trimmed
        });
        i++;
        continue;
      }

      // Standalone note [[ ... ]]
      if (/^\[\[[\s\S]*\]\]$/.test(trimmed)) {
        pushElement({
          type: 'note',
          text: trimmed.slice(2, -2).trim(),
          rawText: trimmed
        });
        i++;
        continue;
      }

      // Centered action > ... <
      if (trimmed.startsWith('>') && trimmed.endsWith('<') && trimmed.length > 2) {
        const cText = trimmed.slice(1, -1).trim();
        pushElement({
          type: 'action',
          centered: true,
          text: cText,
          rawText: cText,
          cuePreview: cText
        });
        i++;
        continue;
      }

      // Scene Heading
      if (isSceneHeadingLine(line, prevBlank)) {
        const headingText = trimmed.startsWith('.') ? trimmed.slice(1).trim() : trimmed;
        pushElement({
          type: 'scene_heading',
          text: headingText,
          rawText: headingText
        });
        i++;
        continue;
      }

      // Transition
      if (isTransitionLine(line, prevBlank, nextBlank)) {
        const transText = trimmed.startsWith('>') ? trimmed.slice(1).trim() : trimmed;
        pushElement({
          type: 'transition',
          text: transText,
          rawText: transText
        });
        i++;
        continue;
      }

      // Dialogue Block
      if (isCharacterCueLine(line, prevBlank, lines[i + 1])) {
        let header = trimmed;
        let dual = false;
        if (header.startsWith('@')) header = header.slice(1).trim();
        if (header.endsWith('^')) {
          dual = true;
          header = header.slice(0, -1).trim();
        }
        const characterKey = normalizeCharacterKey(header);
        if (characterKey && !charSet[characterKey]) {
          charSet[characterKey] = true;
          characters.push(characterKey);
        }

        const parts = [];
        const spokenTexts = [];
        i++;
        while (i < lines.length) {
          const dLine = lines[i];
          const dTrim = dLine.trim();
          // Double-space blank line keeps dialogue going, normal blank line ends block
          if (dTrim === '') {
            if (dLine === '  ' && i + 1 < lines.length && lines[i + 1].trim() !== '') {
              parts.push({ kind: 'dialogue', text: '' });
              i++;
              continue;
            }
            break;
          }
          if (/^\([^)]*\)$/.test(dTrim)) {
            parts.push({ kind: 'parenthetical', text: dTrim });
          } else if (dTrim.startsWith('~')) {
            const lyricText = dTrim.slice(1).trim();
            parts.push({ kind: 'lyric', text: lyricText });
            spokenTexts.push(lyricText);
          } else {
            parts.push({ kind: 'dialogue', text: dTrim });
            spokenTexts.push(dTrim);
          }
          i++;
        }

        const fullDialogue = spokenTexts.join(' ');
        const previewBody = fullDialogue || (parts[0] ? parts[0].text : '');
        const shortPreview = previewBody.length > 84 ? previewBody.slice(0, 81) + '…' : previewBody;

        pushElement({
          type: 'dialogue_block',
          characterHeader: header,
          characterKey: characterKey,
          dual: dual,
          parts: parts,
          text: fullDialogue,
          rawText: header + ': ' + previewBody,
          cuePreview: characterKey + ': "' + shortPreview.replace(/\*\*|\*|_/g, '') + '"'
        });
        continue;
      }

      // Action paragraph (group contiguous action lines)
      const actionLines = [];
      while (i < lines.length) {
        const aLine = lines[i];
        const aTrim = aLine.trim();
        if (aTrim === '') break;
        if (actionLines.length > 0) {
          if (/^={3,}$/.test(aTrim) || /^#{1,6}\s/.test(aTrim) || aTrim.startsWith('=')) break;
        }
        const cleaned = aTrim.startsWith('!') ? aTrim.slice(1).trim() : aTrim;
        actionLines.push(cleaned);
        i++;
      }
      const actionText = actionLines.join('\n');
      const flatAction = actionLines.join(' ').replace(/\*\*|\*|_/g, '');
      pushElement({
        type: 'action',
        centered: false,
        text: actionText,
        rawText: actionText,
        cuePreview: flatAction.length > 88 ? flatAction.slice(0, 85) + '…' : flatAction
      });
    }

    const cueableElements = elements.filter(function (el) {
      return el.type === 'dialogue_block' || el.type === 'action';
    });

    // Extract scenes from INT./EXT. (and forced) scene_heading elements
    const scenes = [];
    const sceneByNorm = {};
    let currentScene = null;
    elements.forEach(function (el) {
      if (el.type === 'scene_heading') {
        const norm = normalizeHeading(el.text);
        if (norm) {
          if (sceneByNorm[norm]) {
            currentScene = sceneByNorm[norm];
          } else {
            currentScene = {
              heading: el.text,
              normalizedHeading: norm,
              scriptElementId: el.id,
              characterKeys: [],
              _charSet: {},
              firstCueId: '',
              firstCuePreview: ''
            };
            sceneByNorm[norm] = currentScene;
            scenes.push(currentScene);
          }
        }
      } else if (currentScene) {
        if (el.type === 'dialogue_block' && el.characterKey && !currentScene._charSet[el.characterKey]) {
          currentScene._charSet[el.characterKey] = true;
          currentScene.characterKeys.push(el.characterKey);
        }
        if (!currentScene.firstCueId && (el.type === 'dialogue_block' || el.type === 'action')) {
          currentScene.firstCueId = el.id;
          currentScene.firstCuePreview = el.cuePreview || el.rawText || '';
        }
      }
    });
    scenes.forEach(function (s) {
      delete s._charSet;
    });

    return {
      titlePage: tpRes.titlePage,
      elements: elements,
      characters: characters,
      scenes: scenes,
      cueableElements: cueableElements
    };
  }

  function getCharacterColor(charKey, project) {
    const key = String(charKey || '').trim().toUpperCase();
    if (!key) return StageCraft.CHARACTER_COLORS[0];
    if (project && Array.isArray(project.characters)) {
      const match = project.characters.find(function (c) {
        return String(c.name || '').trim().toUpperCase() === key;
      });
      if (match && match.color) return match.color;
    }
    let sum = 0;
    for (let i = 0; i < key.length; i++) sum += key.charCodeAt(i) * (i + 1);
    return StageCraft.CHARACTER_COLORS[sum % StageCraft.CHARACTER_COLORS.length];
  }

  async function extractFromHighlandZip(arrayBuffer) {
    const files = await StageCraft.parseZip(arrayBuffer);
    const paths = Object.keys(files).filter(function (p) {
      return !p.startsWith('__MACOSX') && !/\/assets\//i.test(p);
    });

    // Prefer Highland's standard text.md or .fountain inside the bundle
    let chosen =
      paths.find(function (p) { return /(^|\/)text\.md$/i.test(p); }) ||
      paths.find(function (p) { return /\.fountain$/i.test(p); }) ||
      paths.find(function (p) { return /\.md$/i.test(p) && !/readme/i.test(p); }) ||
      paths.find(function (p) { return /\.txt$/i.test(p); });

    if (!chosen) {
      throw new Error('Could not find a Fountain or Markdown script inside the Highland archive.');
    }
    return files[chosen];
  }

  function renderElementHtml(el, opts) {
    const o = opts || {};
    const highlights = o.highlights || {};
    const hasHighlights = Object.keys(highlights).some(function (k) { return !!highlights[k]; });
    const dimOthers = !!o.dimOthers && hasHighlights;
    const linksByScriptId = o.linksByScriptId || {};
    const links = linksByScriptId[el.id] || [];
    const hasActiveIdx = typeof o.activeIndex === 'number';
    const isActiveCursor = hasActiveIdx && o.activeIndex === el.index;

    const cueBadgesHtml = links.length
      ? '<div class="script-cue-badges">' +
        links.map(function (lnk) {
          const lxPart = lnk.lightCue ? ' • ' + StageCraft.escapeHtml(lnk.lightCue) : '';
          return '<button type="button" class="script-cue-badge" data-jump-cue="' + lnk.sceneId + '|' + lnk.beatIndex + '" title="Open Beat in Blocking">' +
            'Cue: ' + StageCraft.escapeHtml(lnk.sceneTitle) + ' • #' + (lnk.beatIndex + 1) + lxPart +
            '</button>';
        }).join('') +
        '</div>'
      : '';

    const activeAttr = isActiveCursor ? ' data-director-current="1" aria-current="step"' : '';
    const baseAttrs = 'data-script-idx="' + el.index + '" data-script-id="' + el.id + '"' + activeAttr;

    if (el.type === 'page_break') {
      return '<div class="fountain-el fountain-page-break' + (isActiveCursor ? ' is-director-active' : '') + '" ' + baseAttrs + '><span>Page Break</span></div>';
    }

    if (el.type === 'section') {
      const level = Math.min(6, Math.max(1, el.depth || 1));
      return '<div class="fountain-el fountain-section depth-' + level + (isActiveCursor ? ' is-director-active' : '') + (dimOthers ? ' is-dimmed' : '') + '" ' + baseAttrs + '>' +
        formatInlineMarkdown(el.text) +
        '</div>';
    }

    if (el.type === 'synopsis') {
      return '<div class="fountain-el fountain-synopsis' + (isActiveCursor ? ' is-director-active' : '') + (dimOthers ? ' is-dimmed' : '') + '" ' + baseAttrs + '>' +
        formatInlineMarkdown(el.text) +
        '</div>';
    }

    if (el.type === 'note') {
      return '<div class="fountain-el fountain-note' + (isActiveCursor ? ' is-director-active' : '') + (dimOthers ? ' is-dimmed' : '') + '" ' + baseAttrs + '>Note: ' +
        formatInlineMarkdown(el.text) +
        '</div>';
    }

    if (el.type === 'scene_heading') {
      return '<div class="fountain-el fountain-scene-heading' + (isActiveCursor ? ' is-director-active' : '') + '" ' + baseAttrs + '>' +
        formatInlineMarkdown(el.text) +
        cueBadgesHtml +
        '</div>';
    }

    if (el.type === 'transition') {
      return '<div class="fountain-el fountain-transition' + (isActiveCursor ? ' is-director-active' : '') + (dimOthers ? ' is-dimmed' : '') + '" ' + baseAttrs + '>' +
        formatInlineMarkdown(el.text) +
        '</div>';
    }

    if (el.type === 'dialogue_block') {
      const isHl = !!highlights[el.characterKey];
      const isHiddenLine = !!o.hideHighlightedLines && isHl && hasActiveIdx && el.index >= o.activeIndex;
      const isPeeked = isHiddenLine && !!(o.peekedIndices && o.peekedIndices[el.index]);
      const shouldMask = isHiddenLine && !isPeeked;
      const color = getCharacterColor(el.characterKey, o.project);
      const cls = [
        'fountain-el',
        'fountain-dialogue',
        el.dual ? 'is-dual' : '',
        isHl ? 'is-highlighted' : '',
        shouldMask ? 'is-line-hidden' : '',
        isPeeked ? 'is-line-peeked' : '',
        (!isHl && dimOthers) ? 'is-dimmed' : '',
        isActiveCursor ? 'is-director-active' : ''
      ].filter(Boolean).join(' ');

      const styleAttr = isHl
        ? ' style="--hl-color:' + color + '; border-left-color:' + color + ';"'
        : '';

      const partsHtml = (el.parts || []).map(function (p) {
        if (p.kind === 'parenthetical') {
          return '<div class="fountain-paren">' + formatInlineMarkdown(p.text) + '</div>';
        }
        if (p.kind === 'lyric') {
          return '<div class="fountain-lyric">' + formatInlineMarkdown(p.text) + '</div>';
        }
        return '<div class="fountain-speech">' + formatInlineMarkdown(p.text) + '</div>';
      }).join('');

      let bodyHtml = '<div class="fountain-dialogue-body">' + partsHtml + '</div>';
      if (shouldMask) {
        bodyHtml = [
          '<div class="fountain-dialogue-body is-masked">',
          '  <div class="fountain-hidden-mask">',
          '    <span class="fountain-hidden-label">Line hidden &bull; step past to reveal</span>',
          '    <button type="button" class="btn-tiny fountain-peek-btn" data-scr-peek="' + el.index + '">Peek</button>',
          '  </div>',
          '  <div class="fountain-hidden-content" hidden>' + partsHtml + '</div>',
          '</div>'
        ].join('');
      } else if (isPeeked) {
        bodyHtml = [
          '<div class="fountain-dialogue-body">',
          partsHtml,
          '  <div class="fountain-peek-bar"><button type="button" class="btn-tiny fountain-peek-btn" data-scr-peek="' + el.index + '">Hide line</button></div>',
          '</div>'
        ].join('');
      }

      return [
        '<div class="' + cls + '" ' + baseAttrs + styleAttr + '>',
        '  <div class="fountain-char-name" style="color:' + (isHl ? color : 'inherit') + '">',
        '    <span class="char-dot" style="background:' + color + '"></span>',
        '    <span>' + StageCraft.escapeHtml(el.characterHeader) + '</span>',
        '  </div>',
        '  ' + bodyHtml,
        cueBadgesHtml,
        '</div>'
      ].join('');
    }

    // Action
    const actCls = [
      'fountain-el',
      'fountain-action',
      el.centered ? 'is-centered' : '',
      dimOthers ? 'is-dimmed' : '',
      isActiveCursor ? 'is-director-active' : ''
    ].filter(Boolean).join(' ');

    return '<div class="' + actCls + '" ' + baseAttrs + '>' +
      '<div class="fountain-action-text">' + formatInlineMarkdown(el.text) + '</div>' +
      cueBadgesHtml +
      '</div>';
  }

  function renderElementsHtml(elements, opts) {
    const list = Array.isArray(elements) ? elements : [];
    const chunks = [];
    for (let i = 0; i < list.length; i++) {
      const el = list[i];
      const next = list[i + 1];
      if (
        el &&
        next &&
        el.type === 'dialogue_block' &&
        next.type === 'dialogue_block' &&
        next.dual &&
        next.index === el.index + 1
      ) {
        chunks.push(
          '<div class="fountain-dual-pair" data-dual-pair="1">' +
          renderElementHtml(el, opts) +
          renderElementHtml(next, opts) +
          '</div>'
        );
        i++;
      } else {
        chunks.push(renderElementHtml(el, opts));
      }
    }
    return chunks.join('');
  }

  StageCraft.Fountain = {
    parse: parse,
    formatInlineMarkdown: formatInlineMarkdown,
    normalizeCharacterKey: normalizeCharacterKey,
    normalizeHeading: normalizeHeading,
    toTitleCaseName: toTitleCaseName,
    getCharacterColor: getCharacterColor,
    extractFromHighlandZip: extractFromHighlandZip,
    renderElementHtml: renderElementHtml,
    renderElementsHtml: renderElementsHtml
  };
})(window);
