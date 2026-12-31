// ── Artwork file: a decoration's size and place, read from its art ──
// Turns an Illustrator, PDF, Photoshop or PNG file into
//   { name, kind, url, boardW, boardH, x, y, w, h, warnings: [] }
// in inches. board = the artboard (Illustrator) or document (Photoshop);
// x, y = the art's top left corner on it. url is a picture of just the art,
// in magenta (for position only).
// Throws an Error with a message for the user.
//
// Illustrator files are PDFs inside, unless "Create PDF Compatible File" was
// off when saving. pdf.js (vendor/pdfjs-5.4.296) draws the first artboard, and
// what's drawn gives the art's bounds. Illustrator also writes the exact bounds
// in the file (ArtBox); those are used when they agree with what's drawn, so
// an empty path or stray point can't make the art look bigger than it is.
// Photoshop files go through psd-import.js; the art is what isn't transparent.
//
// In Angular: part of the artwork import service.

(function () {
  'use strict';

  const PDFJS = new URL('../vendor/pdfjs-5.4.296/', document.currentScript.src).href;
  const DRAW_PPI = 200;          // for finding the edges
  const MAX_DRAW = 5000;         // pixels, longest side
  const PREVIEW_MAX = 1200;      // pixels, longest side of the picture kept
  const FPO_COLOR = [214, 0, 110];   // magenta; no token for it (HANDOFF-DECISIONS.md #74)
  const MAX_TINT = 0.7;          // how light the lightest color in the art gets
  const AGREE = 0.03;            // inches
  const isPdf = name => /\.(ai|pdf)$/i.test(name);

  let pdfjsLoading = null;
  function loadPdfjs() {   // only when the first Illustrator file is added
    if (!pdfjsLoading) {
      pdfjsLoading = import(PDFJS + 'pdf.min.js').then(lib => {
        lib.GlobalWorkerOptions.workerSrc = PDFJS + 'pdf.worker.min.js';
        return lib;
      }).catch(err => { pdfjsLoading = null; throw err; });
    }
    return pdfjsLoading;
  }

  function makeCanvas(w, h) {
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(w));
    canvas.height = Math.max(1, Math.round(h));
    return canvas;
  }

  // The art's edges in pixels: what isn't transparent. With no transparency at
  // all, what isn't the background color (the same in all four corners).
  // → { x, y, w, h, solid: 'background' | 'full' | '' } or null when it's blank
  function inkBounds(canvas) {
    const { width: w, height: h } = canvas;
    const data = canvas.getContext('2d').getImageData(0, 0, w, h).data;
    const alphaAt = i => data[i * 4 + 3];
    const corners = [0, w - 1, (h - 1) * w, h * w - 1];
    let clear = false;
    for (let i = 3; i < data.length && !clear; i += 4) clear = data[i] < 250;
    const near = (i, j) => [0, 1, 2].every(c => Math.abs(data[i * 4 + c] - data[j * 4 + c]) <= 12);
    if (!clear && !corners.every(c => near(c, 0))) return { x: 0, y: 0, w, h, solid: 'full' };
    const isInk = clear ? i => alphaAt(i) > 8 : i => !near(i, 0);
    let x0 = w, y0 = h, x1 = -1, y1 = -1;
    for (let y = 0, i = 0; y < h; y++) {
      for (let x = 0; x < w; x++, i++) {
        if (!isInk(i)) continue;
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        y1 = y;
      }
    }
    return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1, solid: clear ? '' : 'background' };
  }

  // The art on its own, small enough for the drawing, all in magenta: it's for
  // position only, and light or white art still shows. Art in one color is solid;
  // with more than one, lighter colors get a lighter tint so shapes inside it read.
  async function pictureOf(canvas, box) {
    const s = Math.min(1, PREVIEW_MAX / Math.max(box.w, box.h));
    const out = makeCanvas(box.w * s, box.h * s);
    const ctx = out.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(canvas, box.x, box.y, box.w, box.h, 0, 0, out.width, out.height);
    const picture = ctx.getImageData(0, 0, out.width, out.height), data = picture.data;
    if (box.solid === 'background') {   // the background color goes, softly at the art's edges
      const bg = canvas.getContext('2d').getImageData(0, 0, 1, 1).data;
      for (let i = 0; i < data.length; i += 4) {
        const off = Math.max(...[0, 1, 2].map(c => Math.abs(data[i + c] - bg[c])));
        data[i + 3] = Math.min(255, Math.max(0, off - 12) * 4);
      }
    }
    const lightness = i => 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    let dark = 255, light = 0;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] < 250) continue;   // soft edges aren't a color of their own
      dark = Math.min(dark, lightness(i));
      light = Math.max(light, lightness(i));
    }
    const range = light - dark;
    for (let i = 0; i < data.length; i += 4) {
      const tint = range > 40 ? Math.min(1, Math.max(0, (lightness(i) - dark) / range)) * MAX_TINT : 0;
      FPO_COLOR.forEach((v, c) => { data[i + c] = v + (255 - v) * tint; });
    }
    ctx.putImageData(picture, 0, 0);
    const blob = await new Promise(resolve => out.toBlob(resolve, 'image/png'));
    return { url: URL.createObjectURL(blob) };
  }

  // Every ArtBox in the file, in points from the bottom left
  function artBoxes(bytes) {
    const text = new TextDecoder('latin1').decode(bytes);
    return [...text.matchAll(/\/ArtBox\s*\[([^\]]+)\]/g)].map(m => m[1].trim().split(/\s+/).map(Number)).filter(b => b.length === 4 && b.every(isFinite));
  }

  async function readPdf(file) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const resave = file.name + ' was saved without PDF content, so it can’t be read here. In Illustrator, save it again with “Create PDF Compatible File” checked.';
    if (!new TextDecoder('latin1').decode(bytes.subarray(0, 1024)).includes('%PDF')) throw new Error(resave);
    const boxes = artBoxes(bytes);   // before pdf.js takes the bytes
    const lib = await loadPdfjs();
    const task = lib.getDocument({ data: bytes, wasmUrl: PDFJS + 'wasm/', iccUrl: PDFJS + 'iccs/', isEvalSupported: false });
    try {
      const pdf = await task.promise.catch(err => { throw new Error(file.name + ' couldn’t be opened. (' + err.message + ')'); });
      const page = await pdf.getPage(1);
      const words = (await page.getTextContent()).items.map(t => t.str).join('');
      if (/without\s*PDF\s*Content/i.test(words)) throw new Error(resave);

      const size = page.getViewport({ scale: 1 });   // points
      const board = { w: size.width / 72, h: size.height / 72 };
      const ppi = Math.min(DRAW_PPI, MAX_DRAW / Math.max(board.w, board.h));
      const viewport = page.getViewport({ scale: ppi / 72 });
      const canvas = makeCanvas(viewport.width, viewport.height);
      await page.render({ canvas: null, canvasContext: canvas.getContext('2d'), viewport, background: 'rgba(0,0,0,0)' }).promise;
      const ink = inkBounds(canvas);
      if (!ink) throw new Error(file.name + ' has nothing on its ' + (pdf.numPages > 1 ? 'first artboard.' : 'artboard.'));

      const drawn = { x: ink.x / ppi, y: ink.y / ppi, w: ink.w / ppi, h: ink.h / ppi };
      const unit = (page.userUnit || 1) / 72, [left, , , top] = page.view;
      const exact = page.rotate ? null : boxes.map(([x0, y0, x1, y1]) => ({ x: (x0 - left) * unit, y: (top - y1) * unit, w: (x1 - x0) * unit, h: (y1 - y0) * unit }))
        .find(b => ['x', 'y', 'w', 'h'].every(k => Math.abs(b[k] - drawn[k]) <= AGREE));
      return {
        board, box: exact || drawn, kind: 'artboard', ...(await pictureOf(canvas, ink)),
        warnings: pdf.numPages > 1 ? ['This file has ' + pdf.numPages + ' artboards. The first one was used.'] : [],
      };
    } finally {
      task.destroy();
    }
  }

  async function readImage(file) {
    const image = await window.ImageImport.read(file);
    const img = new Image();
    img.src = image.url;
    await img.decode();
    const canvas = makeCanvas(img.naturalWidth, img.naturalHeight);
    canvas.getContext('2d').drawImage(img, 0, 0);
    URL.revokeObjectURL(image.url);
    const ink = inkBounds(canvas);
    if (!ink) throw new Error(file.name + ' looks blank.');
    const ppi = canvas.width / image.widthIn;
    const warnings = [...image.warnings];
    if (/\.png$/i.test(file.name)) warnings.push('PNG files don’t say how big they are, so ' + image.ppi + ' ppi was used. Check the size.');
    if (ink.solid === 'background') warnings.push('This file has a solid background. It was left out of the size.');
    if (ink.solid === 'full') warnings.push('The art fills the whole document, so the size is the document’s.');
    return {
      board: { w: image.widthIn, h: image.heightIn }, kind: 'document',
      box: { x: ink.x / ppi, y: ink.y / ppi, w: ink.w / ppi, h: ink.h / ppi },
      ...(await pictureOf(canvas, ink)), warnings,
    };
  }

  const round = v => Math.round(v * 10000) / 10000;

  window.ArtworkFile = {
    accepts: file => isPdf(file.name) || /\.(psd|png)$/i.test(file.name),
    isIllustrator: file => isPdf(file.name),
    async read(file) {
      const { board, box, kind, url, warnings } = await (isPdf(file.name) ? readPdf(file) : readImage(file));
      return { name: file.name, kind, url, boardW: round(board.w), boardH: round(board.h), x: round(box.x), y: round(box.y), w: round(box.w), h: round(box.h), warnings };
    },
  };
})();
