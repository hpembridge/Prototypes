/* ==================================================================
   Cover geometry — PROTOTYPE stand-in for a Platinum service.
   Pure functions: an option's construction spec in, sizes out.
   No DOM. In Angular this becomes a CoverGeometryService (or a set of
   computed signals) that the editor and every output read.

   Rules (inches):
     • A panel's insert comes from what's on it (panel.hold): corners,
       tabs or a slide pocket, each with its own size (panel.insert).
     • Panels with no insert of their own take the size of the cover's
       binding (menu cord, ring binder, screwposts…), which has one
       insert size for the whole cover. Folded inserts use the folded size.
     • Board = insert + 2 × offsets (H left/right, V top/bottom). Offsets
       start at the type's standard ones (the Bindery Calculator's).
     • A panel with neither matches the widest board.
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

  // What can be on a panel. insert: it holds one (needs a size).
  // board: rides on an interior board, so it has carriers, a board type
  // and an interior board sheet. features: pockets, slots and pen loops
  // can go on it. one: singular, for field labels.
  const HOLDS = [
    { key: 'corners',     label: 'Corners',       one: 'Corner', insert: true, board: true, offsets: { h: 0.25, v: 0.25 } },
    { key: 'tabs',        label: 'Tabs',          one: 'Tab',    insert: true, board: true, offsets: { h: 0.25, v: 0.25 } },
    { key: 'slidePocket', label: 'Slide Pocket',  insert: true, offsets: { h: 0.25, v: 0.25 } },
    { key: 'wrapped',     label: 'Wrapped Panel', features: true },
    { key: 'lexide',      label: 'Lexide Panel',  features: true },
    { key: 'liner',       label: 'Liner' },
  ];
  const holdType = key => HOLDS.find(h => h.key === key);
  const BOARD_TYPES = ['Black Lexide', 'White Board', 'Wrapped Board'];

  // Bindings that hold inserts for the whole cover. offsets for clips,
  // bands and other are PROPOSED; the rest are the Bindery Calculator's.
  const BINDINGS = [
    { key: 'cord',      label: 'Menu Cord',   offsets: { h: 0.25, v: 0.5 } },
    { key: 'screwpost', label: 'Screwposts',  offsets: { h: 0.375, v: 0.25 } },
    { key: 'rings',     label: 'Ring Binder', offsets: { h: 0.375, v: 0.25 } },
    { key: 'clips',     label: 'Clips',       offsets: { h: 0.25, v: 0.25 } },
    { key: 'bands',     label: 'Bands',       offsets: { h: 0.25, v: 0.25 } },
    { key: 'other',     label: 'Other',       offsets: { h: 0.25, v: 0.25 } },
  ];
  const bindingType = key => BINDINGS.find(b => b.key === key);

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

  const sized = x => !!(x && num(x.w) && num(x.h));
  const holdsInsert = panel => !!holdType(panel.hold).insert;
  const panelsWith = (option, hold) => option.panels.map((p, i) => i).filter(i => option.panels[i].hold === hold);

  // Only menu cord always folds; screwposts, bands and other can
  const isFolded = b => b.type === 'cord' || (!!b.folded && ['screwpost', 'bands', 'other'].includes(b.type));
  // Horizontal opens sideways (twice as wide), vertical opens up (twice as tall)
  const flatSize = b => (b.fold === 'Vertical' ? { w: num(b.w), h: 2 * num(b.h) } : { w: 2 * num(b.w), h: num(b.h) });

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

    const covers = option.bindings.filter(sized);
    if (covers.length > 1) warnings.push(covers.map(b => bindingType(b.type).label).join(' and ') + ' both hold inserts. Pick one.');
    const cover = covers[0] || null;

    const panels = option.panels.map((p, i) => {
      const own = holdsInsert(p) && sized(p.insert);
      const from = own ? p.insert : !holdsInsert(p) ? cover : null;
      const type = own ? holdType(p.hold) : from ? bindingType(from.type) : null;
      // Gatefold: the center needs twice the flaps' H offset. A panel's own
      // fields already hold that; a cover binding has one set for all panels.
      const wide = gatefold && i === 1 ? 2 : 1;
      const half = gatefold && from === cover && cover ? GATEFOLD_WEIGHT[i] : 1;
      const off = from ? { h: num(from.hOff) * (from === cover ? wide : 1), v: num(from.vOff) } : { h: 0, v: 0 };
      const insertW = from ? num(from.w) * half : 0;
      const insertH = from ? num(from.h) : 0;
      const needW = insertW ? insertW + 2 * off.h : 0;
      const typedW = Math.max(0, num(p.width));
      return {
        label: labels[i],
        hold: p.hold,
        binding: from === cover ? cover : null,
        hasInsert: !!from,
        setOffsets: off,       // from the fields
        offsets: off,          // replaced below by what the board leaves
        standard: type ? { h: type.offsets.h * wide, v: type.offsets.v } : null,
        insertW,
        insertH,
        carriers: holdType(p.hold).board ? p.carriers.filter(sized) : [],
        needW,                 // insert + offsets
        needH: insertH ? insertH + 2 * off.v : 0,
        typedW,
        boardW: typedW || needW,
        matched: !from,        // no insert: sized from the other panels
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
      if (!p.hasInsert) return;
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


    return { labels, panels, gap, gatefold, boardH, calcH, typedH: !!typedH, tooShort, flatW: panels.some(p => p.boardW) ? x : 0, flatH: boardH, warnings };
  }

  // Whether a panel's insert sits at anything but the type's standard offsets
  function offsetIsOff(gp) {
    const differs = (a, b) => Math.abs(a - b) > 1e-6;
    return !!gp.standard && (differs(gp.offsets.h, gp.standard.h) || differs(gp.offsets.v, gp.standard.v));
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
    CENTER_GAP, GATEFOLD_WEIGHT, HOLDS, BOARD_TYPES, BINDINGS, CORES,
    holdType, bindingType, panelLabels, panelsWith, holdsInsert, sized, isFolded, flatSize,
    compute, offsetIsOff, formatInches, formatOffset, formatSize, num,
  };
})();
