// ── Print images: smaller copies of the art for Save Proof / Save Production Art ──
// On screen the art is the full-resolution PNG from psd-import.js. Chrome puts
// PNGs into the PDF losslessly, which is what pushed proofs past the 20 MB
// email limit. Just before printing, each image in #print-pages is swapped
// for a JPEG sized to where it actually prints:
//   • resampled to PRINT_PPI at its printed size (the "Shown at X%" size),
//     never enlarged
//   • the sheen painted in when the page's data-polish is on (on screen it's
//     a CSS overlay, .proof-image__sheen)
//   • transparent areas filled with the Page color (--proof-bg on the page;
//     with a gradient, the part of it where the image sits, from the
//     data-page-top / data-page-bottom that Save Proof / Save Production Art put on each frame),
//     with the part of the cast shadow that falls behind the art painted in
//     when polish is on. The rest of the shadow, outside the art's box, is
//     still the CSS one (.proof-image__shadow); both use its custom
//     properties, so they meet without a seam.
// Transparent formats (PNG, WebP) aren't used: Chrome stores them uncompressed
// in the PDF, about 6× the size of the JPEG.
// Only the pixels change. The printed size still comes from the --img-w /
// --img-h values fitImages() set in inches, so "Shown at X%" stays exact.
// The on-screen images are untouched.
//
// In Angular: a small service called by the Save Proof and Save Production Art handlers.

(function () {
  'use strict';

  const PRINT_PPI = 300;       // pixels per printed inch
  const JPEG_QUALITY = 0.85;   // 0–1

  // Same as .proof-image__sheen in bindery-proofing.css: [position, rgba]
  const SHEEN_STOPS = [
    [0, 'rgba(255, 255, 255, 0.14)'],
    [0.4, 'rgba(255, 255, 255, 0)'],
    [0.55, 'rgba(0, 0, 0, 0)'],
    [1, 'rgba(0, 0, 0, 0.14)'],
  ];

  const cache = new Map();     // "url|w×h|polish" → print copy URL, reused between saves

  // The shadow's settings, read from .proof-image__shadow's custom properties
  function shadowSettings(fig) {
    const cs = getComputedStyle(fig.querySelector('.proof-image__shadow'));
    const prop = name => cs.getPropertyValue(name).trim();
    return {
      height: parseFloat(prop('--shadow-height')),
      angle: parseFloat(prop('--shadow-angle')) * Math.PI / 180,   // deg → radians
      near: prop('--shadow-near'),
      far: prop('--shadow-far'),
      blur: parseFloat(prop('--shadow-blur')),
    };
  }

  // Paints the cast shadow into ctx (w × h), the way the CSS draws it:
  // the art's shape filled with the near → far gradient, squashed and slanted
  // from the bottom center, then blurred. Drawn on a larger canvas first so the
  // blur also takes in the shadow just outside the art's box.
  function paintShadow(ctx, img, w, h, s) {
    const blur = h * s.blur;
    const pad = Math.ceil(blur * 3);

    const shape = document.createElement('canvas');
    shape.width = w;
    shape.height = h;
    const sctx = shape.getContext('2d');
    const fill = sctx.createLinearGradient(0, h, 0, 0);
    fill.addColorStop(0, s.near);
    fill.addColorStop(1, s.far);
    sctx.fillStyle = fill;
    sctx.fillRect(0, 0, w, h);
    sctx.globalCompositeOperation = 'destination-in';   // keep it only where the art is
    sctx.drawImage(img, 0, 0, w, h);

    const cast = document.createElement('canvas');
    cast.width = w + 2 * pad;
    cast.height = h + 2 * pad;
    const cctx = cast.getContext('2d');
    // skewX(angle) scaleY(height) around the bottom center, shifted by pad
    const k = Math.tan(s.angle) * s.height;
    cctx.setTransform(1, 0, k, s.height, pad - k * h, pad + h * (1 - s.height));
    cctx.drawImage(shape, 0, 0);

    ctx.save();
    ctx.filter = 'blur(' + blur + 'px)';
    ctx.drawImage(cast, -pad, -pad);
    ctx.restore();
  }

  // The page's background as the image's canvas sees it. Solid: the color.
  // Gradient: the page's gradient, laid over the whole page's height in this
  // canvas's coordinates, so the image gets the part behind it.
  function backgroundFill(ctx, h, bg) {
    if (!bg.end) return bg.top;
    const span = bg.pageBottom - bg.pageTop;
    if (!(span > 0)) return bg.top;
    const y0 = -bg.pageTop / span * h;          // the page's top edge
    const y1 = (1 - bg.pageTop) / span * h;     // the page's bottom edge
    const fill = ctx.createLinearGradient(0, y0, 0, y1);
    fill.addColorStop(0, bg.top);
    fill.addColorStop(bg.fadeStart, bg.top);
    fill.addColorStop(1, bg.end);
    return fill;
  }

  async function printCopy(url, widthIn, heightIn, polish, bg, shadow) {
    const img = new Image();
    img.src = url;
    await img.decode();

    // Scale down to PRINT_PPI at the printed size; never up
    const s = Math.min(1, (widthIn * PRINT_PPI) / img.naturalWidth, (heightIn * PRINT_PPI) / img.naturalHeight);
    const w = Math.max(1, Math.round(img.naturalWidth * s));
    const h = Math.max(1, Math.round(img.naturalHeight * s));

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, w, h);

    // Sheen, only where the art is
    if (polish) {
      const sheen = ctx.createLinearGradient(0, 0, 0, h);
      SHEEN_STOPS.forEach(([at, color]) => sheen.addColorStop(at, color));
      ctx.globalCompositeOperation = 'source-atop';
      ctx.fillStyle = sheen;
      ctx.fillRect(0, 0, w, h);
    }

    // Behind the art: the cast shadow (polish on), then the Page color (JPEG has no transparency)
    ctx.globalCompositeOperation = 'destination-over';
    if (shadow) paintShadow(ctx, img, w, h, shadow);
    ctx.fillStyle = backgroundFill(ctx, h, bg);
    ctx.fillRect(0, 0, w, h);

    const jpeg = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', JPEG_QUALITY));
    if (!jpeg) return url;
    return URL.createObjectURL(jpeg);
  }

  // Swap every image inside `container` for its print copy
  async function prepare(container) {
    const imgs = [...container.querySelectorAll('.proof-image__img')];
    await Promise.all(imgs.map(async img => {
      const fig = img.closest('.proof-image');
      const widthIn = parseFloat(fig.style.getPropertyValue('--img-w'));
      const heightIn = parseFloat(fig.style.getPropertyValue('--img-h'));
      const url = img.getAttribute('src');
      if (!url || !widthIn || !heightIn) return;

      const page = img.closest('.proof-page');
      const polish = !page || page.dataset.polish !== 'off';
      const frame = img.closest('.proof-image__frame');
      const pageStyle = page ? getComputedStyle(page) : null;
      const bg = {
        top: (page && page.style.getPropertyValue('--proof-bg')) || '#ffffff',
        end: (page && page.style.getPropertyValue('--proof-bg-end')) || '',
        fadeStart: pageStyle ? parseFloat(pageStyle.getPropertyValue('--proof-fade-start')) / 100 || 0.6 : 0.6,
        pageTop: parseFloat(frame.dataset.pageTop) || 0,
        pageBottom: parseFloat(frame.dataset.pageBottom) || 1,
      };
      const key = url + '|' + widthIn + '×' + heightIn + '|' + polish + '|' + JSON.stringify(bg);
      const shadow = polish ? shadowSettings(fig) : null;
      if (!cache.has(key)) cache.set(key, printCopy(url, widthIn, heightIn, polish, bg, shadow).catch(() => url));
      img.src = await cache.get(key);
    }));
  }

  window.PrintImages = { prepare };
})();
