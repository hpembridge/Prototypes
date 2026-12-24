// ── Print images: smaller copies of the art for saved PDFs ──────────
// Adapted from Bindery Proofing's print-images.js. On screen the art is the
// full-resolution PNG, which Chrome puts into the PDF losslessly and makes it
// far too big to email. Just before printing, each image is swapped for a JPEG
// at 300 pixels per printed inch, with the sheen painted in.
//
// Different from Bindery Proofing: transparent art keeps its shape with a small
// CSS mask instead of being filled with the page color, so it sits cleanly on
// the gradient pages. The cast shadow stays CSS and uses the same mask.
//
// Only the pixels change: printed sizes still come from the figure's width.
// In Angular: a small service called by the Save handlers.

(function () {
  'use strict';

  const PRINT_PPI = 300;       // pixels per printed inch
  const JPEG_QUALITY = 0.85;   // 0–1

  // Same as .proof-image__sheen in integrated-mcs.css: [position, rgba]
  const SHEEN_STOPS = [
    [0, 'rgba(255, 255, 255, 0.14)'],
    [0.4, 'rgba(255, 255, 255, 0)'],
    [0.55, 'rgba(0, 0, 0, 0)'],
    [1, 'rgba(0, 0, 0, 0.14)'],
  ];

  const cache = new Map();     // "url|width|sheen" → copy, reused between saves

  function makeCanvas(w, h) {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    return canvas;
  }

  const toUrl = (canvas, type) => new Promise((resolve, reject) =>
    canvas.toBlob(blob => (blob ? resolve(URL.createObjectURL(blob)) : reject(new Error('No print copy'))), type, JPEG_QUALITY));

  function hasTransparency(ctx, w, h) {
    const data = ctx.getImageData(0, 0, w, h).data;
    for (let i = 3; i < data.length; i += 4) if (data[i] < 255) return true;
    return false;
  }

  async function printCopy(url, widthIn, sheen) {
    const img = new Image();
    img.src = url;
    await img.decode();
    const s = Math.min(1, (widthIn * PRINT_PPI) / img.naturalWidth);   // never enlarged
    const w = Math.max(1, Math.round(img.naturalWidth * s));
    const h = Math.max(1, Math.round(img.naturalHeight * s));

    const art = makeCanvas(w, h);
    const ctx = art.getContext('2d', { willReadFrequently: true });
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, w, h);

    // The art's shape on its own: solid black with the art's transparency
    let mask = '';
    if (hasTransparency(ctx, w, h)) {
      const shape = makeCanvas(w, h);
      const sctx = shape.getContext('2d');
      sctx.drawImage(art, 0, 0);
      sctx.globalCompositeOperation = 'source-in';
      sctx.fillRect(0, 0, w, h);
      mask = await toUrl(shape, 'image/png');
      // JPEG has no transparency: fill soft edges with their own color, so the
      // mask doesn't leave a dark outline
      ctx.globalCompositeOperation = 'destination-over';
      for (let i = 0; i < 6; i++) ctx.drawImage(art, 0, 0);
    }

    if (sheen) {
      const fill = ctx.createLinearGradient(0, 0, 0, h);
      SHEEN_STOPS.forEach(([at, color]) => fill.addColorStop(at, color));
      ctx.globalCompositeOperation = 'source-atop';
      ctx.fillStyle = fill;
      ctx.fillRect(0, 0, w, h);
    }
    return { src: await toUrl(art, 'image/jpeg'), mask };
  }

  // Swaps every image inside `container` (laid out, so the figures have their size)
  async function prepare(container) {
    await Promise.all([...container.querySelectorAll('.proof-image')].map(async fig => {
      const img = fig.querySelector('.proof-image__img');
      const widthIn = parseFloat(fig.style.width);
      const url = img.getAttribute('src');
      if (!url || !widthIn) return;
      const sheen = !fig.closest('.proof-page--production');
      const key = [url, widthIn, sheen].join('|');
      if (!cache.has(key)) cache.set(key, printCopy(url, widthIn, sheen).catch(() => null));
      const copy = await cache.get(key);
      if (!copy) return;   // couldn't make one: print the original
      img.src = copy.src;
      fig.dataset.printCopy = copy.mask ? 'masked' : 'solid';   // the CSS turns the overlay sheen off
      fig.style.setProperty('--img-src', copy.mask ? 'url("' + copy.mask + '")' : 'none');   // dynamic value
      await img.decode().catch(() => {});
    }));
  }

  window.PrintImages = { prepare };
})();
