// ── CMYK → RGB with the file's own color profile (Little CMS, WebAssembly) ──
// ag-psd's own CMYK → RGB step is a simple formula with no color profile, and
// it shows rich, heavy-ink colors far too dark. This redoes that step the way
// Photoshop does: from the color profile embedded in the PSD to sRGB,
// relative colorimetric with black point compensation (Photoshop's defaults).
//
// Little CMS (vendor/lcms-wasm-1.0.5) is loaded the first time a CMYK file is
// imported, so RGB-only sessions never download it. lcms.js finds lcms.wasm
// next to itself.
//
// Used by psd-import.js:
//   await CmykConvert.paint(canvas, cmykPixels, iccProfileBytes)
//     cmykPixels: { width, height, data } with 5 bytes per pixel (C, M, Y, K, A),
//     as Photoshop stores them (255 = no ink). The RGB of the canvas is replaced;
//     its alpha (already worked out by ag-psd) is kept.
// Throws if Little CMS can't load or the profile can't be used, so the caller
// can keep ag-psd's version and warn.
// In Angular this would be part of the image import service.

(function () {
  'use strict';

  // Integrated MCS patch: relative to this script, not the page
  const LCMS_URL = new URL('../vendor/lcms-wasm-1.0.5/lcms.js', document.currentScript ? document.currentScript.src : location.href).href;

  // Little CMS pixel formats and settings (the package doesn't export its constants)
  const TYPE_CMYK_8_REV = 0x62021;   // CMYK, 1 byte each, 255 = no ink (how Photoshop stores CMYK)
  const TYPE_RGB_8 = 0x40019;
  const INTENT_RELATIVE_COLORIMETRIC = 1;
  const FLAG_BLACK_POINT_COMPENSATION = 0x2000;
  const INFO_DESCRIPTION = 0;

  const PIXELS_PER_CHUNK = 1000000;   // converted in strips to keep memory use down

  let lcmsLoading = null;

  function loadLcms() {
    if (!lcmsLoading) {
      lcmsLoading = import(new URL(LCMS_URL, document.baseURI).href)
        .then(mod => mod.instantiate())
        .catch(err => { lcmsLoading = null; throw err; });
    }
    return lcmsLoading;
  }

  // Converts cmyk (5 bytes per pixel) into rgba (4 bytes per pixel), leaving rgba's alpha as is.
  // → the profile's name, for logging
  function convert(lcms, cmyk, iccBytes, rgba) {
    const inProfile = lcms.cmsOpenProfileFromMem(iccBytes, iccBytes.byteLength);
    if (!inProfile) throw new Error('the color profile couldn’t be read');
    const outProfile = lcms.cmsCreate_sRGBProfile();
    let transform = 0;
    try {
      if (lcms.cmsGetColorSpaceASCII(inProfile) !== 'CMYK') throw new Error('the color profile isn’t a CMYK profile');
      const name = lcms.cmsGetProfileInfoASCII(inProfile, INFO_DESCRIPTION, 'en', 'US');
      transform = lcms.cmsCreateTransform(inProfile, TYPE_CMYK_8_REV, outProfile, TYPE_RGB_8,
        INTENT_RELATIVE_COLORIMETRIC, FLAG_BLACK_POINT_COMPENSATION);
      if (!transform) throw new Error('Little CMS couldn’t build a conversion for this profile');

      const total = cmyk.width * cmyk.height;
      const src = cmyk.data;
      const dst = rgba.data;
      for (let start = 0; start < total; start += PIXELS_PER_CHUNK) {
        const count = Math.min(PIXELS_PER_CHUNK, total - start);
        const strip = new Uint8Array(count * 4);   // C, M, Y, K without the alpha byte
        for (let i = 0, s = start * 5; i < count; i++, s += 5) {
          strip[i * 4] = src[s];
          strip[i * 4 + 1] = src[s + 1];
          strip[i * 4 + 2] = src[s + 2];
          strip[i * 4 + 3] = src[s + 3];
        }
        const rgb = lcms.cmsDoTransform(transform, strip, count);
        for (let i = 0, d = start * 4; i < count; i++, d += 4) {
          dst[d] = rgb[i * 3];
          dst[d + 1] = rgb[i * 3 + 1];
          dst[d + 2] = rgb[i * 3 + 2];
        }
      }
      return name;
    } finally {
      if (transform) lcms.cmsDeleteTransform(transform);
      lcms.cmsCloseProfile(inProfile);
      lcms.cmsCloseProfile(outProfile);
    }
  }

  // Photoshop blends see-through edge pixels with white in its flattened preview;
  // this takes the white back out (same step ag-psd does for its own version).
  function removeWhiteMatte(rgba) {
    const p = rgba.data;
    for (let i = 0; i < p.length; i += 4) {
      const a = p[i + 3];
      if (a === 0 || a === 255) continue;
      const ra = 255 / a;
      const white = 255 * (1 - ra);
      p[i] = p[i] * ra + white;
      p[i + 1] = p[i + 1] * ra + white;
      p[i + 2] = p[i + 2] * ra + white;
    }
  }

  async function paint(canvas, cmyk, iccBytes) {
    const lcms = await loadLcms();
    const ctx = canvas.getContext('2d');
    const rgba = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const name = convert(lcms, cmyk, iccBytes, rgba);
    removeWhiteMatte(rgba);
    ctx.putImageData(rgba, 0, 0);
    return name;
  }

  window.CmykConvert = { paint, convert, removeWhiteMatte };   // convert + removeWhiteMatte exposed for testing
})();
