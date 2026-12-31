// ── Options file import: .opt files from the Photoshop script ──
// photoshop/export-options.psjs flattens every option in a PSD (live effects
// and all) and packs the renders into one .opt file. This reads it back:
//
//   bytes 0–5   "BPOPT1"                     (format + version)
//   bytes 6–9   manifest length, uint32 little-endian
//   then        the manifest, UTF-8 JSON
//   then        the images (PNG), one after another
//
// Manifest:
//   {
//     "format": "bindery-proofing-options", "version": 1,
//     "scriptVersion": "1.0.0",   ← the export script's version (missing in files from before versions)
//     "source": "421482_Bank_Bourbon_All_day_board.psd", "exported": "2026-12-11T23:30:00.000Z",
//     "images": [ { "key": "LATIGO › EXTERIOR › GOLD FOIL", "label": "EXTERIOR", "type": "image/png",
//                   "ppi": 300, "width": 2700, "height": 3450, "offset": 0, "length": 8123456 }, … ],
//     "options": [ ["LATIGO › INTERIOR", "LATIGO › EXTERIOR › GOLD FOIL"], … ]   ← image keys, in order
//   }
//   offset is counted from the first byte after the manifest.
//
// Each image is cut straight out of the file (no copying, no decoding), so
// even a large .opt opens almost at once. Sizes come from the manifest's
// pixels and ppi. An image used by two options (a shared Interior) is stored
// once and both options show the same picture.
//
// Returns { source, scriptVersion, images: Map(key → { key, label, image }), options: [[key…]] }
// (scriptVersion is '' for files made before the script had a version)
// where image is the same shape psd-import.js gives:
//   { name, url, widthIn, heightIn, ppi, colorMode, warnings }
// or throws an Error with a message for the user.
//
// In Angular: part of the import service, next to the PSD reader.

(function () {
  'use strict';

  const MAGIC = 'BPOPT1';
  const HEAD = MAGIC.length + 4;   // magic + manifest length

  async function read(file) {
    if (!file.size) throw new Error(file.name + ' is empty: the Photoshop export didn’t finish. Run the script again.');
    const buffer = await file.arrayBuffer();
    const fail = () => new Error(file.name + ' isn’t an options file from the Photoshop export script.');
    if (buffer.byteLength < HEAD) throw fail();
    if (String.fromCharCode(...new Uint8Array(buffer, 0, MAGIC.length)) !== MAGIC) throw fail();

    const length = new DataView(buffer).getUint32(MAGIC.length, true);
    if (HEAD + length > buffer.byteLength) throw fail();
    let manifest;
    try { manifest = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, HEAD, length))); }
    catch (err) { throw fail(); }
    if (manifest.format !== 'bindery-proofing-options') throw fail();
    if (manifest.version > 1) throw new Error(file.name + ' was made by a newer export script. Reload the tool to get the latest version.');

    const base = HEAD + length;
    const images = new Map();
    (manifest.images || []).forEach(entry => {
      if (base + entry.offset + entry.length > buffer.byteLength) throw new Error(file.name + ' is incomplete. Export it again.');
      const blob = new Blob([new Uint8Array(buffer, base + entry.offset, entry.length)], { type: entry.type || 'image/png' });
      const ppi = entry.ppi || 300;
      images.set(entry.key, {
        key: entry.key,
        label: entry.label || '',
        image: {
          name: entry.label || '',
          url: URL.createObjectURL(blob),
          widthIn: entry.width / ppi,
          heightIn: entry.height / ppi,
          ppi,
          colorMode: 'RGB',
          warnings: [],
        },
      });
    });

    const options = (manifest.options || []).map(list => list.filter(key => images.has(key))).filter(list => list.length);
    if (!options.length) throw new Error(file.name + ' has no options in it.');
    return { source: manifest.source || file.name, scriptVersion: manifest.scriptVersion || '', images, options };
  }

  window.OptImport = {
    accepts: file => /\.opt$/i.test(file.name),
    read,
  };
})();
