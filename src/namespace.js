(function (global) {
  'use strict';

  const StageCraft = (global.StageCraft = global.StageCraft || {});

  StageCraft.CHARACTER_COLORS = [
    '#e85d75', // Crimson Rose
    '#4da6ff', // Stage Blue
    '#f0a830', // Amber Gold
    '#45c486', // Emerald
    '#b37aff', // Violet
    '#ff7b54', // Coral
    '#38c9d6', // Teal
    '#e86fd2', // Magenta
    '#a3d94e', // Lime
    '#ffd166', // Warm Yellow
    '#7c9cff', // Periwinkle
    '#ff99ac'  // Blush
  ];

  StageCraft.PROP_COLORS = [
    '#64748b',
    '#8b6f47',
    '#475569',
    '#7c5c46',
    '#3b5f6e',
    '#6b4c6e',
    '#4d6b53',
    '#8a524a'
  ];

  StageCraft.REHEARSAL_TYPES = [
    {
      id: 'table_read',
      label: 'Table Read',
      shortLabel: 'Table Read',
      defaultTarget: 1,
      defaultDurationMultiplier: 1,
      color: '#4da6ff'
    },
    {
      id: 'blocking',
      label: 'Staged Reading / Blocking',
      shortLabel: 'Staged / Blocking',
      defaultTarget: 2,
      defaultDurationMultiplier: 2,
      color: '#b37aff'
    },
    {
      id: 'polishing',
      label: 'Scene Polishing / Run-through',
      shortLabel: 'Polishing / Run-through',
      defaultTarget: 2,
      defaultDurationMultiplier: 1.5,
      color: '#f0a830'
    },
    {
      id: 'dress',
      label: 'Dress Rehearsal',
      shortLabel: 'Dress Rehearsal',
      defaultTarget: 1,
      defaultDurationMultiplier: 1,
      color: '#45c486'
    }
  ];

  StageCraft.getRehearsalType = function getRehearsalType(typeId) {
    return (
      StageCraft.REHEARSAL_TYPES.find(function (t) {
        return t.id === typeId;
      }) || StageCraft.REHEARSAL_TYPES[0]
    );
  };

  StageCraft.getRehearsalTypeRank = function getRehearsalTypeRank(typeId) {
    const idx = StageCraft.REHEARSAL_TYPES.findIndex(function (t) {
      return t.id === typeId;
    });
    return idx === -1 ? 0 : idx;
  };

  StageCraft.createDefaultRehearsalPlan = function createDefaultRehearsalPlan() {
    const defaultTargets = {};
    const defaultDurationMultipliers = {};
    StageCraft.REHEARSAL_TYPES.forEach(function (t) {
      defaultTargets[t.id] = t.defaultTarget;
      defaultDurationMultipliers[t.id] = t.defaultDurationMultiplier;
    });
    return {
      defaultTargets: defaultTargets,
      defaultDurationMultipliers: defaultDurationMultipliers,
      sceneTargets: {},
      sceneDurations: {},
      sceneProgress: {}
    };
  };

  StageCraft.uid = function uid(prefix) {
    const p = prefix || 'id';
    const rand = Math.random().toString(36).slice(2, 7);
    const ts = Date.now().toString(36).slice(-4);
    return p + '_' + ts + rand;
  };

  StageCraft.clamp = function clamp(val, min, max) {
    return Math.max(min, Math.min(max, val));
  };

  StageCraft.round2 = function round2(val) {
    return Math.round(val * 100) / 100;
  };

  StageCraft.degToRad = function degToRad(deg) {
    return (deg * Math.PI) / 180;
  };

  StageCraft.radToDeg = function radToDeg(rad) {
    return (rad * 180) / Math.PI;
  };

  StageCraft.normalizeAngle = function normalizeAngle(deg) {
    let a = deg % 360;
    if (a < 0) a += 360;
    return a;
  };

  StageCraft.lerp = function lerp(a, b, t) {
    return a + (b - a) * t;
  };

  StageCraft.lerpAngle = function lerpAngle(a, b, t) {
    const na = StageCraft.normalizeAngle(a);
    const nb = StageCraft.normalizeAngle(b);
    let diff = nb - na;
    if (diff > 180) diff -= 360;
    if (diff < -180) diff += 360;
    return StageCraft.normalizeAngle(na + diff * t);
  };

  StageCraft.easeInOutCubic = function easeInOutCubic(t) {
    return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  };

  // Angle convention: 0° = Downstage (toward Audience, +Y), 90° = Stage Right/Viewer Left?
  // Let's use intuitive screen-math convention:
  // 0° = Downstage (+Y, facing Audience)
  // 90° = Viewer Right (+X)
  // 180° = Upstage (-Y, away from Audience)
  // 270° = Viewer Left (-X)
  // Wait: let's verify dx, dy from angle:
  // dx = sin(rad), dy = cos(rad) => at 0°: dx=0, dy=+1 (Downstage!); at 90°: dx=+1, dy=0 (Right); at 180°: dx=0, dy=-1 (Upstage); at 270°: dx=-1, dy=0 (Left).
  StageCraft.angleToVector = function angleToVector(deg) {
    const r = StageCraft.degToRad(deg);
    return { dx: Math.sin(r), dy: Math.cos(r) };
  };

  StageCraft.vectorToAngle = function vectorToAngle(dx, dy) {
    const deg = StageCraft.radToDeg(Math.atan2(dx, dy));
    return Math.round(StageCraft.normalizeAngle(deg));
  };

  StageCraft.angleToStageLabel = function angleToStageLabel(deg, flipLR) {
    const a = StageCraft.normalizeAngle(deg);
    const leftLabel = flipLR ? 'Stage Right' : 'Stage Left';
    const rightLabel = flipLR ? 'Stage Left' : 'Stage Right';
    const dirs = [
      'Downstage',
      'Down-' + rightLabel,
      rightLabel,
      'Up-' + rightLabel,
      'Upstage',
      'Up-' + leftLabel,
      leftLabel,
      'Down-' + leftLabel
    ];
    const idx = Math.round(a / 45) % 8;
    return dirs[idx];
  };

  StageCraft.getZoneForPoint = function getZoneForPoint(x, y, stage) {
    const w = Math.max(1, Number(stage.width) || 12);
    const d = Math.max(1, Number(stage.depth) || 8);
    const colIdx = StageCraft.clamp(Math.floor((x / w) * 3), 0, 2);
    const rowIdx = StageCraft.clamp(Math.floor((y / d) * 3), 0, 2);
    const rows = ['U', 'C', 'D'];
    const cols = stage.flipStageLR ? ['R', 'C', 'L'] : ['L', 'C', 'R'];
    const rowChar = rows[rowIdx];
    const colChar = cols[colIdx];
    if (rowChar === 'C' && colChar === 'C') return 'C';
    return rowChar + colChar;
  };

  StageCraft.escapeHtml = function escapeHtml(str) {
    if (str == null) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  };

  StageCraft.debounce = function debounce(fn, delay) {
    let timer = null;
    return function debounced() {
      const ctx = this;
      const args = arguments;
      clearTimeout(timer);
      timer = setTimeout(function () {
        fn.apply(ctx, args);
      }, delay);
    };
  };

  StageCraft.deepClone = function deepClone(obj) {
    return JSON.parse(JSON.stringify(obj));
  };

  StageCraft.getInitials = function getInitials(name) {
    if (!name) return '?';
    const parts = String(name).trim().split(/\s+/);
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  };

  StageCraft.formatDateLabel = function formatDateLabel(dateStr) {
    if (!dateStr) return '';
    const d = new Date(dateStr + 'T12:00:00');
    if (isNaN(d.getTime())) return dateStr;
    return d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
  };

  StageCraft.isMobileViewport = function isMobileViewport() {
    return !!(global.matchMedia && global.matchMedia('(max-width: 900px)').matches);
  };
})(window);
