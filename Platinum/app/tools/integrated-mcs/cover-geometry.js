/* ==================================================================
   Cover geometry — PROTOTYPE stand-in for a Platinum service.
   Pure functions: an option's construction spec in, sizes out.
   No DOM. In Angular this becomes a CoverGeometryService (or a set of
   computed signals) that the editor and every output read.

   Rules (inches):
     • A panel's insert comes from the binding card that has a size on
       that panel's row (Interior Boards, Menu Cord, Ring Binder…).
     • Board = insert + 2 × that row's offsets (H left/right, V top/bottom).
       New rows start with the binding type's default offsets (OFFSETS,
       the Bindery Calculator's settings).
     • A panel no binding holds inserts on (e.g. a check presenter's back)
       matches the widest bound board.
     • Every board is cut to the tallest board's height.
     • Gatefold (3 panels): the center board is widened by
       GATEFOLD_ALLOWANCE on each side so the flaps close over it.
     • Center gap is fixed at CENTER_GAP: a production control, not an
       input.
     • Flat cover = boards + (panels − 1) × center gap.
     • No material figuring (wrap, cut sizes, yields): that stays with
       the Bindery Calculator, which this tool feeds.
   ================================================================== */
(function () {
  'use strict';

  const CENTER_GAP = 0.75;            // production control
  const GATEFOLD_ALLOWANCE = 0.125;   // PROPOSED: per side, center panel

  // Binding types. offsets: the default for new rows (h = left/right,
  // v = top/bottom). interiorBoards … cord: from the Bindery Calculator
  // settings. clips, bands, other: PROPOSED.
  // hardware: what the card asks for. spec/color read hardware.csv rows
  // of that category; color2 = a second category (cord eyelets).
  const BINDINGS = [
    { key: 'interiorBoards', label: 'Interior Boards', offsets: { h: 0.25, v: 0.25 }, carriers: true },
    { key: 'cord',        label: 'Menu Cord',    offsets: { h: 0.25, v: 0.5 },   hardware: { color: 'Menu Cord', color2: 'Eyelets' } },
    { key: 'screwpost',   label: 'Screwposts',   offsets: { h: 0.375, v: 0.25 }, hardware: { spec: 'Screwposts', color: 'Screwposts' } },
    { key: 'rings',       label: 'Ring Binder',  offsets: { h: 0.375, v: 0.25 }, hardware: { spec: 'Ring Binder', color: 'Ring Binder' } },
    { key: 'slidePocket', label: 'Slide Pocket', offsets: { h: 0.25, v: 0.25 } },
    { key: 'clips',       label: 'Clips',        offsets: { h: 0.25, v: 0.25 },  hardware: { color: 'Clips' } },     // PROPOSED offsets
    { key: 'bands',       label: 'Bands',        offsets: { h: 0.25, v: 0.25 },  hardware: { spec: 'Bands', color: 'Bands' } }, // PROPOSED offsets
    { key: 'other',       label: 'Other',        offsets: { h: 0.25, v: 0.25 } },  // PROPOSED offsets
  ];
  const bindingType = key => BINDINGS.find(b => b.key === key);

  const INTERIORS = [
    { key: 'liner',   label: 'Liner only' },
    { key: 'lexide',  label: 'Lexide panel' },
    { key: 'wrapped', label: 'Wrapped panel' },
  ];

  const CORES = [
    { key: 'davey',    label: 'Davey Board' },
    { key: 'plastic',  label: 'Plastic' },
    { key: 'woodshop', label: 'Woodshop Component' },
  ];

  function panelLabels(count, gatefold) {
    if (count === 1) return ['Cover'];
    if (count === 2) return ['Front', 'Back'];
    if (count === 3) return gatefold ? ['Left flap', 'Center', 'Right flap'] : ['Left', 'Center', 'Right'];
    return Array.from({ length: count }, (_, i) => 'Panel ' + (i + 1));
  }

  function num(v) {
    const n = parseFloat(v);
    return Number.isFinite(n) ? n : 0;
  }

  const rowInUse = row => !!(row && num(row.w) && num(row.h));

  // The binding that holds inserts on panel i (the first card with a size there)
  function bindingFor(option, i) {
    return option.bindings.find(b => rowInUse(b.rows[i])) || null;
  }

  function compute(option) {
    const n = option.panels.length;
    const gatefold = n === 3 && option.gatefold;
    const labels = panelLabels(n, gatefold);
    const gap = n > 1 ? CENTER_GAP : 0;
    const warnings = [];

    const panels = option.panels.map((p, i) => {
      const holders = option.bindings.filter(b => rowInUse(b.rows[i]));
      if (holders.length > 1) warnings.push(labels[i] + ': ' + holders.map(b => bindingType(b.type).label).join(' and ') + ' both hold inserts. Pick one.');
      const binding = holders[0] || null;
      const row = binding ? binding.rows[i] : null;
      const off = row ? { h: num(row.hOff), v: num(row.vOff) } : { h: 0, v: 0 };
      const gatefoldAdd = gatefold && i === 1 ? GATEFOLD_ALLOWANCE : 0;
      const insertW = row ? num(row.w) : 0;
      const insertH = row ? num(row.h) : 0;
      return {
        label: labels[i],
        binding,
        row,
        offsets: off,
        gatefoldAdd,
        insertW,
        insertH,
        count: row ? num(row.count) : 0,
        carriers: binding && binding.carriers ? binding.carriers.filter(c => c.panel === i && rowInUse(c)) : [],
        boardW: insertW ? insertW + 2 * off.h + 2 * gatefoldAdd : 0,
        boardHOwn: insertH ? insertH + 2 * off.v : 0,
        matched: false,
      };
    });

    // Panels with no binding match the widest bound board
    const widest = Math.max(0, ...panels.map(p => p.boardW - 2 * p.gatefoldAdd));
    panels.forEach(p => {
      if (!p.boardW && widest) { p.boardW = widest + 2 * p.gatefoldAdd; p.matched = true; }
    });
    if (!widest) warnings.push('Add a binding with an insert size to size the boards.');

    const boardH = Math.max(0, ...panels.map(p => p.boardHOwn));
    let x = 0;
    panels.forEach((p, i) => {
      p.boardH = boardH;
      p.x = x;
      x += p.boardW + (i < n - 1 ? gap : 0);
    });

    if (gatefold && panels[0].boardW && Math.max(panels[0].boardW, panels[2].boardW) > panels[1].boardW) {
      warnings.push('Gatefold: a flap is wider than the center panel, so it won’t close flat.');
    }

    (option.features || []).forEach(f => { if (!f.panels.length) warnings.push(f.name + ': pick the panels it goes on.'); });

    return { labels, panels, gap, gatefold, boardH, flatW: x, flatH: boardH, warnings };
  }

  // Inches → shop notation to the nearest 1/16 (e.g. 19 1/2")
  function formatInches(n, mark) {
    if (!n) return '—';
    const s = mark === false ? '' : '"';
    const sixteenths = Math.round(n * 16);
    if (Math.abs(n * 16 - sixteenths) > 1e-6) return n.toFixed(3) + s;
    const whole = Math.floor(sixteenths / 16);
    let numr = sixteenths % 16;
    if (!numr) return whole + s;
    let den = 16;
    while (numr % 2 === 0) { numr /= 2; den /= 2; }
    return (whole ? whole + ' ' : '') + numr + '/' + den + s;
  }

  const formatSize = (w, h) => (w && h ? formatInches(w) + ' × ' + formatInches(h) : '—');

  window.CoverGeometry = {
    CENTER_GAP, GATEFOLD_ALLOWANCE, BINDINGS, INTERIORS, CORES,
    bindingType, panelLabels, bindingFor, rowInUse, compute, formatInches, formatSize, num,
  };
})();
