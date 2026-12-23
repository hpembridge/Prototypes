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
       matches the widest board.
     • Every board is cut to the tallest board's height.
     • A panel width (panel.width) or the height (option.height) can be
       typed instead. The typed size wins; the insert + offsets then only
       check it: a size under what they call for is a warning, never a block.
     • Gatefold (3 panels): the two flaps add up to the center's width.
       Flaps hold half-size inserts, so the center needs twice the flaps'
       H offset; linked binding fields keep both ratios (GATEFOLD_WEIGHT).
       Typing one width moves the others to keep the sum (gatefoldWidths).
     • Center gap is fixed at CENTER_GAP: a production control, not an
       input.
     • Flat cover = boards + (panels − 1) × center gap.
     • No material figuring (wrap, cut sizes, yields): that stays with
       the Bindery Calculator, which this tool feeds.
   ================================================================== */
(function () {
  'use strict';

  const CENTER_GAP = 0.75;            // production control
  const GATEFOLD_WEIGHT = [0.5, 1, 0.5];   // insert width and H offset: flaps are half the center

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

  // Gatefold widths [left, center, right]: left + right = center. Typed
  // widths win; the rest follow them, or their own insert + offsets.
  function gatefoldWidths(typed, need) {
    let [l, c, r] = typed;
    const rest = (whole, part) => (whole > part ? whole - part : part);
    if (c) {
      if (!l && !r) {
        const share = need[0] && need[2] ? need[0] / (need[0] + need[2]) : 0.5;
        l = c * share;
        r = c - l;
      }
      return [l || rest(c, r), c, r || rest(c, l)];
    }
    const typedFlap = l || r;
    l = l || need[0];
    r = r || need[2];
    c = need[1];
    if (!l && !r) return [c / 2, c, c / 2];
    if (!l) l = c ? rest(c, r) : r;
    if (!r) r = c ? rest(c, l) : l;
    return [l, typedFlap || !c ? l + r : c, r];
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
      const insertW = row ? num(row.w) : 0;
      const insertH = row ? num(row.h) : 0;
      const needW = insertW ? insertW + 2 * off.h : 0;
      const typedW = Math.max(0, num(p.width));
      return {
        label: labels[i],
        binding,
        row,
        offsets: off,          // replaced below by what the board leaves
        insertW,
        insertH,
        count: row ? num(row.count) : 0,
        carriers: binding && binding.carriers ? binding.carriers.filter(c => c.panel === i && rowInUse(c)) : [],
        needW,                 // insert + offsets
        needH: insertH ? insertH + 2 * off.v : 0,
        typedW,
        boardW: typedW || needW,
        matched: !row,         // no insert of its own: sized from the other panels
      };
    });

    // boardW fills in what isn't typed; calcW is what Reset goes back to
    if (gatefold) {
      const typed = panels.map(p => p.typedW);
      const need = panels.map(p => p.needW);
      gatefoldWidths(typed, need).forEach((w, i) => {
        panels[i].boardW = w;
        panels[i].calcW = gatefoldWidths(typed.map((t, k) => (k === i ? 0 : t)), need)[i];
      });
    } else {
      // Insert + offsets, or the widest other board
      const widths = panels.map(p => p.boardW);
      panels.forEach((p, i) => {
        p.calcW = p.needW || Math.max(0, ...widths.filter((_, k) => k !== i));
        p.boardW = p.boardW || p.calcW;
      });
    }

    const calcH = Math.max(0, ...panels.map(p => p.needH));
    const typedH = Math.max(0, num(option.height));
    const boardH = typedH || calcH;
    if (!boardH || panels.some(p => !p.boardW)) warnings.push('Type the panel widths and height, or add a binding with an insert size.');

    // Check the sizes against the insert + offsets
    const under = (size, need) => size < need - 1e-6;
    panels.forEach(p => {
      p.tooNarrow = under(p.boardW, p.needW);
      if (!p.tooNarrow) return;
      warnings.push(under(p.boardW, p.insertW)
        ? p.label + ': ' + formatInches(p.boardW) + ' is too narrow for the ' + formatInches(p.insertW) + ' insert.'
        : p.label + ': ' + formatInches(p.boardW) + ' is narrower than the ' + formatInches(p.needW) + ' its insert and offsets call for.');
    });
    const tooShort = !!typedH && under(boardH, calcH);
    if (tooShort) {
      const insertH = Math.max(...panels.map(p => p.insertH));
      warnings.push(under(boardH, insertH)
        ? 'Height: ' + formatInches(boardH) + ' is too short for the ' + formatInches(insertH) + ' insert.'
        : 'Height: ' + formatInches(boardH) + ' is shorter than the ' + formatInches(calcH) + ' the inserts and offsets call for.');
    }

    // Outputs print the offset the board actually leaves
    panels.forEach(p => {
      if (!p.binding) return;
      p.offsets = {
        h: (p.boardW - p.insertW) / 2,
        v: typedH ? (boardH - p.insertH) / 2 : p.offsets.v,
      };
    });

    let x = 0;
    panels.forEach((p, i) => {
      p.boardH = boardH;
      p.x = x;
      x += p.boardW + (i < n - 1 ? gap : 0);
    });

    if (gatefold) {
      const flaps = panels[0].boardW + panels[2].boardW;
      if (Math.abs(flaps - panels[1].boardW) > 1e-6) {
        warnings.push('Gatefold: the flaps add up to ' + formatInches(flaps) + ', but the center is ' + formatInches(panels[1].boardW) + '.');
      }
    }

    (option.features || []).forEach(f => { if (!f.panels.length) warnings.push(f.name + ': pick the panels it goes on.'); });

    return { labels, panels, gap, gatefold, boardH, calcH, typedH: !!typedH, tooShort, flatW: panels.some(p => p.boardW) ? x : 0, flatH: boardH, warnings };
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

  // Offsets can be 0 or, under a typed size that's too small, negative
  const formatOffset = n => (Math.abs(n) < 1e-6 ? '0"' : n < 0 ? '−' + formatInches(-n) : formatInches(n));

  const formatSize = (w, h) => (w && h ? formatInches(w) + ' × ' + formatInches(h) : '—');

  window.CoverGeometry = {
    CENTER_GAP, GATEFOLD_WEIGHT, BINDINGS, INTERIORS, CORES,
    bindingType, panelLabels, bindingFor, rowInUse, compute, formatInches, formatOffset, formatSize, num,
  };
})();
