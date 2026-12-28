// ── Print images: smaller copies of the art for saved PDFs ──────────
// Adapted from Bindery Proofing's print-images.js. On screen the art is the
// full-resolution PNG, which Chrome puts into the PDF losslessly and makes it
// far too big to email. Just before printing, each image is swapped for a JPEG
// sized to where it prints, with the sheen painted in.
//
// JPEG has no transparency, so see-through areas are filled with what's behind
// the art: the page's color or gradient, and any image's cast shadow that falls
// there. The rest of each shadow is still the CSS one.
//
// Different from Bindery Proofing: 200 ppi instead of 300 (less than half the
// file size, no visible difference), and the pages here have their own gradients.
//
// Only the pixels change: printed sizes still come from the figure's width.
// In Angular: a small service called by the Save handlers.

(function () {
  'use strict';

  const PRINT_PPI = 200;       // pixels per printed inch
  const JPEG_QUALITY = 0.85;   // 0–1

  // Same as .proof-image__sheen in integrated-mcs.css: [position, rgba]
  const SHEEN_STOPS = [
    [0, 'rgba(255, 255, 255, 0.14)'],
    [0.4, 'rgba(255, 255, 255, 0)'],
    [0.55, 'rgba(0, 0, 0, 0)'],
    [1, 'rgba(0, 0, 0, 0.14)'],
  ];

  // Same as --proof-backdrop on the gradient pages in integrated-mcs.css:
  // [position, % of --proof-bg mixed into --proof-bg-end], then the pool of light
  const BACKDROP_STOPS = [[0, 100], [0.22, 95], [0.42, 58], [0.6, 22], [0.72, 5], [0.82, 0]];
  const BACKDROP_LIGHT = { rx: 0.55, ry: 0.36, color: 'rgba(255, 255, 255, 0.22)' };   // radii as a share of the page

  const cache = new Map();       // print copies by image, size and page, reused between saves
  const originals = new Map();   // the full-size images, kept so the CSS shadow has its shape when printing

  function makeCanvas(w, h) {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    return canvas;
  }

  function loadOriginal(url) {
    if (!originals.has(url)) {
      const img = new Image();
      img.src = url;
      originals.set(url, img.decode().then(() => img));
    }
    return originals.get(url);
  }

  // The page behind the art: its colors, and where the art sits on it (shares of the page)
  function pageBehind(fig) {
    const page = fig.closest('.proof-page');
    const cs = getComputedStyle(page);
    const p = page.getBoundingClientRect();
    const f = fig.querySelector('.proof-image__frame').getBoundingClientRect();
    return {
      top: cs.getPropertyValue('--proof-bg').trim() || '#ffffff',
      end: cs.getPropertyValue('--proof-bg-end').trim() || '#ffffff',
      gradient: /-gradient$/.test(page.dataset.pageStyle || ''),
      x: (f.left - p.left) / p.width,
      y: (f.top - p.top) / p.height,
      w: f.width / p.width,
      h: f.height / p.height,
    };
  }

  // Fills the canvas with its part of the page
  function paintPage(ctx, w, h, bg) {
    const pageW = w / bg.w, pageH = h / bg.h;   // the whole page, in this canvas's pixels
    ctx.save();
    ctx.fillStyle = bg.top;
    if (bg.gradient) {
      ctx.translate(-bg.x * pageW, -bg.y * pageH);
      const fill = ctx.createLinearGradient(0, 0, 0, pageH);
      BACKDROP_STOPS.forEach(([at, pct]) => fill.addColorStop(at, 'color-mix(in srgb, ' + bg.top + ' ' + pct + '%, ' + bg.end + ')'));
      ctx.fillStyle = fill;
      ctx.fillRect(0, 0, pageW, pageH);
      ctx.translate(pageW / 2, pageH / 2);
      ctx.scale(pageW * BACKDROP_LIGHT.rx, pageH * BACKDROP_LIGHT.ry);
      const light = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
      light.addColorStop(0, BACKDROP_LIGHT.color);
      light.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.fillStyle = light;
      ctx.fillRect(-1, -1, 2, 2);
    } else {
      ctx.fillRect(0, 0, w, h);
    }
    ctx.restore();
  }

  // Every cast shadow on the page, placed (in inches) from this image's corner
  function shadowsBehind(fig) {
    const at = f => f.querySelector('.proof-image__frame').getBoundingClientRect();
    const own = at(fig);
    return [...fig.closest('.proof-page').querySelectorAll('.proof-image')].map(other => {
      const box = at(other);
      return {
        url: other.querySelector('.proof-image__img').getAttribute('src'),
        x: (box.left - own.left) / 96, y: (box.top - own.top) / 96, w: box.width / 96, h: box.height / 96,
        ...shadowSettings(other),
      };
    });
  }

  // The shadow's settings, from .proof-image__shadow
  function shadowSettings(fig) {
    const el = fig.querySelector('.proof-image__shadow');
    const cs = getComputedStyle(el);
    const prop = name => cs.getPropertyValue(name).trim();
    return {
      height: parseFloat(prop('--shadow-height')),
      angle: parseFloat(prop('--shadow-angle')) * Math.PI / 180,
      near: prop('--shadow-near'),
      far: prop('--shadow-far'),
      blurIn: (parseFloat((cs.filter.match(/blur\(([\d.]+)px\)/) || [])[1]) || 0) / 96,
    };
  }

  // The cast shadow the way the CSS draws it: the art's shape, squashed and
  // slanted from its bottom center, then blurred
  function paintShadow(ctx, img, s, ppi) {
    const w = Math.round(s.w * ppi), h = Math.round(s.h * ppi);
    const blur = s.blurIn * ppi;
    const pad = Math.ceil(blur * 3);
    const shape = makeCanvas(w, h);
    const sctx = shape.getContext('2d');
    const fill = sctx.createLinearGradient(0, h, 0, 0);
    fill.addColorStop(0, s.near);
    fill.addColorStop(1, s.far);
    sctx.fillStyle = fill;
    sctx.fillRect(0, 0, w, h);
    sctx.globalCompositeOperation = 'destination-in';
    sctx.drawImage(img, 0, 0, w, h);

    const k = Math.tan(s.angle) * s.height;
    const reach = Math.ceil(k * h);   // how far the tip falls to the left of the art
    const cast = makeCanvas(w + reach + 2 * pad, h + 2 * pad);
    const cctx = cast.getContext('2d');
    cctx.setTransform(1, 0, k, s.height, pad + reach - k * h, pad + h * (1 - s.height));
    cctx.drawImage(shape, 0, 0);

    ctx.save();
    ctx.filter = 'blur(' + blur + 'px)';
    ctx.drawImage(cast, s.x * ppi - pad - reach, s.y * ppi - pad);
    ctx.restore();
  }

  async function printCopy(url, widthIn, bg, shadows) {
    const img = await loadOriginal(url);
    const scale = Math.min(1, (widthIn * PRINT_PPI) / img.naturalWidth);   // never enlarged
    const w = Math.max(1, Math.round(img.naturalWidth * scale));
    const h = Math.max(1, Math.round(img.naturalHeight * scale));

    const art = makeCanvas(w, h);
    const actx = art.getContext('2d');
    actx.imageSmoothingQuality = 'high';
    actx.drawImage(img, 0, 0, w, h);
    if (shadows) {   // client proof: the sheen, only where the art is
      const sheen = actx.createLinearGradient(0, 0, 0, h);
      SHEEN_STOPS.forEach(([at, color]) => sheen.addColorStop(at, color));
      actx.globalCompositeOperation = 'source-atop';
      actx.fillStyle = sheen;
      actx.fillRect(0, 0, w, h);
    }

    const copy = makeCanvas(w, h);
    const ctx = copy.getContext('2d');
    paintPage(ctx, w, h, bg);
    for (const s of shadows || []) paintShadow(ctx, await loadOriginal(s.url), s, w / widthIn);
    ctx.drawImage(art, 0, 0);
    const jpeg = await new Promise(resolve => copy.toBlob(resolve, 'image/jpeg', JPEG_QUALITY));
    if (!jpeg) throw new Error('No print copy');
    return URL.createObjectURL(jpeg);
  }

  // Swaps every image inside `container`, which has to be laid out (measured here)
  async function prepare(container) {
    // Measure everything first: swapping starts as soon as one copy is ready
    const jobs = [...container.querySelectorAll('.proof-image')].map(fig => {
      const img = fig.querySelector('.proof-image__img');
      return {
        fig, img, url: img.getAttribute('src'), widthIn: parseFloat(fig.style.width), bg: pageBehind(fig),
        shadows: fig.closest('.proof-page--production') ? null : shadowsBehind(fig),
      };
    }).filter(job => job.url && job.widthIn);

    await Promise.all(jobs.map(async ({ fig, img, url, widthIn, bg, shadows }) => {
      const key = JSON.stringify([url, widthIn, bg, shadows]);
      if (!cache.has(key)) cache.set(key, printCopy(url, widthIn, bg, shadows));
      try {
        img.src = await cache.get(key);
        await img.decode();
        fig.dataset.printCopy = '';   // the CSS turns the overlay sheen off
      } catch (err) {
        cache.delete(key);
        img.src = url;   // couldn't make a copy: print the original
        await img.decode().catch(() => {});
      }
    }));
  }

  window.PrintImages = { prepare };
})();
