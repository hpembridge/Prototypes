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
     • Board = insert + 2 × offsets (H left/right, V top/bottom). Offsets are
       the least room a type needs around its insert (the Bindery Calculator's
       standard ones). They're never edited: a bigger panel is always fine.
     • A panel with neither matches the widest board.
     • Every panel has two sides: the interior (a single panel's front) and
       the exterior (a single panel's back, panel.back). Either can hold an
       insert; the board has to fit the bigger of the two. sidesOf(option)
       lists the interiors first, then the exteriors, and the rest of the
       tool refers to a side by its place in that list.
     • Every board is cut to the tallest board's height.
     • A panel width (panel.width) or the height (option.height) can be
       typed instead. The typed size wins; the insert + offsets then only
       check it: a size under what they call for is a warning, never a block.
       The folded cover size (foldedSize) is the same widths and height.
     • Gatefold (3 panels): the two flaps add up to the center's width.
       Flaps hold half-size inserts, so the center needs twice the flaps'
       H offset (GATEFOLD_WEIGHT), set when gatefold is switched on.
       Typing one width moves the others to keep the sum (gatefoldWidths).
     • Wrapped and Lexide panels fill their board, less the cover's panel
       offsets (option.panelOffH / panelOffV), which the center or liner
       shares, so they're the same height. A size can be typed instead
       (side.size); the board then has to fit it plus the offsets.
     • Center or liner: one piece of material laid over each gap. A panel is
       covered when anything is adhered to it (a board, a slide pocket, a
       wrapped or Lexide panel). Between two
       covered panels it's a center; when it runs on over a panel with
       nothing on it, it's a liner (linerPieces). It goes CENTER_LAP under a
       covered panel, stops at the sailcloth edge of a woodshop panel, and
       otherwise ends at the offset. For drawing only, never a cut size.
     • Center gap is fixed at CENTER_GAP: a production control, not an
       input.
     • Flat cover = boards + (panels − 1) × center gap.
     • No material figuring (wrap, cut sizes, yields): that stays with
       the Bindery Calculator, which this tool feeds.
   ================================================================== */
(function () {
  'use strict';

  const CENTER_GAP = 0.75;            // production control
  const CENTER_LAP = 1;               // how far a center or liner goes under a board
  const PLAIN_OFFSET = 0.25;          // standard edge around wrapped / Lexide panels, centers and liners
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
    // Nothing on it. liner: an inside, so it's lined (a woodshop panel stays
    // bare); none: an outside, so the cover's own material shows
    { key: 'liner',       label: 'Liner' },
    { key: 'none',        label: 'Exterior' },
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
  const sidesOf = option => [...option.panels, ...option.panels.map(p => p.back)];
  const holdsSomething = side => side.hold !== 'liner' && side.hold !== 'none';

  // The centers and liners of a cover, over its interior: { name, from, to },
  // from and to being the panels each one reaches
  function linerPieces(option) {
    const n = option.panels.length;
    if (n === 1) {
      const p = option.panels[0];
      return p.core !== 'woodshop' && [p, p.back].some(s => !holdsSomething(s) && s.hold !== 'none') ? [{ name: 'Liner', from: 0, to: 0 }] : [];
    }
    const lined = i => !holdsSomething(option.panels[i]) && option.panels[i].core !== 'woodshop';
    const pieces = [];
    for (let i = 0; i < n - 1; i++) {
      const last = pieces[pieces.length - 1];
      if (last && last.to === i && lined(i)) last.to = i + 1;   // carries on across this panel
      else pieces.push({ from: i, to: i + 1 });
    }
    return pieces.map(p => {
      const under = option.panels.slice(p.from, p.to + 1);
      return { ...p, name: under.every(holdsSomething) ? 'Center' : 'Liner' };
    });
  }

  function sideLabels(option) {
    if (option.panels.length === 1) return ['Front', 'Back'];
    const labels = panelLabels(option.panels.length, option.gatefold);
    return [...labels, ...labels.map(l => l + ' (exterior)')];
  }
  // Sides (by index in sidesOf) with this on them
  const panelsWith = (option, hold) => sidesOf(option).map((s, i) => i).filter(i => sidesOf(option)[i].hold === hold);

  // Only menu cord always folds; screwposts, bands and other can
  const isFolded = b => b.type === 'cord' || (!!b.folded && ['screwpost', 'bands', 'other'].includes(b.type));
  // Horizontal opens sideways (twice as wide), vertical opens up (twice as tall).
  // A custom flat size wins, for inserts that don't fold in half
  const flatSize = b => (b.customFlat && num(b.flatW) && num(b.flatH) ? { w: num(b.flatW), h: num(b.flatH) }
    : b.fold === 'Vertical' ? { w: num(b.w), h: 2 * num(b.h) } : { w: 2 * num(b.w), h: num(b.h) });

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
    const labels = sideLabels(option);
    const gap = n > 1 ? CENTER_GAP : 0;
    const warnings = [];

    const covers = option.bindings.filter(sized);
    if (covers.length > 1) warnings.push(covers.map(b => bindingType(b.type).label).join(' and ') + ' both hold inserts. Pick one.');
    const cover = covers[0] || null;

    const sides = sidesOf(option).map((p, side) => {
      const i = side % n;   // the panel it's a side of
      const own = holdsInsert(p) && sized(p.insert);
      const from = own ? p.insert : !holdsInsert(p) && side < n ? cover : null;   // cover bindings hold on the interior
      const type = own ? holdType(p.hold) : from ? bindingType(from.type) : null;
      // Gatefold: the center needs twice the flaps' H offset. A panel's own
      // fields already hold that; a cover binding has one set for all panels.
      const wide = gatefold && i === 1 ? 2 : 1;
      const half = gatefold && from === cover && cover ? GATEFOLD_WEIGHT[i] : 1;
      const off = from ? { h: num(from.hOff) * (from === cover ? wide : 1), v: num(from.vOff) } : { h: 0, v: 0 };
      const insertW = from ? num(from.w) * half : 0;
      const insertH = from ? num(from.h) : 0;
      // A wrapped or Lexide panel's own size, when it's typed
      const covering = !!holdType(p.hold).features;
      const panelOff = { h: num(option.panelOffH), v: num(option.panelOffV) };
      const sizeW = covering ? Math.max(0, num(p.size.w)) : 0;
      const sizeH = covering ? Math.max(0, num(p.size.h)) : 0;
      const byInsertW = insertW ? insertW + 2 * off.h : 0, byInsertH = insertH ? insertH + 2 * off.v : 0;
      const byPanelW = sizeW ? sizeW + 2 * panelOff.h : 0, byPanelH = sizeH ? sizeH + 2 * panelOff.v : 0;
      const needW = Math.max(byInsertW, byPanelW);
      const typedW = Math.max(0, num(option.panels[i].width));
      return {
        label: labels[side],
        hold: p.hold,
        binding: from && from === cover ? cover : null,
        hasInsert: !!from,
        setOffsets: off,       // from the fields
        offsets: off,          // replaced below by what the board leaves
        standard: type ? { h: type.offsets.h * wide, v: type.offsets.v } : null,
        insertW,
        insertH,
        carriers: holdType(p.hold).board ? p.carriers.filter(sized) : [],
        needW,                 // insert + offsets, or a typed panel + its offsets
        needH: Math.max(byInsertH, byPanelH),
        // What that need comes from, for the warnings
        fitsW: byPanelW > byInsertW ? { size: sizeW, name: holdType(p.hold).label.toLowerCase() } : { size: insertW, name: 'insert' },
        fitsH: byPanelH > byInsertH ? { size: sizeH, name: holdType(p.hold).label.toLowerCase() } : { size: insertH, name: 'insert' },
        covering, panelOff, sizeW, sizeH,
        typedW,
        boardW: typedW || needW,
        matched: !from && !sizeW,   // no insert or typed panel: sized from the other panels
      };
    });

    // A panel's size has to suit both its sides
    const panels = sides.slice(0, n);
    const needs = panels.map((p, i) => Math.max(p.needW, sides[n + i].needW));
    panels.forEach((p, i) => {
      p.boardW = p.typedW || needs[i];
      p.matched = p.matched && sides[n + i].matched;
    });

    // boardW fills in what isn't typed; calcW is what Reset goes back to
    if (gatefold) {
      const typed = panels.map(p => p.typedW);
      const need = needs;
      gatefoldWidths(typed, need).forEach((w, i) => {
        panels[i].boardW = w;
        panels[i].calcW = gatefoldWidths(typed.map((t, k) => (k === i ? 0 : t)), need)[i];
      });
    } else {
      // Insert + offsets, or the widest other board
      const widths = panels.map(p => p.boardW);
      panels.forEach((p, i) => {
        p.calcW = needs[i] || Math.max(0, ...widths.filter((_, k) => k !== i));
        p.boardW = p.boardW || p.calcW;
      });
    }

    sides.forEach((s, i) => { s.boardW = panels[i % n].boardW; });

    const calcH = Math.max(0, ...sides.map(p => p.needH));
    const typedH = Math.max(0, num(option.height));
    const boardH = typedH || calcH;

    // Check the sizes against the insert + offsets
    const under = (size, need) => size < need - 1e-6;
    sides.forEach(p => {
      p.tooNarrow = under(p.boardW, p.needW);
      if (!p.tooNarrow) return;
      warnings.push(under(p.boardW, p.fitsW.size)
        ? p.label + ': ' + formatInches(p.boardW) + ' is too narrow for the ' + formatInches(p.fitsW.size) + ' ' + p.fitsW.name + '.'
        : p.label + ': ' + formatInches(p.boardW) + ' is under the ' + formatInches(p.needW) + ' minimum for its ' + p.fitsW.name + '.');
    });
    panels.forEach((p, i) => { p.tooNarrow = p.tooNarrow || sides[n + i].tooNarrow; });
    const tooShort = !!typedH && under(boardH, calcH);
    if (tooShort) {
      const tallest = sides.map(p => p.fitsH).reduce((a, b) => (b.size > a.size ? b : a));
      warnings.push(under(boardH, tallest.size)
        ? 'Height: ' + formatInches(boardH) + ' is too short for the ' + formatInches(tallest.size) + ' ' + tallest.name + '.'
        : 'Height: ' + formatInches(boardH) + ' is under the ' + formatInches(calcH) + ' minimum for the ' + (tallest.name === 'insert' ? 'inserts' : tallest.name) + '.');
    }

    // Outputs print the offset the board actually leaves
    sides.forEach(p => {
      p.boardH = boardH;
      if (p.covering) {
        p.panelW = p.sizeW || Math.max(0, p.boardW - 2 * p.panelOff.h);
        p.panelH = p.sizeH || Math.max(0, boardH - 2 * p.panelOff.v);
      }
      if (!p.hasInsert) return;
      p.offsets = {
        h: (p.boardW - p.insertW) / 2,
        v: typedH ? (boardH - p.insertH) / 2 : p.offsets.v,
      };
    });

    let x = 0;
    panels.forEach((p, i) => {
      p.x = x;
      x += p.boardW + (i < n - 1 ? gap : 0);
    });

    if (gatefold) {
      const flaps = panels[0].boardW + panels[2].boardW;
      if (Math.abs(flaps - panels[1].boardW) > 1e-6) {
        warnings.push('Gatefold: the flaps add up to ' + formatInches(flaps) + ', but the center is ' + formatInches(panels[1].boardW) + '.');
      }
    }


    return { labels: panelLabels(n, gatefold), panels, sides, gap, gatefold, boardH, calcH, typedH: !!typedH, tooShort, flatW: panels.some(p => p.boardW) ? x : 0, flatH: boardH, warnings };
  }

  // Whether a side has less room around its insert than the type needs
  function offsetIsShort(gp) {
    const under = (a, b) => a < b - 1e-6;
    return gp.hasInsert && !!gp.standard && (under(gp.offsets.h, gp.standard.h) || under(gp.offsets.v, gp.standard.v));
  }

  // The cover's footprint when it's folded: its widest panel (a gatefold's center) and its height
  const foldedSize = geo => ({ w: geo.gatefold ? geo.panels[1].boardW : Math.max(0, ...geo.panels.map(p => p.boardW)), h: geo.boardH });

  // Inches as decimals: 19.5"
  function formatInches(n) {
    return n ? Number(n.toFixed(4)) + '"' : '—';
  }

  // Offsets can be 0 or, under a typed size that's too small, negative
  const formatOffset = n => (Math.abs(n) < 1e-6 ? '0"' : n < 0 ? '−' + formatInches(-n) : formatInches(n));

  /* --- Interior features ---------------------------------------------
     Where one sits on its wrapped or Lexide panel, in inches from that
     panel's top left. f holds what's typed; blank is the starting size.
       angled    as wide as the panel, on its bottom edge. h: the high side,
                 low: the low side, edge: which side is high (outer edge)
       flat      as wide as the panel, on its bottom edge. h: its height
       ccPocket  fixed size, placed by right and top (blank = centered)
       slit      the same, and it turns (rot, degrees)
       loop      fixed size, sticks out from the panel's edge (outer edge
                 unless edge says otherwise), placed by top */
  const SLIT = { w: 17.78 / 72, h: 161.56 / 72 };     // assets/SVG/CC Slit.svg at 72 per inch
  const PEN_LOOP = { w: 0.5, h: 0.8 };
  const CC_POCKET = { w: 1.6, h: 1.7 };               // TO CONFIRM: from an old Photoshop library
  const ANGLED = { high: 180 / 288, low: 72 / 288 };  // assets/SVG/Angled Pocket.svg, as a share of the width; PROPOSED start
  const FLAT_POCKET = 4;                              // PROPOSED start
  const FEATURE_OFFSET = 0.25;                        // a new slit or CC pocket, from the top and right

  const eighth = v => Math.round(v * 8) / 8;
  // A turned slit takes up this much room (its ends are round)
  function slitSize(rot) {
    const a = num(rot) * Math.PI / 180, run = SLIT.h - SLIT.w;
    return { w: run * Math.abs(Math.sin(a)) + SLIT.w, h: run * Math.abs(Math.cos(a)) + SLIT.w };
  }

  function featureBox(shape, f, panel, outer) {
    if (shape === 'angled') {
      const high = num(f.h) || eighth(panel.w * ANGLED.high);
      const low = f.low === '' ? Math.min(high, eighth(panel.w * ANGLED.low)) : num(f.low);
      const h = Math.max(high, low);
      return { x: 0, y: panel.h - h, w: panel.w, h, high, low, highSide: f.edge || outer };
    }
    if (shape === 'flat') {
      const h = num(f.h) || FLAT_POCKET;
      return { x: 0, y: panel.h - h, w: panel.w, h, high: h };
    }
    if (shape === 'loop') {
      const edge = f.edge || outer;
      return { ...PEN_LOOP, edge, x: edge === 'left' ? -PEN_LOOP.w : panel.w, y: f.top === '' ? (panel.h - PEN_LOOP.h) / 2 : num(f.top) };
    }
    const { w, h } = shape === 'slit' ? slitSize(f.rot) : CC_POCKET;
    return {
      w, h, rot: shape === 'slit' ? num(f.rot) : 0,
      x: f.right === '' ? (panel.w - w) / 2 : panel.w - num(f.right) - w,
      y: f.top === '' ? (panel.h - h) / 2 : num(f.top),
    };
  }

  // Whether it stays on its panel (a pen loop: along the edge it's attached to)
  function featureFits(box, panel) {
    const by = 1e-3;
    return box.y >= -by && box.y + box.h <= panel.h + by && (!!box.edge || (box.x >= -by && box.x + box.w <= panel.w + by));
  }

  // The edge away from the spine, looking at that side. A panel between two
  // spines (the center of three) has none: right.
  function outerEdge(option, side) {
    const n = option.panels.length, i = side % n;
    const left = side < n ? i === 0 : i === n - 1;
    return n > 1 && left ? 'left' : 'right';
  }

  const formatSize = (w, h) => (w && h ? Number(w.toFixed(4)) + ' x ' + Number(h.toFixed(4)) : '—');   // 8.5 x 11

  window.CoverGeometry = {
    CENTER_GAP, GATEFOLD_WEIGHT, HOLDS, BOARD_TYPES, BINDINGS, CORES,
    holdType, bindingType, panelLabels, sideLabels, sidesOf, holdsSomething, linerPieces, CENTER_LAP, PLAIN_OFFSET, SLIT, FEATURE_OFFSET, slitSize, featureBox, featureFits, outerEdge, panelsWith, holdsInsert, sized, isFolded, flatSize,
    compute, offsetIsShort, foldedSize, formatInches, formatOffset, formatSize, num,
  };
})();
