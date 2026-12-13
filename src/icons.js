(function (global) {
  'use strict';

  const StageCraft = (global.StageCraft = global.StageCraft || {});

  // 24 distinct mobile prop icons (24x24 viewBox, crisp stroke-based vectors)
  StageCraft.PROP_ICONS = {
    chair: {
      label: 'Chair',
      svg: '<path d="M7 4v9h10V4M7 13v7M17 13v7M6 13h12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>'
    },
    stool: {
      label: 'Stool',
      svg: '<ellipse cx="12" cy="7" rx="6" ry="2.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="M8 9l-1.5 11M16 9l1.5 11M7.5 15h9" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>'
    },
    table: {
      label: 'Side Table',
      svg: '<path d="M4 8h16v3H4zM6 11v9M18 11v9" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>'
    },
    lamp: {
      label: 'Lamp',
      svg: '<path d="M8 4h8l2 6H6l2-6zM12 10v10M8 20h8" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>'
    },
    sword: {
      label: 'Sword',
      svg: '<path d="M19 5l-9 9M14.5 4.5l5 5M7 13l4 4M5 19l4-4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>'
    },
    book: {
      label: 'Book',
      svg: '<path d="M4 6.5A2.5 2.5 0 016.5 4H12v16H6.5A2.5 2.5 0 014 17.5V6.5zM20 6.5A2.5 2.5 0 0017.5 4H12v16h5.5a2.5 2.5 0 002.5-2.5V6.5z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>'
    },
    letter: {
      label: 'Letter',
      svg: '<rect x="3" y="6" width="18" height="12" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M3 8l9 6 9-6" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>'
    },
    cup: {
      label: 'Cup / Mug',
      svg: '<path d="M5 8h10v7a4 4 0 01-4 4H9a4 4 0 01-4-4V8zM15 10h2.5a2.5 2.5 0 010 5H15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>'
    },
    bottle: {
      label: 'Bottle',
      svg: '<path d="M10 3h4v3l2 3v11a1 1 0 01-1 1H9a1 1 0 01-1-1V9l2-3V3zM9 13h6" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>'
    },
    phone: {
      label: 'Telephone',
      svg: '<path d="M5 4h4l2 5-2.5 1.5a11 11 0 005 5L15 13l5 2v4a2 2 0 01-2 2A15 15 0 013 6a2 2 0 012-2z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>'
    },
    suitcase: {
      label: 'Suitcase',
      svg: '<rect x="3" y="7" width="18" height="13" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M8 7V5a2 2 0 012-2h4a2 2 0 012 2v2M8 7v13M16 7v13" fill="none" stroke="currentColor" stroke-width="2"/>'
    },
    crate: {
      label: 'Crate / Box',
      svg: '<rect x="4" y="4" width="16" height="16" rx="1" fill="none" stroke="currentColor" stroke-width="2"/><path d="M4 9h16M4 15h16M9 4l6 16" fill="none" stroke="currentColor" stroke-width="1.8"/>'
    },
    key: {
      label: 'Key',
      svg: '<circle cx="8" cy="12" r="4" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 12h9M17 12v3M20 12v4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>'
    },
    flower: {
      label: 'Flower',
      svg: '<circle cx="12" cy="8" r="2.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 10.5V21M9 16c-2-1-3-3-3-3s2-1 4 0M15 16c2-1 3-3 3-3s-2-1-4 0M12 5.5C12 3.5 10 3 9 4M12 5.5C12 3.5 14 3 15 4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>'
    },
    candle: {
      label: 'Candle',
      svg: '<path d="M12 3c1.5 2 2 3.5 0 5-2-1.5-1.5-3 0-5zM9 10h6v10H9zM7 20h10" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>'
    },
    hat: {
      label: 'Hat',
      svg: '<path d="M3 16h18M7 16l1.5-8h7L17 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>'
    },
    crown: {
      label: 'Crown',
      svg: '<path d="M4 17L3 7l5 4 4-6 4 6 5-4-1 10H4zM4 20h16" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>'
    },
    guitar: {
      label: 'Instrument',
      svg: '<path d="M17 3l4 4M19 5l-6 6M9 11a4 4 0 104 4l1-1a3 3 0 10-4-4l-1 1z" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>'
    },
    umbrella: {
      label: 'Umbrella',
      svg: '<path d="M4 12a8 8 0 0116 0H4zM12 12v6a2 2 0 01-4 0" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>'
    },
    mirror: {
      label: 'Hand Mirror',
      svg: '<circle cx="12" cy="9" r="5" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 14v7M10 18h4M10 7l2-1" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>'
    },
    clock: {
      label: 'Clock',
      svg: '<circle cx="12" cy="12" r="8" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 8v4l3 2" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>'
    },
    basket: {
      label: 'Basket',
      svg: '<path d="M5 10h14l-1.5 9h-11L5 10zM8 10l4-6 4 6M9 14v2M15 14v2" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>'
    },
    fan: {
      label: 'Hand Fan',
      svg: '<path d="M12 18L4 10a11 11 0 0116 0l-8 8zM12 18v3M8 10l4 8M16 10l-4 8" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>'
    },
    ring: {
      label: 'Jewelry / Ring',
      svg: '<circle cx="12" cy="14" r="6" fill="none" stroke="currentColor" stroke-width="2"/><path d="M9 8l3-4 3 4-3 2-3-2z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>'
    }
  };

  StageCraft.UI_ICONS = {
    notes: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z"/><path d="M14 2v6h6M8 13h8M8 17h5"/></svg>',
    folder: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 19a2 2 0 01-2 2H4a2 2 0 01-2-2V5a2 2 0 012-2h5l2 3h9a2 2 0 012 2z"/></svg>',
    theme: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>',
    help: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 015.83 1c0 2-3 3-3 3M12 17h.01"/></svg>',
    play: '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><path d="M6 4l14 8-14 8V4z"/></svg>',
    pause: '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/></svg>',
    prev: '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><path d="M6 6h2v12H6zm3.5 6l8.5 6V6z"/></svg>',
    next: '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><path d="M16 6h2v12h-2zM6 18l8.5-6L6 6z"/></svg>',
    eye: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>',
    undo: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7v6h6"/><path d="M21 17a9 9 0 00-9-9 9 9 0 00-6 2.3L3 13"/></svg>',
    redo: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 7v6h-6"/><path d="M3 17a9 9 0 019-9 9 9 0 016 2.3l3 2.7"/></svg>',
    settings: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 00.33 1.82l.06.06a2 2 0 01-2.83 2.83l-.06-.06a1.65 1.65 0 00-1.82-.33 1.65 1.65 0 00-1 1.51V21a2 2 0 01-4 0v-.09A1.65 1.65 0 009 19.4a1.65 1.65 0 00-1.82.33l-.06.06a2 2 0 01-2.83-2.83l.06-.06a1.65 1.65 0 00.33-1.82 1.65 1.65 0 00-1.51-1H3a2 2 0 010-4h.09A1.65 1.65 0 004.6 9a1.65 1.65 0 00-.33-1.82l-.06-.06a2 2 0 012.83-2.83l.06.06a1.65 1.65 0 001.82.33H9a1.65 1.65 0 001-1.51V3a2 2 0 014 0v.09a1.65 1.65 0 001 1.51 1.65 1.65 0 001.82-.33l.06-.06a2 2 0 012.83 2.83l-.06.06a1.65 1.65 0 00-.33 1.82V9a1.65 1.65 0 001.51 1H21a2 2 0 010 4h-.09a1.65 1.65 0 00-1.51 1z"/></svg>',
    grid: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="1"/><path d="M9 3v18M15 3v18M3 9h18M3 15h18"/></svg>'
  };

  StageCraft.renderPropIconSvg = function renderPropIconSvg(iconKey, sizePx) {
    const icon = StageCraft.PROP_ICONS[iconKey] || StageCraft.PROP_ICONS.crate;
    const s = sizePx || 20;
    return '<svg viewBox="0 0 24 24" width="' + s + '" height="' + s + '" aria-hidden="true">' + icon.svg + '</svg>';
  };
})(window);
