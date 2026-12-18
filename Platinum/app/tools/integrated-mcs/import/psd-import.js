// ── Image import: PSD (via ag-psd), PNG, JPG ──
// Turns a dropped file into something the proof page can show:
//   { name, url, widthIn, heightIn, warnings: [] }
// or throws an Error with a message for the user.
//
// PSDs: only the flattened preview Photoshop stores in the file is read.
// The layer data is skipped *without being downloaded* (readPreview below),
// which matters on the shared file server, where the read is most of the wait.
// Add ?fullread to the page URL to read whole files instead (for comparing).
// Each PSD's timings are logged to the console as [psd-import]. Checks:
//   • No flattened preview (saved without Maximize Compatibility) → refused
//   • CMYK → converted to RGB with the color profile embedded in the file
//     (cmyk-convert.js, Little CMS), matching Photoshop. With no embedded profile,
//     or if that fails, ag-psd's simple formula is kept (shows too dark) and a
//     warning says so. Lab, Duotone, Multichannel → ag-psd refuses them, and its
//     message is passed on
//   • 16/32-bit → shown, with a warning
// Physical size comes from the file's resolution, so images keep their
// real proportions to each other.

(function () {
  'use strict';

  const COLOR_MODES = { 0: 'Bitmap', 1: 'Grayscale', 2: 'Indexed', 3: 'RGB', 4: 'CMYK', 7: 'Multichannel', 8: 'Duotone', 9: 'Lab' };
  const DEFAULT_PPI = 300;  // when a PNG/JPG (or PSD) doesn't say

  const baseName = file => file.name.replace(/\.[^.]+$/, '');

  function canvasToUrl(canvas) {
    return new Promise((resolve, reject) => {
      canvas.toBlob(blob => blob ? resolve(URL.createObjectURL(blob)) : reject(new Error('Couldn’t draw the image.')), 'image/png');
    });
  }

  const FULL_READ = new URLSearchParams(location.search).has('fullread');
  const MB = n => (n / 1048576).toFixed(1) + ' MB';

  // PSD header: "8BPS", version, 6 reserved, channels, height, width, depth, color mode
  function readHeader(buffer) {
    const v = new DataView(buffer);
    if (buffer.byteLength < 26 || v.getUint32(0) !== 0x38425053) return null;   // "8BPS"
    return { bitsPerChannel: v.getUint16(22), colorMode: v.getUint16(24) };
  }

  // The ICC color profile embedded in the PSD (image resource 1039), or null.
  // Image resources: length, then blocks of "8BIM" · id · padded name · size · data (padded to even).
  function readIccProfile(buffer) {
    const v = new DataView(buffer);
    let at = 26;
    at += 4 + v.getUint32(at);   // skip the color mode data
    const end = at + 4 + v.getUint32(at);
    at += 4;
    while (at + 12 <= end) {
      if (v.getUint32(at) !== 0x3842494D) return null;   // "8BIM"
      const id = v.getUint16(at + 4);
      at += 6 + ((v.getUint8(at + 6) + 2) & ~1);   // id + name (Pascal string, padded to even)
      const size = v.getUint32(at);
      at += 4;
      if (id === 1039) return new Uint8Array(buffer, at, size);
      at += size + (size & 1);
    }
    return null;
  }

  // Bytes start–end of the file (only those bytes are read from disk / the server)
  const readBytes = (file, start, end) => file.slice(start, end).arrayBuffer();

  // A PSD is laid out as:
  //   header (26) · color mode data · image resources · LAYER DATA · flattened preview
  // Each section but the last starts with its length, so the layer data can be
  // stepped over. Reads the small sections and the preview, then joins them into
  // a PSD with an empty layer section for ag-psd. Layered files are mostly layer
  // data, so this reads far less; a flattened file reads about the same.
  // → { buffer, globalAlpha, bytesRead }
  async function readPreview(file) {
    let v = new DataView(await readBytes(file, 0, 30));
    if (v.byteLength < 30 || v.getUint32(0) !== 0x38425053) throw new Error('not a PSD');
    const large = v.getUint16(4) === 2;   // PSB: 8-byte lengths for the layer section
    const lenSize = large ? 8 : 4;
    const resStart = 30 + v.getUint32(26);   // after the color mode data

    v = new DataView(await readBytes(file, resStart, resStart + 4));
    const layerStart = resStart + 4 + v.getUint32(0);   // after the image resources

    // Layer section length, its layer-info length, and the layer count. A negative
    // count means the preview's first extra channel is its transparency.
    v = new DataView(await readBytes(file, layerStart, layerStart + 2 * lenSize + 2));
    const readLen = at => large ? v.getUint32(at) * 4294967296 + v.getUint32(at + 4) : v.getUint32(at);
    const layerLen = readLen(0);
    const previewStart = layerStart + lenSize + layerLen;
    if (previewStart > file.size) throw new Error('layer section runs past the end of the file');
    const globalAlpha = layerLen >= lenSize + 2 && readLen(lenSize) >= 2 && v.getInt16(2 * lenSize) < 0;

    const [head, preview] = await Promise.all([
      readBytes(file, 0, layerStart),
      readBytes(file, previewStart, file.size),
    ]);
    const out = new Uint8Array(layerStart + lenSize + preview.byteLength);
    out.set(new Uint8Array(head), 0);
    // the layer section's length stays 0 (empty)
    out.set(new Uint8Array(preview), layerStart + lenSize);
    return { buffer: out.buffer, globalAlpha, bytesRead: layerStart + preview.byteLength + 2 * lenSize + 36 };
  }

  async function importPsd(file) {
    const t0 = performance.now();
    let buffer, globalAlpha = false, bytesRead = file.size, how = 'full';
    if (!FULL_READ) {
      try {
        ({ buffer, globalAlpha, bytesRead } = await readPreview(file));
        how = 'preview';
      } catch (err) {
        console.warn('[psd-import] ' + file.name + ': preview-only read failed, reading the whole file. (' + err.message + ')');
      }
    }
    if (!buffer) buffer = await file.arrayBuffer();
    const t1 = performance.now();

    const header = readHeader(buffer);
    if (!header) throw new Error(file.name + ' isn’t a valid PSD file.');
    const headerMode = COLOR_MODES[header.colorMode] || 'Unknown';

    let psd;
    try {
      psd = window.agPsd.readPsd(buffer, { skipLayerImageData: true, skipThumbnail: true, globalAlpha });
    } catch (err) {
      throw new Error(file.name + ' couldn’t be read as a PSD. (' + err.message + ')');
    }
    const t2 = performance.now();

    const res = psd.imageResources || {};

    // Saved without Maximize Compatibility: the stored preview is blank
    if (res.versionInfo && res.versionInfo.hasRealMergedData === false) {
      throw new Error(file.name + ' was saved without Maximize Compatibility, so it has no flattened preview. ' +
        'Re-save it in Photoshop with that option on, or export a PNG.');
    }
    if (!psd.canvas) {
      throw new Error(file.name + ' has no flattened preview to show.');
    }

    const warnings = [];
    const mode = headerMode;
    if (header.bitsPerChannel > 8) warnings.push(header.bitsPerChannel + '-bit file: shown at 8-bit.');

    // Physical size from the PSD's resolution (PPCM → PPI)
    const ri = res.resolutionInfo;
    let ppi = ri ? ri.horizontalResolution : 0;
    if (ri && ri.horizontalResolutionUnit === 'PPCM') ppi *= 2.54;
    if (!ppi) {
      ppi = DEFAULT_PPI;
      warnings.push('No resolution saved in the file; assumed ' + DEFAULT_PPI + ' ppi, so the size may be wrong.');
    }

    // CMYK: redo ag-psd's RGB conversion with the file's own color profile
    if (header.colorMode === 4 && psd.cmykImageData) {
      const icc = readIccProfile(buffer);
      if (!icc) {
        warnings.push('No color profile in this CMYK file, so colors may look darker than print.');
      } else {
        try {
          const profile = await window.CmykConvert.paint(psd.canvas, psd.cmykImageData, icc);
          console.info('[psd-import] ' + file.name + ' · CMYK converted with ' + profile);
        } catch (err) {
          console.warn('[psd-import] ' + file.name + ': CMYK conversion with the file’s profile failed. (' + err.message + ')');
          warnings.push('CMYK colors couldn’t be converted with the file’s color profile, so they may look darker than print.');
        }
      }
    }

    const url = await canvasToUrl(psd.canvas);
    const t3 = performance.now();
    console.info('[psd-import] ' + file.name + ' · ' + how + ' read: ' + MB(bytesRead) + ' of ' + MB(file.size) +
      ' in ' + Math.round(t1 - t0) + ' ms · decode ' + Math.round(t2 - t1) + ' ms · encode ' + Math.round(t3 - t2) +
      ' ms · total ' + Math.round(t3 - t0) + ' ms');

    return {
      name: baseName(file),
      url,
      widthIn: psd.width / ppi,
      heightIn: psd.height / ppi,
      ppi: Math.round(ppi),
      colorMode: mode,
      warnings,
    };
  }

  // PNG / JPG: browsers don't expose the file's resolution, so 300 ppi is assumed
  // unless the name says otherwise (e.g. "cover@150.png").
  function importBitmap(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        const m = file.name.match(/@(\d{2,4})(?:ppi|dpi)?\./i);
        const ppi = m ? Number(m[1]) : DEFAULT_PPI;
        resolve({
          name: baseName(file).replace(/@\d+(ppi|dpi)?$/i, ''),
          url,
          widthIn: img.naturalWidth / ppi,
          heightIn: img.naturalHeight / ppi,
          ppi,
          colorMode: 'RGB',
          warnings: [],   // 300 ppi is assumed without a note; @150 etc. in the name overrides it
        });
      };
      img.onerror = () => reject(new Error(file.name + ' couldn’t be opened as an image.'));
      img.src = url;
    });
  }

  window.ImageImport = {
    readPreview,   // exposed for testing
    accepts: file => /\.(psd|png|jpe?g)$/i.test(file.name),
    read(file) {
      if (/\.psd$/i.test(file.name)) return importPsd(file);
      if (/\.(png|jpe?g)$/i.test(file.name)) return importBitmap(file);
      return Promise.reject(new Error(file.name + ' isn’t a PSD, PNG or JPG.'));
    },
  };
})();
