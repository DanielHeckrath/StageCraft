(function (global) {
  'use strict';

  const StageCraft = (global.StageCraft = global.StageCraft || {});
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const SCALE = 100; // 100 SVG units per meter/foot

  function el(tag, attrs, parent) {
    const node = document.createElementNS(SVG_NS, tag);
    if (attrs) {
      const keys = Object.keys(attrs);
      for (let i = 0; i < keys.length; i++) {
        node.setAttribute(keys[i], attrs[keys[i]]);
      }
    }
    if (parent) parent.appendChild(node);
    return node;
  }

  function StageView(containerEl, opts) {
    this.container = containerEl;
    this.opts = opts || {};
    this.svg = el('svg', {
      class: 'stage-svg',
      role: 'img',
      'aria-label': 'Interactive Theater Stage Blocking Canvas'
    });
    this.container.innerHTML = '';
    this.container.appendChild(this.svg);

    this.dragState = null;
    this.lastRenderArgs = null;
    this.charNodes = {};
    this.mobilePropNodes = {};

    this._bindEvents();
  }

  StageView.prototype._clientToStageMeters = function (clientX, clientY) {
    const ctm = this.svg.getScreenCTM();
    if (!ctm) return { x: 0, y: 0 };
    const pt = this.svg.createSVGPoint();
    pt.x = clientX;
    pt.y = clientY;
    const svgPt = pt.matrixTransform(ctm.inverse());
    return { x: svgPt.x / SCALE, y: svgPt.y / SCALE };
  };

  StageView.prototype._bindEvents = function () {
    const self = this;

    this.svg.addEventListener('pointerdown', function (e) {
      const state = StageCraft.Store.getState();
      if (state.ui.readOnly || state.ui.folderReadOnly || self.opts.forceReadOnly || StageCraft.isMobileViewport()) return;
      if (self.opts.isAnimating && self.opts.isAnimating()) return;

      const target = e.target.closest('[data-drag-role]');
      if (!target) {
        if (e.target === self.svg || e.target.closest('[data-stage-bg]')) {
          StageCraft.Store.setSelected(null);
        }
        return;
      }

      e.preventDefault();
      e.stopPropagation();
      const role = target.getAttribute('data-drag-role');
      const id = target.getAttribute('data-item-id');
      const handleKind = target.getAttribute('data-handle-kind') || '';
      const pt = self._clientToStageMeters(e.clientX, e.clientY);

      const scene = StageCraft.Store.getActiveScene();
      const beat = StageCraft.Store.getActiveBeat();
      if (!scene || !beat) return;

      let originItem = null;
      let wpIndex = -1;
      if (role === 'character' || role === 'look-handle') {
        originItem = beat.characters[id] ? Object.assign({}, beat.characters[id]) : null;
        StageCraft.Store.setSelected({ type: 'character', id: id });
      } else if (role === 'waypoint') {
        wpIndex = Number(target.getAttribute('data-wp-index'));
        const wps = beat.characters[id] && beat.characters[id].waypoints;
        originItem = wps && wps[wpIndex] ? Object.assign({}, wps[wpIndex]) : null;
        StageCraft.Store.setSelected({ type: 'character', id: id });
      } else if (role === 'fixed-prop' || role === 'fixed-resize' || role === 'fixed-rotate') {
        const fp = scene.fixedProps.find(function (p) {
          return p.id === id;
        });
        if (!fp || fp.locked) {
          if (fp) StageCraft.Store.setSelected({ type: 'fixedProp', id: id });
          return;
        }
        originItem = Object.assign({}, fp);
        StageCraft.Store.setSelected({ type: 'fixedProp', id: id });
      } else if (role === 'mobile-prop' || role === 'mobile-rotate') {
        originItem = beat.mobileProps && beat.mobileProps[id] ? Object.assign({}, beat.mobileProps[id]) : null;
        StageCraft.Store.setSelected({ type: 'mobileProp', id: id });
      }

      if (!originItem) return;

      StageCraft.Store.beginStageDrag();
      self.dragState = {
        pointerId: e.pointerId,
        role: role,
        id: id,
        wpIndex: wpIndex,
        handleKind: handleKind,
        startPt: pt,
        origin: originItem,
        moved: false
      };

      try {
        self.svg.setPointerCapture(e.pointerId);
      } catch (err) {
        // Ignore
      }
    });

    this.svg.addEventListener('pointermove', function (e) {
      if (!self.dragState) return;
      const ds = self.dragState;
      const pt = self._clientToStageMeters(e.clientX, e.clientY);
      const dx = pt.x - ds.startPt.x;
      const dy = pt.y - ds.startPt.y;
      if (Math.hypot(dx, dy) > 0.02) ds.moved = true;

      if (ds.role === 'character') {
        StageCraft.Store.updateCharacterInBeat(
          ds.id,
          { x: ds.origin.x + dx, y: ds.origin.y + dy },
          true,
          true
        );
      } else if (ds.role === 'waypoint') {
        StageCraft.Store.updateCharacterWaypoint(
          ds.id,
          ds.wpIndex,
          { x: ds.origin.x + dx, y: ds.origin.y + dy },
          true,
          true
        );
      } else if (ds.role === 'look-handle') {
        const angle = StageCraft.vectorToAngle(pt.x - ds.origin.x, pt.y - ds.origin.y);
        StageCraft.Store.updateCharacterInBeat(ds.id, { lookAngle: angle }, true, true);
      } else if (ds.role === 'fixed-prop') {
        StageCraft.Store.updateFixedProp(
          ds.id,
          { x: ds.origin.x + dx, y: ds.origin.y + dy },
          true,
          true
        );
      } else if (ds.role === 'fixed-rotate') {
        const angle = StageCraft.vectorToAngle(pt.x - ds.origin.x, -(pt.y - ds.origin.y));
        // Top handle points at -Y (up), so atan2(dx, -dy) gives clockwise rotation from top!
        StageCraft.Store.updateFixedProp(ds.id, { rotation: angle }, true, true);
      } else if (ds.role === 'fixed-resize') {
        const rad = StageCraft.degToRad(-ds.origin.rotation);
        const cos = Math.cos(rad);
        const sin = Math.sin(rad);
        // Project pointer offset onto local rotated axes
        const relX = pt.x - ds.origin.x;
        const relY = pt.y - ds.origin.y;
        const localX = relX * cos - relY * sin;
        const localY = relX * sin + relY * cos;

        const patch = {};
        if (ds.handleKind === 'e' || ds.handleKind === 'se') {
          patch.width = Math.max(0.4, Math.abs(localX) * 2);
        }
        if (ds.handleKind === 's' || ds.handleKind === 'se') {
          patch.height = Math.max(0.25, Math.abs(localY) * 2);
        }
        StageCraft.Store.updateFixedProp(ds.id, patch, true, true);
      } else if (ds.role === 'mobile-prop') {
        StageCraft.Store.updateMobileProp(
          ds.id,
          { x: ds.origin.x + dx, y: ds.origin.y + dy },
          true,
          true,
          false
        );
      } else if (ds.role === 'mobile-rotate') {
        const angle = StageCraft.vectorToAngle(pt.x - ds.origin.x, -(pt.y - ds.origin.y));
        StageCraft.Store.updateMobileProp(ds.id, { rotation: angle }, true, true, false);
      }

      // Live re-render without pushing extra undo snapshots
      const st = StageCraft.Store.getState();
      self.render(st);
      if (self.opts.onLiveDrag) self.opts.onLiveDrag(st);
    });

    function finishDrag(e) {
      if (!self.dragState) return;
      try {
        self.svg.releasePointerCapture(e.pointerId);
      } catch (err) {
        // Ignore
      }
      const moved = self.dragState.moved;
      self.dragState = null;
      if (moved) {
        // Trigger save & full UI update
        const st = StageCraft.Store.getState();
        StageCraft.Store.saveNow();
        if (self.opts.onDragEnd) self.opts.onDragEnd(st);
      }
    }

    this.svg.addEventListener('pointerup', finishDrag);
    this.svg.addEventListener('pointercancel', finishDrag);
  };

  function buildFixedPropShape(shape, wPx, hPx, color) {
    const g = el('g');
    const hw = wPx / 2;
    const hh = hPx / 2;
    const common = {
      fill: color,
      'fill-opacity': '0.32',
      stroke: color,
      'stroke-width': '3'
    };

    if (shape === 'ellipse') {
      el('ellipse', Object.assign({ cx: 0, cy: 0, rx: hw, ry: hh }, common), g);
    } else if (shape === 'triangle') {
      const pts = '0,' + (-hh) + ' ' + hw + ',' + hh + ' ' + (-hw) + ',' + hh;
      el('polygon', Object.assign({ points: pts, 'stroke-linejoin': 'round' }, common), g);
    } else if (shape === 'lshape') {
      const armW = Math.max(24, wPx * 0.36);
      const armH = Math.max(24, hPx * 0.36);
      const d = [
        'M', -hw, -hh,
        'H', -hw + armW,
        'V', hh - armH,
        'H', hw,
        'V', hh,
        'H', -hw,
        'Z'
      ].join(' ');
      el('path', Object.assign({ d: d, 'stroke-linejoin': 'round' }, common), g);
    } else if (shape === 'arch') {
      const pillarW = Math.max(16, wPx * 0.2);
      const d = [
        'M', -hw, hh,
        'V', -hh + hPx * 0.4,
        'A', hw, hh * 0.85, 0, 0, 1, hw, -hh + hPx * 0.4,
        'V', hh,
        'H', hw - pillarW,
        'V', -hh + hPx * 0.55,
        'A', hw - pillarW, hh * 0.55, 0, 0, 0, -hw + pillarW, -hh + hPx * 0.55,
        'V', hh,
        'Z'
      ].join(' ');
      el('path', Object.assign({ d: d, 'stroke-linejoin': 'round' }, common), g);
    } else if (shape === 'line') {
      el('rect', Object.assign({ x: -hw, y: -Math.max(8, hh), width: wPx, height: Math.max(16, hPx), rx: 4 }, common), g);
    } else {
      el('rect', Object.assign({ x: -hw, y: -hh, width: wPx, height: hPx, rx: 6 }, common), g);
    }
    return g;
  }

  function buildVisionConePath(radiusPx, halfAngleDeg) {
    const a1 = StageCraft.degToRad(-halfAngleDeg);
    const a2 = StageCraft.degToRad(halfAngleDeg);
    // Convention: 0° = +Y (Downstage), dx = sin(a), dy = cos(a)
    const x1 = Math.sin(a1) * radiusPx;
    const y1 = Math.cos(a1) * radiusPx;
    const x2 = Math.sin(a2) * radiusPx;
    const y2 = Math.cos(a2) * radiusPx;
    return [
      'M 0 0',
      'L', x1.toFixed(1), y1.toFixed(1),
      'A', radiusPx.toFixed(1), radiusPx.toFixed(1), 0, 0, 0, x2.toFixed(1), y2.toFixed(1),
      'Z'
    ].join(' ');
  }

  StageView.prototype.render = function (state, frameOverride) {
    if (!state || !state.project) return;
    this.lastRenderArgs = state;
    const project = state.project;
    const ui = state.ui;
    const stage = project.stage;
    const scene = StageCraft.Store.getActiveScene();
    const beatIndex = StageCraft.clamp(ui.activeBeatIndex, 0, (scene && scene.beats ? scene.beats.length : 1) - 1);
    const beat = scene && scene.beats ? scene.beats[beatIndex] : null;

    const W = (Number(stage.width) || 12) * SCALE;
    const D = (Number(stage.depth) || 8) * SCALE;
    const padX = 76;
    const padTop = 58;
    const padBottom = 84;

    this.svg.setAttribute('viewBox', [-padX, -padTop, W + padX * 2, D + padTop + padBottom].join(' '));

    this.svg.innerHTML = '';
    this.charNodes = {};
    this.mobilePropNodes = {};

    // Defs (vision cone radial fade)
    const defs = el('defs', {}, this.svg);
    const grad = el('radialGradient', { id: 'vision-fade', cx: '50%', cy: '50%', r: '50%' }, defs);
    el('stop', { offset: '0%', 'stop-opacity': '0.35' }, grad);
    el('stop', { offset: '100%', 'stop-opacity': '0.03' }, grad);

    // Stage floor background
    el('rect', {
      x: 0,
      y: 0,
      width: W,
      height: D,
      rx: 6,
      class: 'stage-floor',
      'data-stage-bg': '1'
    }, this.svg);

    // Upstage / Wings / Dimension labels
    const upLabel = el('text', {
      x: W / 2,
      y: -24,
      class: 'stage-edge-label',
      'text-anchor': 'middle'
    }, this.svg);
    upLabel.textContent = 'UPSTAGE (' + stage.width + ' ' + stage.unit + ' × ' + stage.depth + ' ' + stage.unit + ')';

    const leftText = stage.flipStageLR ? 'STAGE RIGHT' : 'STAGE LEFT';
    const rightText = stage.flipStageLR ? 'STAGE LEFT' : 'STAGE RIGHT';

    const slLabel = el('text', {
      x: -24,
      y: D / 2,
      class: 'stage-edge-label',
      'text-anchor': 'middle',
      transform: 'rotate(-90 -24 ' + (D / 2) + ')'
    }, this.svg);
    slLabel.textContent = leftText;

    const srLabel = el('text', {
      x: W + 24,
      y: D / 2,
      class: 'stage-edge-label',
      'text-anchor': 'middle',
      transform: 'rotate(90 ' + (W + 24) + ' ' + (D / 2) + ')'
    }, this.svg);
    srLabel.textContent = rightText;

    // Audience / House Apron at Downstage
    el('rect', {
      x: 0,
      y: D + 14,
      width: W,
      height: 46,
      rx: 8,
      class: 'stage-audience-bar'
    }, this.svg);
    const audLabel = el('text', {
      x: W / 2,
      y: D + 42,
      class: 'stage-audience-label',
      'text-anchor': 'middle'
    }, this.svg);
    audLabel.textContent = 'DOWNSTAGE  •  AUDIENCE / HOUSE';

    // 9 Stage Zones Grid
    if (stage.showZones) {
      const zonesGroup = el('g', { class: 'stage-zones-layer', 'pointer-events': 'none' }, this.svg);
      for (let i = 1; i <= 2; i++) {
        el('line', {
          x1: (W * i) / 3,
          y1: 0,
          x2: (W * i) / 3,
          y2: D,
          class: 'stage-zone-line'
        }, zonesGroup);
        el('line', {
          x1: 0,
          y1: (D * i) / 3,
          x2: W,
          y2: (D * i) / 3,
          class: 'stage-zone-line'
        }, zonesGroup);
      }

      const rowNames = ['U', 'C', 'D'];
      const colNames = stage.flipStageLR ? ['R', 'C', 'L'] : ['L', 'C', 'R'];
      for (let r = 0; r < 3; r++) {
        for (let c = 0; c < 3; c++) {
          const code = rowNames[r] === 'C' && colNames[c] === 'C' ? 'C' : rowNames[r] + colNames[c];
          const txt = el('text', {
            x: (W * (c + 0.5)) / 3,
            y: (D * (r + 0.5)) / 3 + 10,
            class: 'stage-zone-text',
            'text-anchor': 'middle'
          }, zonesGroup);
          txt.textContent = code;
        }
      }
    }

    // Stage Border
    el('rect', {
      x: 0,
      y: 0,
      width: W,
      height: D,
      rx: 6,
      fill: 'none',
      class: 'stage-border',
      'pointer-events': 'none'
    }, this.svg);

    if (!scene || !beat) return;

    const activeChars = frameOverride ? frameOverride.characters : (beat.characters || {});
    const activeMobileProps = frameOverride ? frameOverride.mobileProps : (beat.mobileProps || {});
    const tokenR = StageCraft.clamp(Math.min(Number(stage.width) || 12, Number(stage.depth) || 8) * 3.2, 22, 32);
    const prevBeat = (frameOverride && frameOverride.fromBeat)
      ? frameOverride.fromBeat
      : (beatIndex > 0 ? scene.beats[beatIndex - 1] : null);

    const self = this;
    const isReadOnly = !!(ui.readOnly || ui.folderReadOnly || self.opts.forceReadOnly || StageCraft.isMobileViewport());

    // 1. Fixed Stage Props Layer
    const fixedLayer = el('g', { class: 'stage-fixed-props-layer' }, this.svg);
    (scene.fixedProps || []).forEach(function (fp) {
      const isSelected = !isReadOnly && ui.selected && ui.selected.type === 'fixedProp' && ui.selected.id === fp.id;
      const wPx = fp.width * SCALE;
      const hPx = fp.height * SCALE;
      const gx = fp.x * SCALE;
      const gy = fp.y * SCALE;

      const g = el('g', {
        transform: 'translate(' + gx + ' ' + gy + ') rotate(' + (fp.rotation || 0) + ')',
        class: 'stage-fixed-prop' + (isSelected ? ' is-selected' : '') + (fp.locked ? ' is-locked' : ''),
        'data-drag-role': 'fixed-prop',
        'data-item-id': fp.id
      }, fixedLayer);

      const shapeEl = buildFixedPropShape(fp.shape, wPx, hPx, fp.color || '#64748b');
      g.appendChild(shapeEl);

      const lbl = el('text', {
        x: 0,
        y: 5,
        class: 'stage-prop-label',
        'text-anchor': 'middle',
        'pointer-events': 'none'
      }, g);
      lbl.textContent = fp.label + (fp.locked ? ' [Locked]' : '');

      if (isSelected && !fp.locked) {
        const hw = wPx / 2;
        const hh = hPx / 2;
        el('rect', {
          x: -hw - 4,
          y: -hh - 4,
          width: wPx + 8,
          height: hPx + 8,
          fill: 'none',
          class: 'selection-outline',
          'pointer-events': 'none'
        }, g);

        // Resize handles: East, South, South-East
        el('rect', {
          x: hw - 7,
          y: -7,
          width: 14,
          height: 14,
          rx: 3,
          class: 'stage-handle resize-handle',
          'data-drag-role': 'fixed-resize',
          'data-handle-kind': 'e',
          'data-item-id': fp.id
        }, g);

        el('rect', {
          x: -7,
          y: hh - 7,
          width: 14,
          height: 14,
          rx: 3,
          class: 'stage-handle resize-handle',
          'data-drag-role': 'fixed-resize',
          'data-handle-kind': 's',
          'data-item-id': fp.id
        }, g);

        el('rect', {
          x: hw - 7,
          y: hh - 7,
          width: 14,
          height: 14,
          rx: 3,
          class: 'stage-handle resize-handle',
          'data-drag-role': 'fixed-resize',
          'data-handle-kind': 'se',
          'data-item-id': fp.id
        }, g);

        // Rotation handle at top
        el('line', {
          x1: 0,
          y1: -hh - 4,
          x2: 0,
          y2: -hh - 28,
          class: 'handle-stem',
          'pointer-events': 'none'
        }, g);
        el('circle', {
          cx: 0,
          cy: -hh - 32,
          r: 8,
          class: 'stage-handle rotate-handle',
          'data-drag-role': 'fixed-rotate',
          'data-item-id': fp.id
        }, g);
      }
    });

    // 2. Previous-Beat Shadow & Automatic Walking Direction Layer
    if (stage.showPaths && prevBeat) {
      const shadowLayer = el('g', { class: 'stage-shadow-layer', 'pointer-events': 'none' }, this.svg);

      // Shadow Mobile Props (moved or exited)
      Object.keys(prevBeat.mobileProps || {}).forEach(function (mpId) {
        const prevMp = prevBeat.mobileProps[mpId];
        const currMp = activeMobileProps[mpId];
        const dist = currMp ? Math.hypot(currMp.x - prevMp.x, currMp.y - prevMp.y) : Infinity;
        if (currMp && dist < 0.08) return;

        const px = prevMp.x * SCALE;
        const py = prevMp.y * SCALE;
        const radius = StageCraft.clamp((prevMp.size || 0.55) * SCALE * 0.45, 18, 46);
        const color = prevMp.color || '#e8a838';

        if (currMp) {
          el('line', {
            x1: px,
            y1: py,
            x2: currMp.x * SCALE,
            y2: currMp.y * SCALE,
            stroke: color,
            'stroke-width': '2',
            'stroke-dasharray': '4 5',
            'stroke-opacity': '0.4'
          }, shadowLayer);
        }

        const sg = el('g', {
          transform: 'translate(' + px + ' ' + py + ')',
          opacity: '0.32'
        }, shadowLayer);
        el('circle', {
          cx: 0,
          cy: 0,
          r: radius,
          fill: '#18212f',
          stroke: color,
          'stroke-width': '2',
          'stroke-dasharray': '4 3'
        }, sg);
        const iconMeta = StageCraft.PROP_ICONS[prevMp.icon] || StageCraft.PROP_ICONS.crate;
        const iconScale = (radius * 1.15) / 24;
        const iconG = el('g', {
          transform: 'translate(' + (-12 * iconScale) + ' ' + (-12 * iconScale) + ') scale(' + iconScale + ')',
          color: color
        }, sg);
        iconG.innerHTML = iconMeta.svg;
      });

      // Shadow Characters & Automatic Multi-Segment Walking Direction Arrows
      const waypointRenderItems = [];
      Object.keys(prevBeat.characters || {}).forEach(function (cid) {
        const prevCh = prevBeat.characters[cid];
        const currCh = activeChars[cid];
        const destCh = (frameOverride && frameOverride.toBeat && frameOverride.toBeat.characters)
          ? frameOverride.toBeat.characters[cid]
          : currCh;
        const chMeta = project.characters.find(function (c) { return c.id === cid; });
        if (!chMeta) return;

        const color = chMeta.color || '#4da6ff';
        const waypoints = (destCh && destCh.waypoints) ? destCh.waypoints : [];
        const dist = destCh ? Math.hypot(destCh.x - prevCh.x, destCh.y - prevCh.y) : Infinity;
        if (destCh && dist < 0.08 && waypoints.length === 0) return;

        const px1 = prevCh.x * SCALE;
        const py1 = prevCh.y * SCALE;

        // Shadow token at previous beat position
        const shG = el('g', {
          transform: 'translate(' + px1 + ' ' + py1 + ')'
        }, shadowLayer);

        el('circle', {
          cx: 0,
          cy: 0,
          r: tokenR,
          fill: color,
          'fill-opacity': '0.16',
          stroke: color,
          'stroke-width': '2',
          'stroke-dasharray': '5 4',
          'stroke-opacity': '0.68'
        }, shG);

        const shInit = el('text', {
          x: 0,
          y: 6,
          class: 'stage-char-initials',
          opacity: '0.62',
          'text-anchor': 'middle'
        }, shG);
        shInit.textContent = StageCraft.getInitials(chMeta.name);

        const shTag = el('text', {
          x: 0,
          y: tokenR + 13,
          class: 'stage-shadow-label',
          'text-anchor': 'middle'
        }, shG);
        shTag.textContent = 'prev';

        // Automatic multi-segment walking direction polyline: [prev, ...waypoints, dest]
        if (destCh) {
          const pts = [prevCh].concat(waypoints).concat([destCh]);
          for (let s = 0; s < pts.length - 1; s++) {
            const pA = pts[s];
            const pB = pts[s + 1];
            const ax = pA.x * SCALE;
            const ay = pA.y * SCALE;
            const bx = pB.x * SCALE;
            const by = pB.y * SCALE;
            const segPix = Math.hypot(bx - ax, by - ay);
            if (segPix < 4) continue;

            const ux = (bx - ax) / segPix;
            const uy = (by - ay) / segPix;
            const nx = -uy;
            const ny = ux;

            const isFirst = s === 0;
            const isLast = s === pts.length - 2;
            const startOff = isFirst ? Math.min(tokenR + 4, segPix * 0.25) : 0;
            const endOff = isLast ? Math.min(tokenR + 6, segPix * 0.35) : 0;

            if (segPix <= startOff + endOff + 8) continue;

            const sx = ax + ux * startOff;
            const sy = ay + uy * startOff;
            const ex = bx - ux * endOff;
            const ey = by - uy * endOff;

            el('line', {
              x1: sx,
              y1: sy,
              x2: isLast ? ex - ux * 8 : ex,
              y2: isLast ? ey - uy * 8 : ey,
              stroke: color,
              'stroke-width': '3',
              'stroke-opacity': '0.85',
              'stroke-dasharray': '7 5',
              'stroke-linecap': 'round'
            }, shadowLayer);

            if (isLast) {
              const tipPts = [
                ex.toFixed(1) + ',' + ey.toFixed(1),
                (ex - ux * 13 + nx * 6.5).toFixed(1) + ',' + (ey - uy * 13 + ny * 6.5).toFixed(1),
                (ex - ux * 13 - nx * 6.5).toFixed(1) + ',' + (ey - uy * 13 - ny * 6.5).toFixed(1)
              ].join(' ');
              el('polygon', {
                points: tipPts,
                fill: color,
                'fill-opacity': '0.92',
                stroke: '#ffffff',
                'stroke-width': '1',
                'stroke-linejoin': 'round'
              }, shadowLayer);
            }

            if ((!isLast && segPix > 45) || segPix > 120) {
              const mx = (sx + ex) / 2;
              const my = (sy + ey) / 2;
              const chev = [
                'M', (mx - ux * 6 + nx * 5.5).toFixed(1), (my - uy * 6 + ny * 5.5).toFixed(1),
                'L', (mx + ux * 3.5).toFixed(1), (my + uy * 3.5).toFixed(1),
                'L', (mx - ux * 6 - nx * 5.5).toFixed(1), (my - uy * 6 - ny * 5.5).toFixed(1)
              ].join(' ');
              el('path', {
                d: chev,
                fill: 'none',
                stroke: color,
                'stroke-width': '2.5',
                'stroke-linecap': 'round',
                'stroke-linejoin': 'round',
                'stroke-opacity': '0.85'
              }, shadowLayer);
            }
          }

          if (waypoints.length) {
            waypointRenderItems.push({ cid: cid, color: color, waypoints: waypoints });
          }
        }
      });

      this._pendingWaypoints = waypointRenderItems;
    } else {
      this._pendingWaypoints = [];
    }

    // 3. Mobile Props Layer
    const mobileLayer = el('g', { class: 'stage-mobile-props-layer' }, this.svg);

    Object.keys(activeMobileProps).forEach(function (mpId) {
      const mp = activeMobileProps[mpId];
      const isSelected = !isReadOnly && !frameOverride && ui.selected && ui.selected.type === 'mobileProp' && ui.selected.id === mpId;
      const px = mp.x * SCALE;
      const py = mp.y * SCALE;
      const radius = StageCraft.clamp((mp.size || 0.55) * SCALE * 0.45, 18, 46);
      const color = mp.color || '#e8a838';

      const g = el('g', {
        transform: 'translate(' + px + ' ' + py + ')',
        opacity: mp.opacity != null ? mp.opacity : 1,
        class: 'stage-mobile-prop' + (isSelected ? ' is-selected' : ''),
        'data-drag-role': 'mobile-prop',
        'data-item-id': mpId
      }, mobileLayer);

      const rotG = el('g', {
        transform: 'rotate(' + (mp.rotation || 0) + ')'
      }, g);

      el('circle', {
        cx: 0,
        cy: 0,
        r: radius,
        fill: '#18212f',
        stroke: color,
        'stroke-width': isSelected ? '3.5' : '2.5'
      }, rotG);

      // Embed icon SVG scaled nicely inside circle
      const iconMeta = StageCraft.PROP_ICONS[mp.icon] || StageCraft.PROP_ICONS.crate;
      const iconScale = (radius * 1.15) / 24;
      const iconG = el('g', {
        transform: 'translate(' + (-12 * iconScale) + ' ' + (-12 * iconScale) + ') scale(' + iconScale + ')',
        color: color,
        'pointer-events': 'none'
      }, rotG);
      iconG.innerHTML = iconMeta.svg;

      const lbl = el('text', {
        x: 0,
        y: radius + 16,
        class: 'stage-mobile-label',
        'text-anchor': 'middle',
        'pointer-events': 'none'
      }, g);
      lbl.textContent = mp.label;

      if (isSelected) {
        el('circle', {
          cx: 0,
          cy: 0,
          r: radius + 6,
          fill: 'none',
          class: 'selection-outline',
          'pointer-events': 'none'
        }, g);
        el('line', {
          x1: 0,
          y1: -radius - 6,
          x2: 0,
          y2: -radius - 26,
          class: 'handle-stem',
          'pointer-events': 'none'
        }, rotG);
        el('circle', {
          cx: 0,
          cy: -radius - 30,
          r: 7,
          class: 'stage-handle rotate-handle',
          'data-drag-role': 'mobile-rotate',
          'data-item-id': mpId
        }, rotG);
      }

      self.mobilePropNodes[mpId] = g;
    });

    // 3b. Intermediate Waypoint Handles Layer (below Characters so active character stays on top)
    if (this._pendingWaypoints && this._pendingWaypoints.length) {
      const wpLayer = el('g', { class: 'stage-waypoints-layer' }, this.svg);
      const canDragWp = !isReadOnly && !frameOverride;
      this._pendingWaypoints.forEach(function (item) {
        const isCharSel = !isReadOnly && ui.selected && ui.selected.type === 'character' && ui.selected.id === item.cid;
        const r = isCharSel ? 10 : 8;
        item.waypoints.forEach(function (wp, k) {
          const attrs = {
            transform: 'translate(' + (wp.x * SCALE) + ' ' + (wp.y * SCALE) + ')',
            class: canDragWp ? 'stage-handle waypoint-handle' : 'waypoint-marker'
          };
          if (canDragWp) {
            attrs['data-drag-role'] = 'waypoint';
            attrs['data-item-id'] = item.cid;
            attrs['data-wp-index'] = String(k);
          }
          const wg = el('g', attrs, wpLayer);
          el('circle', {
            cx: 0,
            cy: 0,
            r: r,
            fill: '#0f172a',
            stroke: item.color,
            'stroke-width': isCharSel ? '3' : '2'
          }, wg);
          const wt = el('text', {
            x: 0,
            y: 3.5,
            class: 'waypoint-num',
            'text-anchor': 'middle',
            'pointer-events': 'none'
          }, wg);
          wt.textContent = String(k + 1);
        });
      });
    }

    // 4. Characters Layer
    const charsLayer = el('g', { class: 'stage-characters-layer' }, this.svg);

    Object.keys(activeChars).forEach(function (cid) {
      const pos = activeChars[cid];
      const chMeta = project.characters.find(function (c) {
        return c.id === cid;
      });
      if (!chMeta) return;

      const isSelected = !isReadOnly && !frameOverride && ui.selected && ui.selected.type === 'character' && ui.selected.id === cid;
      const cx = pos.x * SCALE;
      const cy = pos.y * SCALE;
      const color = chMeta.color || '#4da6ff';
      const lookAngle = pos.lookAngle != null ? pos.lookAngle : 0;

      const g = el('g', {
        transform: 'translate(' + cx + ' ' + cy + ')',
        opacity: pos.opacity != null ? pos.opacity : 1,
        class: 'stage-character' + (isSelected ? ' is-selected' : '')
      }, charsLayer);

      // A. Looking Direction Indicator (Vision Cone + Sightline)
      // SVG rotate(-deg) maps +Y (0°) clockwise for positive angles:
      // Wait: check SVG rotation direction!
      // In SVG screen coords (+X right, +Y down):
      // A vector pointing at (0, +1) rotated by +theta around origin in SVG rotate(theta):
      // x' = x*cos(t) - y*sin(t) = -sin(t)
      // y' = x*sin(t) + y*cos(t) = cos(t)
      // Whereas our angleToVector gives dx = +sin(deg), dy = +cos(deg).
      // Therefore, rotating (0, +1) to (sin(deg), cos(deg)) requires SVG rotate(-deg)!
      const coneRadius = tokenR * 3.5;
      const lookG = el('g', {
        transform: 'rotate(' + (-lookAngle) + ')',
        'pointer-events': 'none'
      }, g);

      el('path', {
        d: buildVisionConePath(coneRadius, 22),
        fill: color,
        'fill-opacity': isSelected ? '0.24' : '0.15'
      }, lookG);

      el('line', {
        x1: 0,
        y1: tokenR * 0.7,
        x2: 0,
        y2: coneRadius,
        stroke: color,
        'stroke-width': '2',
        'stroke-dasharray': '5 4',
        'stroke-opacity': '0.85'
      }, lookG);

      // Small eye/gaze chevron at tip of sightline
      el('circle', {
        cx: 0,
        cy: coneRadius,
        r: 4,
        fill: color,
        'fill-opacity': '0.9'
      }, lookG);

      // B. Selection Ring
      if (isSelected) {
        el('circle', {
          cx: 0,
          cy: 0,
          r: tokenR + 7,
          fill: 'none',
          class: 'selection-outline',
          'pointer-events': 'none'
        }, g);
      }

      // D. Character Body Circle (Draggable)
      const bodyG = el('g', {
        class: 'char-body-hit',
        'data-drag-role': 'character',
        'data-item-id': cid
      }, g);

      el('circle', {
        cx: 0,
        cy: 0,
        r: tokenR,
        fill: color,
        stroke: '#ffffff',
        'stroke-width': isSelected ? '3.5' : '2.5'
      }, bodyG);

      const initials = el('text', {
        x: 0,
        y: 6,
        class: 'stage-char-initials',
        'text-anchor': 'middle',
        'pointer-events': 'none'
      }, bodyG);
      initials.textContent = StageCraft.getInitials(chMeta.name);

      // Name pill below token
      const nameText = chMeta.name;
      const pillW = Math.max(52, nameText.length * 9 + 18);
      el('rect', {
        x: -pillW / 2,
        y: -tokenR - 24,
        width: pillW,
        height: 19,
        rx: 9,
        fill: '#0f172a',
        'fill-opacity': '0.88',
        stroke: color,
        'stroke-width': '1.5',
        'pointer-events': 'none'
      }, g);
      const nameEl = el('text', {
        x: 0,
        y: -tokenR - 10,
        class: 'stage-char-name',
        'text-anchor': 'middle',
        'pointer-events': 'none'
      }, g);
      nameEl.textContent = nameText;

      // D. Interactive Look Direction Handle when Selected
      if (isSelected) {
        const lVec = StageCraft.angleToVector(lookAngle);
        const lDist = coneRadius + 10;
        const lx = lVec.dx * lDist;
        const ly = lVec.dy * lDist;

        el('polygon', {
          points: lx + ',' + (ly - 10) + ' ' + (lx + 10) + ',' + ly + ' ' + lx + ',' + (ly + 10) + ' ' + (lx - 10) + ',' + ly,
          fill: '#1e293b',
          stroke: color,
          'stroke-width': '2.5',
          class: 'stage-handle look-handle',
          'data-drag-role': 'look-handle',
          'data-item-id': cid
        }, g);
        const lTag = el('text', {
          x: lx,
          y: ly + 3.5,
          class: 'handle-glyph',
          'text-anchor': 'middle',
          'pointer-events': 'none'
        }, g);
        lTag.textContent = 'L';
      }

      self.charNodes[cid] = g;
    });
  };

  StageCraft.StageView = StageView;
})(window);
