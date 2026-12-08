/* ==========================================================
   Menu Field Mapper — prototype behavior
   ----------------------------------------------------------
   Reads Graffito's .idml.json (IDMS-style JSON from
   mapping/idml-to-json) and renders the real menu pages.

   1. Discover: paragraphs are grouped into patterns by their
      structure — paragraph style + the order of text, hidden
      characters, icons and "|". Text carries its character style.
      Spaces and soft returns are ignored.
   2. Map: select text in any paragraph and choose a field type.
      That paragraph becomes the example for its pattern, and the
      mapping is applied to every paragraph in the pattern.
   3. Items start at any paragraph that holds a Name.

   Rendering follows the template: tab stops + leaders from each
   paragraph style's TabList, the right indent tab as a flex: 1
   gap, and GREP styles applied as character styles.

   All visible structure lives in index.html (<template> blocks).
   This file parses data, clones templates and sets values.
   In Angular, the model + pattern engine become a service; the
   rendering becomes nested @for blocks.
   ========================================================== */

const JSON_URL = '../Graffito Menu/Graffito_Menu-240305 hp.idml.json';
const ASSET_FOLDER = '../Graffito Menu/Web/';
/* Placed PDFs/AI files → web-ready PNGs in Graffito Menu/Web */
const WEB_ASSET_FOR_LINK = { 'Front.pdf': 'BG Front.png', 'Back.pdf': 'BG Back.png' };

const ICON_CHAR = ''; // stands in for an inline graphic inside paragraph text
const SOFT_RETURN = ' ';
const TAB = '\t';
const RIGHT_INDENT_TAB = '\b';
const PIPE = '|';
const NO_CSTYLE = '[No character style]';
const DEFAULT_TAB_INTERVAL = 36; // pt, InDesign's default when a style has no stop for a tab

/* Hidden characters: real character → tray key, label, GREP code */
const HIDDEN_CHARS = {
  ' ': { key: 'soft-return', label: 'soft ↵', grep: '\\n' },
  '\t': { key: 'tab', label: 'tab', grep: '\\t' },
  '\b': { key: 'right-indent-tab', label: 'r-tab', grep: '~y' },
  '\x07': { key: 'indent-here', label: 'indent', grep: '~i' },
  ' ': { key: 'em-space', label: 'em', grep: '~m' },
  ' ': { key: 'en-space', label: 'en', grep: '~>' },
  '\xa0': { key: 'nonbreaking-space', label: 'nb', grep: '~S' },
  ' ': { key: 'nonbreaking-space-fixed', label: 'nb fixed', grep: '~s' },
  ' ': { key: 'hair-space', label: 'hair', grep: '~|' },
  ' ': { key: 'sixth-space', label: '1/6', grep: '~%' },
  ' ': { key: 'thin-space', label: 'thin', grep: '~<' },
  ' ': { key: 'quarter-space', label: '1/4', grep: '~4' },
  ' ': { key: 'third-space', label: '1/3', grep: '~3' },
  ' ': { key: 'punctuation-space', label: 'punc', grep: '~.' },
  ' ': { key: 'figure-space', label: 'fig', grep: '~/' },
  ' ': { key: 'flush-space', label: 'flush', grep: '~f' },
};
const CHAR_FOR_KEY = Object.fromEntries(Object.entries(HIDDEN_CHARS).map(([ch, d]) => [d.key, ch]));

/* Spaces and soft returns are ignored when discovering and matching patterns */
const isIgnorable = (ch) => ch === ' ' || ch === SOFT_RETURN;
/* Hidden characters that mark structure (GREP markers): everything but the soft return */
const isMarker = (ch) => Boolean(HIDDEN_CHARS[ch]) && ch !== SOFT_RETURN;

const hex = (ch) => `\\u${ch.charCodeAt(0).toString(16).padStart(4, '0')}`;
/* Space-type markers (not tabs) that sit between an icon and the text around it */
const SPACE_MARKERS = new Set(['\u2003', '\u2002', '\xa0', '\u202F', '\u200A', '\u2006', '\u2009', '\u2005', '\u2004', '\u2008', '\u2007', '\u2001']);
const isAreaFiller = (ch) => isIgnorable(ch) || SPACE_MARKERS.has(ch);
const MARKER_CLASS = Object.keys(HIDDEN_CHARS).filter(isMarker).map(hex).join('');
const GAP = '[ \\u2028]*'; // ignorable characters between parts
/* One or more icons; an icon area is that run plus the spaces / space markers around it */
const ICON_RUN = `${ICON_CHAR}(?:${GAP}${ICON_CHAR})*`;
const AREA_FILLER = `[ \\u2028${[...SPACE_MARKERS].map(hex).join('')}]*`;
const ICON_SLOT = `(?:${AREA_FILLER}${ICON_RUN}${AREA_FILLER})?`; // optional icon area, not captured

/* How each field's text is matched across the paragraphs of a pattern */
const MATCHERS = {
  text: `[^${ICON_CHAR}${MARKER_CLASS}]+?`,
  number: '\\$?\\d+(?:[.,]\\d+)?%?',
  year: '\\d{4}|NV',
  code: `[^\\s${ICON_CHAR}]+`,
  icon: ICON_RUN,
};

/* InDesign GREP metacharacters → JavaScript regex source */
const GREP_METACHARACTERS = {
  ...Object.fromEntries(Object.entries(HIDDEN_CHARS).filter(([, d]) => d.grep.startsWith('~')).map(([ch, d]) => [d.grep, hex(ch)])),
  '~a': hex(ICON_CHAR), // anchored object marker
  '\\n': hex(SOFT_RETURN), // forced line break
};

/* ---------- Element lookups ---------- */
const el = {
  pages: document.getElementById('menu-pages'),
  loadPanel: document.getElementById('load-panel'),
  fileInput: document.getElementById('file-input'),
  zoom: document.getElementById('zoom'),
  message: document.getElementById('message'),
  reset: document.getElementById('reset-button'),
  updateTemplate: document.getElementById('update-template'),
  loadLibrary: document.getElementById('load-library'),
  nextFlagged: document.getElementById('next-flagged'),
  patternGroups: document.getElementById('pattern-groups'),
  patternSummary: document.getElementById('pattern-summary'),
  fieldPanel: document.querySelector('.field-panel'),
  fieldSearch: document.getElementById('field-search'),
  fieldEmpty: document.getElementById('field-empty'),
  tray: document.querySelector('.char-tray'),
  trash: document.getElementById('trash'),
  inspectorEmpty: document.getElementById('inspector-empty'),
  inspectorBody: document.getElementById('inspector-body'),
  inspectorSelection: document.getElementById('inspector-selection'),
  inspectorFields: document.getElementById('inspector-fields'),
  inspectorItem: document.getElementById('inspector-item'),
  inspectorNoItem: document.getElementById('inspector-no-item'),
  app: document.querySelector('.mapper-app'),
  tabs: [...document.querySelectorAll('.project-tabs__tab[data-view]')],
  libraryGroups: document.getElementById('library-groups'),
  librarySummary: document.getElementById('library-summary'),
  libraryEmpty: document.getElementById('library-empty'),
};
const tpl = (id) => document.getElementById(id).content.firstElementChild;
const clone = (id) => tpl(id).cloneNode(true);
const inspector = (key) => el.inspectorBody.querySelector(`[data-inspector="${key}"]`);
const status = (key) => document.querySelector(`[data-status="${key}"]`);

/* Field definitions are read from the panel markup */
const FIELDS = new Map(
  [...document.querySelectorAll('.field-panel .chip--field')].map((chip) => [
    chip.dataset.field,
    { key: chip.dataset.field, label: chip.textContent.trim(), match: chip.dataset.match, group: chip.closest('.field-group').dataset.group },
  ])
);

/* ---------- State ---------- */
let sourceJson = null;
let model = null; // { pages, paragraphs, storyParagraphs, storyOrder, pstyles }
let patterns = new Map(); // patternId → { id, style, tokens, memberIds }
let patternOf = new Map(); // paragraphId → patternId
let mappings = new Map(); // patternId → { exampleId, ranges: [{ start, end, field }] }
let results = new Map(); // paragraphId → { status, fields }
let items = [];
let itemOf = new Map();
let activeParagraphId = null;
let activePatternId = null;
let selection = null; // { paragraphId, start, end, raw: { start, end } }
let templateChanged = false;

/* ==========================================================
   Parsing (.idml.json → pages, frames, paragraphs, styles)
   ========================================================== */

const asList = (v) => (v == null ? [] : Array.isArray(v) ? v : [v]);
const shortName = (id) => String(id || '').replace(/^(Paragraph|Character)Style\//, '').replace('$ID/', '');
const linkName = (uri) => decodeURIComponent(String(uri || '').split('/').pop());
const propText = (v) => (v && typeof v === 'object' ? v['#text'] ?? '' : v ?? '');

function parseParagraphs(story) {
  const paragraphs = [];
  asList(story.ParagraphStyleRange).forEach((psr) => {
    const style = shortName(psr['@AppliedParagraphStyle']);
    let current = newParagraph(story['@Self'], style);

    asList(psr.CharacterStyleRange).forEach((csr) => {
      const cstyle = shortName(csr['@AppliedCharacterStyle']);
      const graphics = new Map(asList(csr.Rectangle).map((r) => [r['@Self'], r]));
      // "#sequence" keeps Content / Br / inline graphics in order; without it the range is plain text
      const sequence = csr['#sequence'] || [
        ...asList(csr.Content).map((text) => ({ Content: text })),
        ...('Br' in csr ? [{ Br: null }] : []),
      ];

      for (const entry of sequence) {
        if ('Content' in entry) {
          const text = entry.Content == null ? '' : String(entry.Content);
          if (text) current.runs.push({ start: current.text.length, end: current.text.length + text.length, cstyle });
          current.text += text;
        } else if ('Br' in entry) {
          if (current.text) paragraphs.push(current);
          current = newParagraph(story['@Self'], style);
        } else {
          const graphic = graphics.get(Object.values(entry)[0]);
          const placed = graphic && ['PDF', 'Image', 'EPS'].map((k) => asList(graphic[k])[0]).find(Boolean);
          current.icons.push({ offset: current.text.length, link: linkName(placed?.Link?.['@LinkResourceURI']) });
          current.text += ICON_CHAR;
        }
      }
    });
    if (current.text) paragraphs.push(current);
  });
  paragraphs.forEach((p, i) => { p.id = `${story['@Self']}-${i}`; });
  return paragraphs;
}

function newParagraph(storyId, style) {
  return { id: '', storyId, style, text: '', runs: [], icons: [] };
}

/* ---------- Paragraph styles: tab stops + GREP styles ---------- */

function collectStyles(group, out = new Map()) {
  for (const [key, value] of Object.entries(group || {})) {
    if (key === 'ParagraphStyle') asList(value).forEach((s) => out.set(shortName(s['@Self']), s));
    else if (key.endsWith('StyleGroup')) asList(value).forEach((g) => collectStyles(g, out));
  }
  return out;
}

/** Walk the BasedOn chain until a style defines `read(style)`. */
function inherited(styles, name, read) {
  const seen = new Set();
  let current = name;
  while (current && styles.has(current) && !seen.has(current)) {
    seen.add(current);
    const style = styles.get(current);
    const value = read(style);
    if (value !== undefined) return value;
    current = shortName(propText(style.Properties?.BasedOn));
  }
  return undefined;
}

function parseTabStops(tabList) {
  return asList(tabList?.ListItem)
    .map((item) => ({
      x: Number(propText(item.Position)),
      align: propText(item.Alignment) || 'LeftAlign',
      leader: propText(item.Leader),
    }))
    .sort((a, b) => a.x - b.x);
}

/** Translate an InDesign GREP expression to a JS RegExp, or null if it can't be. */
function translateGrep(expression) {
  let source = expression;
  let flags = 'gu';
  // Leading inline modifiers like (?s) or (?i) become regex flags
  let m;
  while ((m = source.match(/^\(\?([imsx-]+)\)/))) {
    for (const f of m[1].replace(/-.*/, '')) if ('ims'.includes(f) && !flags.includes(f)) flags += f;
    source = source.slice(m[0].length);
  }
  for (const [grep, js] of Object.entries(GREP_METACHARACTERS)) source = source.split(grep).join(js);
  source = source
    .replace(/\[\[:digit:\]\]/g, '\\d')
    .replace(/\[\[:space:\]\]/g, '\\s')
    .replace(/\[\[:alpha:\]\]/g, '\\p{L}')
    .replace(/\\[<>]/g, '\\b');
  for (const attempt of [flags, flags.replace('u', '')]) {
    try {
      return new RegExp(source, attempt);
    } catch {
      // try again without the u flag, which rejects some escapes InDesign allows
    }
  }
  console.info(`GREP style not applied (can't translate): ${expression}`);
  return null;
}

function parseParagraphStyles(doc) {
  const styles = collectStyles(doc.RootParagraphStyleGroup);
  const info = new Map();
  for (const name of styles.keys()) {
    const tabList = inherited(styles, name, (s) => s.Properties?.TabList);
    const grepList = inherited(styles, name, (s) => s.Properties?.AllGREPStyles);
    const grep = asList(grepList?.ListItem)
      .map((item) => ({ regex: translateGrep(propText(item.GrepExpression)), cstyle: shortName(propText(item.AppliedCharacterStyle)) }))
      .filter((g) => g.regex);
    info.set(name, { tabStops: parseTabStops(tabList), grep });
  }
  return info;
}

/* ---------- Geometry (same approach as idms-explorer) ---------- */
const IDENTITY = [1, 0, 0, 1, 0, 0];
const parseMatrix = (s) => (s ? String(s).split(/\s+/).map(Number) : IDENTITY);
function multiply(m, p) {
  return [
    m[0] * p[0] + m[1] * p[2], m[0] * p[1] + m[1] * p[3],
    m[2] * p[0] + m[3] * p[2], m[2] * p[1] + m[3] * p[3],
    m[4] * p[0] + m[5] * p[2] + p[4], m[4] * p[1] + m[5] * p[3] + p[5],
  ];
}
function boundsOf(node, m) {
  const pts = asList(node?.Properties?.PathGeometry?.GeometryPathType?.PathPointArray?.PathPointType);
  if (!pts.length) return null;
  const xs = [];
  const ys = [];
  for (const p of pts) {
    const [x, y] = String(p['@Anchor']).split(/\s+/).map(Number);
    xs.push(x * m[0] + y * m[2] + m[4]);
    ys.push(x * m[1] + y * m[3] + m[5]);
  }
  return { left: Math.min(...xs), top: Math.min(...ys), right: Math.max(...xs), bottom: Math.max(...ys) };
}

function collectItems(node, parent, out) {
  for (const kind of ['Group', 'TextFrame', 'Rectangle']) {
    for (const child of asList(node[kind])) {
      const m = multiply(parseMatrix(child['@ItemTransform']), parent);
      if (kind === 'TextFrame') {
        out.frames.push({ id: child['@Self'], storyId: child['@ParentStory'], bounds: boundsOf(child, m) });
      } else if (kind === 'Rectangle') {
        const placed = ['PDF', 'Image', 'EPS'].map((k) => asList(child[k])[0]).find(Boolean);
        const link = linkName(placed?.Link?.['@LinkResourceURI']);
        if (WEB_ASSET_FOR_LINK[link]) out.art.push({ link, bounds: boundsOf(child, m) });
      }
      collectItems(child, m, out);
    }
  }
}

function parseModel(json) {
  const doc = json.Document;
  if (!doc) throw new Error('No "Document" key. Is this an .idml.json file?');

  const paragraphs = new Map();
  const storyParagraphs = new Map();
  asList(doc.Story).forEach((story) => {
    const list = parseParagraphs(story);
    storyParagraphs.set(story['@Self'], list);
    list.forEach((p) => paragraphs.set(p.id, p));
  });

  const pages = [];
  asList(doc.Spread).forEach((spread) => {
    const found = { frames: [], art: [] };
    collectItems(spread, IDENTITY, found);
    asList(spread.Page).forEach((page) => {
      const [t, l, b, r] = String(page['@Bounds']).split(',').map(Number);
      const width = r - l;
      const height = b - t;
      // Single page per spread, centered on the spread origin (InDesign default for Graffito)
      const shift = (bd) => bd && { left: bd.left + width / 2, top: bd.top + height / 2, right: bd.right + width / 2, bottom: bd.bottom + height / 2 };
      const frames = found.frames
        .map((f) => ({ ...f, bounds: shift(f.bounds) }))
        .filter((f) => f.bounds)
        // Reading order: by column (left edges within 36pt count as one column), then top to bottom
        .sort((a, b2) => Math.round(a.bounds.left / 36) - Math.round(b2.bounds.left / 36) || a.bounds.top - b2.bounds.top);
      pages.push({ id: page['@Self'], label: `Page ${pages.length + 1}`, width, height, frames, art: found.art.map((a) => ({ ...a, bounds: shift(a.bounds) })) });
    });
  });

  const storyOrder = pages.flatMap((p) => p.frames.map((f) => f.storyId));
  return { pages, paragraphs, storyParagraphs, storyOrder, pstyles: parseParagraphStyles(doc) };
}

/* ==========================================================
   Pattern discovery
   ========================================================== */

const cstyleAt = (p, i) => p.runs.find((r) => r.start <= i && r.end > i)?.cstyle || NO_CSTYLE;

/** Indices that belong to icon areas: icons plus the spaces / space markers touching them.
    Icon areas hold any number of icons (or none), so they're left out of pattern structure. */
function iconArea(text) {
  const area = new Set();
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] !== ICON_CHAR) continue;
    area.add(i);
    for (let j = i - 1; j >= 0 && isAreaFiller(text[j]); j -= 1) area.add(j);
    for (let j = i + 1; j < text.length && isAreaFiller(text[j]); j += 1) area.add(j);
  }
  return area;
}

/** Structure tokens: text (with its character style), hidden-character markers, icons, "|". */
function tokensOf(p) {
  const tokens = [];
  const area = iconArea(p.text);
  for (let i = 0; i < p.text.length; i += 1) {
    const ch = p.text[i];
    if (isIgnorable(ch) || area.has(i)) continue;
    let token;
    if (ch === ICON_CHAR) token = { kind: 'icon' };
    else if (isMarker(ch)) token = { kind: 'char', char: ch };
    else if (ch === PIPE) token = { kind: 'pipe' };
    else token = { kind: 'text', cstyle: cstyleAt(p, i), text: '' };
    const last = tokens[tokens.length - 1];
    if (token.kind === 'text' && last?.kind === 'text' && last.cstyle === token.cstyle) {
      last.text += ch;
      continue;
    }
    if (token.kind === 'text') token.text = ch;
    tokens.push(token);
  }
  // Price columns (a tab followed by a number) are optional, so they're left out too
  return tokens.filter((t, k) => !isPriceColumnTab(t, tokens[k + 1]) && !isPriceColumnTab(tokens[k - 1], t));
}

const NUMBER_ONLY = /^[$\d.,%]+$/;
function isPriceColumnTab(token, next) {
  return token?.kind === 'char' && token.char === TAB && next?.kind === 'text' && NUMBER_ONLY.test(next.text);
}

const tokenKey = (t) =>
  t.kind === 'text' ? (t.cstyle === NO_CSTYLE ? 'text' : `text:${t.cstyle}`) : t.kind === 'char' ? HIDDEN_CHARS[t.char].key : t.kind;
const patternIdOf = (p) => `${p.style}::${tokensOf(p).map(tokenKey).join(' ')}`;

function discoverPatterns() {
  patterns = new Map();
  patternOf = new Map();
  for (const storyId of model.storyOrder) {
    for (const p of model.storyParagraphs.get(storyId) || []) {
      const id = patternIdOf(p);
      if (!patterns.has(id)) patterns.set(id, { id, style: p.style, tokens: tokensOf(p), memberIds: [] });
      patterns.get(id).memberIds.push(p.id);
      patternOf.set(p.id, id);
    }
  }
}

/* ==========================================================
   Mapping engine
   ========================================================== */

const escapeRegExp = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Literal text between fields: ignorable characters are optional, everything else exact. */
function literalSource(text) {
  let source = '';
  for (const ch of text) {
    if (isIgnorable(ch)) {
      if (!source.endsWith(GAP)) source += GAP;
    } else {
      source += escapeRegExp(ch);
    }
  }
  return source;
}

/** The example paragraph split into field parts and the literal text between them. */
function partsOf(mapping) {
  const example = model.paragraphs.get(mapping.exampleId);
  const area = iconArea(example.text);
  const literal = (from, to) => [...example.text.slice(from, to)].filter((_, k) => !area.has(from + k)).join('');
  // Not String.trim(): it would also strip tabs, nb and hair spaces, which are markers here
  const hasContent = (text) => [...text].some((ch) => !isIgnorable(ch));
  const parts = [];
  let pos = 0;
  mapping.ranges.forEach((r, index) => {
    const text = literal(pos, r.start);
    if (hasContent(text)) parts.push({ kind: 'literal', text });
    parts.push({ kind: 'field', field: r.field, index, ...ordinalOf(mapping, index) });
    pos = r.end;
  });
  const tail = literal(pos, example.text.length);
  if (hasContent(tail)) parts.push({ kind: 'literal', text: tail });
  return parts;
}

/** Position of a field among same-field ranges in a mapping: Price 1, Price 2… */
function ordinalOf(mapping, index) {
  const field = mapping.ranges[index].field;
  const same = mapping.ranges.filter((r) => r.field === field);
  return { ordinal: same.indexOf(mapping.ranges[index]) + 1, count: same.length };
}

function fieldLabel(field, ordinal = 1, count = 1) {
  const base = field === 'icon' ? 'Icon group' : FIELDS.get(field).label;
  return count > 1 ? `${base} ${ordinal}` : base;
}

/** Two text fields with only a space between them: nothing marks where the first ends,
    so the second is optional and needs at least one space before it (a best guess). */
function followsTextField(parts, k) {
  const isText = (part) => part?.kind === 'field' && FIELDS.get(part.field).match === 'text';
  return isText(parts[k]) && isText(parts[k - 1]);
}

/** A number field right after a tab is an optional column: the tab moves into the field's part. */
function optionalColumns(parts) {
  const out = [];
  parts.forEach((part) => {
    const prev = out[out.length - 1];
    const isNumber = part.kind === 'field' && FIELDS.get(part.field).match === 'number';
    if (isNumber && prev?.kind === 'literal') {
      const trimmed = prev.text.replace(/[ \u2028]+$/, '');
      if (trimmed.endsWith(TAB)) {
        prev.text = trimmed.slice(0, -1);
        if (![...prev.text].some((ch) => !isIgnorable(ch))) out.pop();
        out.push({ ...part, optionalColumn: true });
        return;
      }
    }
    out.push({ ...part });
  });
  return out;
}

/**
 * Regex for a pattern: fields are capture groups (in range order), literal text is exact
 * apart from case (ignorable characters optional). An optional icon area may sit between any two parts;
 * a mapped Icon field is itself an optional icon area.
 */
function compile(mapping) {
  const parts = optionalColumns(partsOf(mapping));
  let source = '';
  parts.forEach((part, k) => {
    const isIcon = part.kind === 'field' && FIELDS.get(part.field).match === 'icon';
    const prevIsIcon = k > 0 && parts[k - 1].kind === 'field' && FIELDS.get(parts[k - 1].field).match === 'icon';
    if (!isIcon && !prevIsIcon) source += GAP + ICON_SLOT + GAP;
    if (isIcon) source += `(?:${AREA_FILLER}(${ICON_RUN})${AREA_FILLER})?`;
    else if (part.optionalColumn) source += `(?:${GAP}\\t${GAP}(${MATCHERS[FIELDS.get(part.field).match]}))?`;
    else if (followsTextField(parts, k)) source += `(?:[ \\u2028]+(${MATCHERS[FIELDS.get(part.field).match]}))?`;
    else if (part.kind === 'field') source += `(${MATCHERS[FIELDS.get(part.field).match]})`;
    else source += literalSource(part.text);
  });
  const lastIsIcon = parts.length && parts[parts.length - 1].kind === 'field' && FIELDS.get(parts[parts.length - 1].field).match === 'icon';
  if (!lastIsIcon) source += GAP + ICON_SLOT;
  // Case-insensitive: styles set in All Caps make "add", "Add" and "ADD" look identical on the page
  return new RegExp(`^${source}${GAP}$`, 'dsiu');
}

function trimRange(text, start, end) {
  while (start < end && isIgnorable(text[start])) start += 1;
  while (end > start && isIgnorable(text[end - 1])) end -= 1;
  return [start, end];
}

function matchAll() {
  discoverPatterns();
  results = new Map();
  for (const pattern of patterns.values()) {
    const mapping = mappings.get(pattern.id);
    const regex = mapping && compile(mapping);
    for (const id of pattern.memberIds) {
      const p = model.paragraphs.get(id);
      let result = { status: 'unmapped', fields: [] };
      if (mapping && mapping.exampleId === id) {
        result = { status: 'example', fields: mapping.ranges.map((r, i) => ({ ...r, ...ordinalOf(mapping, i) })) };
      } else if (mapping) {
        const m = regex.exec(p.text);
        result = m
          ? {
            status: 'matched',
            fields: mapping.ranges
              .map((r, i) => {
                if (!m.indices[i + 1]) return null; // an optional icon area that isn't there
                const [s, e] = trimRange(p.text, ...m.indices[i + 1]);
                return { start: s, end: e, field: r.field, ...ordinalOf(mapping, i) };
              })
              .filter(Boolean),
          }
          : { status: 'flagged', fields: [] };
      }
      results.set(id, result);
    }
  }
  buildItems();
}

/** Name styles start items: NAME, or NAME with an item-group prefix (WINE NAME, COFFEE NAME). */
const isNameStyle = (style) => style === 'NAME' || style.endsWith(' NAME');

/** A mapped paragraph in a name style starts an item. Following paragraphs with
    mapped fields join it; anything without mapped fields ends it. */
function buildItems() {
  items = [];
  itemOf = new Map();
  for (const storyId of model.storyOrder) {
    let current = null;
    for (const p of model.storyParagraphs.get(storyId) || []) {
      const { fields } = results.get(p.id);
      if (isNameStyle(p.style) && fields.length) {
        current = { id: `item-${items.length + 1}`, paragraphIds: [], fields: [] };
        items.push(current);
      } else if (!fields.length) {
        current = null;
      }
      if (!current) continue;
      current.paragraphIds.push(p.id);
      fields.forEach((f) => current.fields.push({ field: f.field, label: fieldLabel(f.field, f.ordinal, f.count), value: displayText(p, f.start, f.end) }));
      itemOf.set(p.id, current);
    }
  }
  for (const item of items) {
    const groups = new Set(item.fields.map((f) => FIELDS.get(f.field).group));
    item.type = groups.has('wine') ? 'Wine' : groups.has('beer') ? 'Beer' : 'General';
    item.title = itemTitle(item);
  }
}

/** Name if there is one; otherwise the item's first two text fields (a wine: “Chardonnay | Kessler, California”). */
function itemTitle(item) {
  const name = item.fields.find((f) => f.field === 'name');
  if (name) return name.value;
  const text = item.fields.filter((f) => FIELDS.get(f.field).match === 'text').slice(0, 2).map((f) => f.value);
  return text.join(' | ') || item.fields[0]?.value || 'Untitled item';
}

/** Set the pattern's mapping from this paragraph (it becomes the example). */
function teach(paragraphId, ranges) {
  const patternId = patternOf.get(paragraphId);
  const sorted = [...ranges].sort((a, b) => a.start - b.start);
  if (sorted.length) mappings.set(patternId, { exampleId: paragraphId, ranges: sorted });
  else mappings.delete(patternId);
  templateChanged = true;
  refresh();
}

/* ==========================================================
   Actions
   ========================================================== */

function mapSelection(fieldKey) {
  const field = FIELDS.get(fieldKey);
  if (!selection || selection.start === selection.end) {
    say('Select text in one paragraph first.');
    return;
  }
  const p = model.paragraphs.get(selection.paragraphId);
  const { start, end } = selection;
  const text = p.text.slice(start, end);

  if (field.match === 'icon' && !new RegExp(`^${ICON_RUN}$`, 'su').test(text)) {
    say('Select one or more icons (and nothing else) to map an icon group.');
    return;
  }
  if (field.match !== 'icon' && text.includes(ICON_CHAR)) {
    say('The selection includes an icon. Map icons on their own as an icon group.');
    return;
  }
  const marker = [...text].find(isMarker);
  if (marker) {
    say(`The selection includes a hidden character (${HIDDEN_CHARS[marker].label}). Hidden characters mark where GREP styles change, so they sit between fields, not inside one.`);
    return;
  }
  if (!new RegExp(`^(?:${MATCHERS[field.match]})$`, 'su').test(text)) {
    say(`“${displayText(p, start, end)}” doesn't look like a ${field.label.toLowerCase()} value.`);
    return;
  }

  const kept = results.get(p.id).fields.filter((f) => f.end <= start || f.start >= end);
  activeParagraphId = p.id;
  activePatternId = patternOf.get(p.id);
  selection = null;
  teach(p.id, [...kept, { start, end, field: fieldKey }]);
  const count = patterns.get(activePatternId).memberIds.length;
  const parts = partsOf(mappings.get(activePatternId));
  const guessed = parts.findIndex((part, k) => followsTextField(parts, k));
  const guessNote = guessed > 0
    ? ` ${fieldLabel(parts[guessed - 1].field, parts[guessed - 1].ordinal, parts[guessed - 1].count)} and ${fieldLabel(parts[guessed].field, parts[guessed].ordinal, parts[guessed].count)} are separated only by a space, so where one ends is a guess. A hidden character between them would make it exact.`
    : '';
  const mapped = results.get(p.id).fields.find((f) => f.start === start && f.field === fieldKey);
  const label = mapped ? fieldLabel(fieldKey, mapped.ordinal, mapped.count) : field.label;
  say(`Mapped “${displayText(p, start, end)}” to ${label}. Applied to ${count} paragraph${count === 1 ? '' : 's'} with this pattern.${guessNote}`);
}

function removeField(paragraphId, index) {
  const fields = results.get(paragraphId).fields.filter((_, i) => i !== index);
  teach(paragraphId, fields);
}

/** Tray + Delete: edit paragraph text, keeping offsets of icons, runs and mappings in step. */
function editText(insert) {
  if (!selection) {
    say('Click in the menu text to place the cursor first.');
    return;
  }
  const p = model.paragraphs.get(selection.paragraphId);
  const { start, end } = selection.raw || selection;
  if (!insert && start === end) {
    say('Select the text or hidden characters to delete.');
    return;
  }
  const delta = insert.length - (end - start);
  const move = (o) => (o <= start ? o : o >= end ? o + delta : start + insert.length);
  const oldPatternId = patternOf.get(p.id);

  p.text = p.text.slice(0, start) + insert + p.text.slice(end);
  p.icons = p.icons.filter((i) => i.offset < start || i.offset >= end).map((i) => ({ ...i, offset: move(i.offset) }));
  p.runs = p.runs.map((r) => ({ ...r, start: move(r.start), end: r.end === start ? r.end + insert.length : move(r.end) })).filter((r) => r.end > r.start);

  // An example paragraph carries its mapping with it, to whichever pattern it now belongs to
  const mapping = mappings.get(oldPatternId);
  if (mapping?.exampleId === p.id) {
    mapping.ranges = mapping.ranges
      .filter((r) => r.end <= start || r.start >= end || (start >= r.start && end <= r.end))
      .map((r) => (r.end <= start ? r : r.start >= end ? { ...r, start: r.start + delta, end: r.end + delta } : { ...r, end: r.end + delta }));
    const newPatternId = patternIdOf(p);
    if (newPatternId !== oldPatternId) {
      mappings.delete(oldPatternId);
      if (!mappings.has(newPatternId)) mappings.set(newPatternId, mapping);
    }
    if (!mapping.ranges.length) mappings.delete(newPatternId);
  }

  activeParagraphId = p.id;
  const caret = start + insert.length;
  selection = { paragraphId: p.id, start: caret, end: caret, raw: { start: caret, end: caret } };
  templateChanged = true;
  activePatternId = patternIdOf(p);
  refresh();
  say(insert ? `Inserted ${HIDDEN_CHARS[insert].label}.` : 'Deleted the selection.');
}

function resetAll() {
  mappings = new Map();
  activeParagraphId = null;
  activePatternId = null;
  selection = null;
  templateChanged = false;
  model = parseModel(sourceJson);
  refresh();
  say('Mappings and text edits reset.');
}

function say(text) {
  el.message.textContent = text;
}

/* ==========================================================
   Rendering — menu
   ========================================================== */

function renderPages() {
  el.pages.textContent = '';
  for (const page of model.pages) {
    const pageEl = clone('tpl-menu-page');
    pageEl.querySelector('.menu-page__label').textContent = page.label;
    pageEl.style.setProperty('--page-width', page.width);
    pageEl.style.setProperty('--page-height', page.height);
    const sheet = pageEl.querySelector('.menu-page__sheet');

    const art = pageEl.querySelector('.menu-page__art');
    const background = page.art[0];
    if (background) {
      art.src = ASSET_FOLDER + WEB_ASSET_FOR_LINK[background.link];
      setBox(art, 'art', background.bounds);
    } else {
      art.remove();
    }

    for (const frame of page.frames) {
      const frameEl = clone('tpl-text-frame');
      frameEl.dataset.story = frame.storyId;
      setBox(frameEl, 'frame', frame.bounds);
      for (const p of model.storyParagraphs.get(frame.storyId) || []) frameEl.append(renderParagraph(p));
      sheet.append(frameEl);
    }
    el.pages.append(pageEl);
  }
  updateActiveClasses();
}

function setBox(node, prefix, bd) {
  node.style.setProperty(`--${prefix}-x`, bd.left);
  node.style.setProperty(`--${prefix}-y`, bd.top);
  node.style.setProperty(`--${prefix}-width`, bd.right - bd.left);
  node.style.setProperty(`--${prefix}-height`, bd.bottom - bd.top);
}

/** Character style ranges applied by the paragraph style's GREP styles (later ones win). */
function grepRanges(p) {
  const ranges = [];
  for (const { regex, cstyle } of model.pstyles.get(p.style)?.grep || []) {
    regex.lastIndex = 0;
    for (const m of p.text.matchAll(regex)) {
      if (m[0].length) ranges.push({ start: m.index, end: m.index + m[0].length, cstyle });
    }
  }
  return ranges;
}

function grepAt(ctx, i) {
  let found = null;
  for (const r of ctx.grep) if (r.start <= i && r.end > i) found = r.cstyle;
  return found;
}

/**
 * Paragraphs with tabs become flex rows:
 *   - a right-aligned tab stop is a box as wide as the stop position; its gap flexes so the
 *     text after the tab ends at the stop. A left-aligned stop boxes the text before it instead.
 *   - the right indent tab is a flex: 1 gap that pushes the rest to the right edge.
 *   - gaps fill with the stop's leader (the right indent tab uses the last stop's leader).
 */
function renderParagraph(p) {
  const para = clone('tpl-paragraph');
  para.dataset.paragraph = p.id;
  para.dataset.pstyle = p.style;
  para.dataset.length = p.text.length;
  const result = results.get(p.id);
  para.classList.add(`menu-paragraph--${result.status}`);
  const ctx = { p, fields: result.fields, grep: grepRanges(p) };

  const rtab = p.text.lastIndexOf(RIGHT_INDENT_TAB);
  const tabs = [];
  for (let i = 0; i < (rtab >= 0 ? rtab : p.text.length); i += 1) if (p.text[i] === TAB) tabs.push(i);

  if (!tabs.length && rtab < 0) {
    renderSpan(para, ctx, 0, p.text.length);
    return para;
  }

  para.classList.add('menu-paragraph--tabbed');
  const stops = model.pstyles.get(p.style)?.tabStops || [];
  const segmentEnd = (k) => (k < tabs.length ? tabs[k] : rtab >= 0 ? rtab : p.text.length);

  let current = renderSegment(ctx, 0, segmentEnd(0), 'lead');
  tabs.forEach((t, k) => {
    const stop = stops[k] || { x: (stops[k - 1]?.x || 0) + DEFAULT_TAB_INTERVAL, align: 'LeftAlign', leader: '' };
    const box = clone('tpl-tab-box');
    box.style.setProperty('--tab-x', stop.x);
    const gap = renderTabGap(ctx, t, stop.leader);
    const segment = renderSegment(ctx, t + 1, segmentEnd(k + 1));
    if (stop.align === 'RightAlign') {
      box.append(current, gap, segment);
      current = box;
    } else {
      box.append(current, gap);
      const row = clone('tpl-tab-row');
      row.append(box, segment);
      current = row;
    }
  });
  para.append(current);

  if (rtab >= 0) {
    para.append(renderTabGap(ctx, rtab, stops[stops.length - 1]?.leader || '', true));
    para.append(renderSegment(ctx, rtab + 1, p.text.length, 'tail'));
  }
  return para;
}

function renderSegment(ctx, from, to, kind) {
  const segment = clone('tpl-tab-segment');
  if (kind) segment.classList.add(`tab-segment--${kind}`);
  renderSpan(segment, ctx, from, to);
  return segment;
}

function renderTabGap(ctx, index, leader, isRightIndent) {
  const gap = clone('tpl-tab-gap');
  const ch = ctx.p.text[index];
  if (isRightIndent) gap.classList.add('tab-gap--right-indent');
  gap.dataset.label = HIDDEN_CHARS[ch].label;
  gap.title = `${HIDDEN_CHARS[ch].label} · GREP ${HIDDEN_CHARS[ch].grep}${leader ? ` · leader “${leader}”` : ''}`;
  const grep = grepAt(ctx, index);
  if (grep) gap.dataset.grep = grep;
  gap.querySelector('.tab-gap__char').textContent = ch;
  // Leader fill: the leader repeated (or spaces, so an underline character style can draw across)
  const fill = leader || ' ';
  gap.querySelector('.tab-gap__leader').textContent = fill.repeat(Math.ceil(240 / fill.length));
  setAtom(gap, index, 1);
  return gap;
}

/** Atoms between `from` and `to`, with mapped fields wrapped in field marks. */
function renderSpan(parent, ctx, from, to) {
  let pos = from;
  for (const f of ctx.fields) {
    if (f.end <= from || f.start >= to) continue;
    const s = Math.max(f.start, from);
    const e = Math.min(f.end, to);
    renderAtoms(parent, ctx, pos, s);
    const mark = clone('tpl-field-mark');
    mark.dataset.field = f.field;
    mark.title = fieldLabel(f.field, f.ordinal, f.count);
    renderAtoms(mark, ctx, s, e);
    parent.append(mark);
    pos = e;
  }
  renderAtoms(parent, ctx, pos, to);
}

/** Text runs (split at character-style and GREP-style boundaries), hidden characters and inline icons. */
function renderAtoms(parent, ctx, from, to) {
  const { p } = ctx;
  let i = from;
  while (i < to) {
    const ch = p.text[i];
    const grep = grepAt(ctx, i);
    if (ch === ICON_CHAR) {
      const icon = clone('tpl-inline-icon');
      const link = p.icons.find((x) => x.offset === i)?.link || '';
      icon.src = ASSET_FOLDER + link.replace(/\.(ai|pdf|eps)$/i, '.png');
      icon.alt = `${link.replace(/\.\w+$/, '')} icon`;
      icon.title = icon.alt;
      icon.addEventListener('error', () => icon.classList.add('inline-icon--missing'), { once: true });
      setAtom(icon, i, 1);
      parent.append(icon);
      i += 1;
    } else if (HIDDEN_CHARS[ch]) {
      const mark = clone('tpl-hidden-char');
      mark.textContent = ch;
      mark.dataset.label = HIDDEN_CHARS[ch].label;
      mark.title = `${HIDDEN_CHARS[ch].label} · GREP ${HIDDEN_CHARS[ch].grep}`;
      if (grep) mark.dataset.grep = grep;
      setAtom(mark, i, 1);
      parent.append(mark);
      if (ch === SOFT_RETURN) parent.append(clone('tpl-soft-break'));
      i += 1;
    } else {
      const run = p.runs.find((r) => r.start <= i && r.end > i);
      let j = i + 1;
      while (j < to && p.text[j] !== ICON_CHAR && !HIDDEN_CHARS[p.text[j]] && (!run || j < run.end) && grepAt(ctx, j) === grep) j += 1;
      const span = clone('tpl-text-run');
      span.textContent = p.text.slice(i, j);
      if (run && run.cstyle !== NO_CSTYLE) span.dataset.cstyle = run.cstyle;
      if (grep) span.dataset.grep = grep;
      setAtom(span, i, j - i);
      parent.append(span);
      i = j;
    }
  }
}

function setAtom(node, start, length) {
  node.dataset.start = start;
  node.dataset.length = length;
}

/** Readable text: hidden characters as [label], icons as [icon name]. */
function displayText(p, start, end) {
  let out = '';
  for (let i = start; i < end; i += 1) {
    const ch = p.text[i];
    if (ch === ICON_CHAR) out += `[${(p.icons.find((x) => x.offset === i)?.link || 'icon').replace(/\.\w+$/, '')}]`;
    else if (HIDDEN_CHARS[ch]) out += `[${HIDDEN_CHARS[ch].label}]`;
    else out += ch;
  }
  return out;
}

/* ==========================================================
   Rendering — pattern list, status, inspector
   ========================================================== */

/** Chips for a pattern: its mapped structure if it has one, otherwise its discovered tokens. */
function fillPatternChips(list, pattern) {
  list.textContent = '';
  const mapping = mappings.get(pattern.id);
  if (mapping) {
    for (const part of partsOf(mapping)) {
      if (part.kind === 'field') list.append(patternPart('field', fieldLabel(part.field, part.ordinal, part.count), part.field));
      else literalPieces(part.text).forEach((piece) => list.append(patternPart(piece.kind, piece.text)));
    }
    return;
  }
  for (const t of pattern.tokens) {
    if (t.kind === 'text') list.append(patternPart('text', t.cstyle === NO_CSTYLE ? 'text' : `text · ${t.cstyle}`));
    else if (t.kind === 'char') list.append(patternPart('char', HIDDEN_CHARS[t.char].label));
    else list.append(patternPart('literal', t.kind === 'icon' ? 'icon' : PIPE));
  }
}

function patternPart(kind, text, field) {
  const part = clone('tpl-pattern-part');
  part.classList.add(`pattern-part--${kind}`);
  part.textContent = text;
  if (field) part.dataset.field = field;
  return part;
}

/** Split literal text into hidden-character chips, icons and visible text; ignorable characters dropped. */
function literalPieces(text) {
  const pieces = [];
  let buffer = '';
  const flush = () => { if (buffer.trim()) pieces.push({ kind: 'literal', text: buffer.trim() }); buffer = ''; };
  for (const ch of text) {
    if (isMarker(ch)) { flush(); pieces.push({ kind: 'char', text: HIDDEN_CHARS[ch].label }); }
    else if (ch === ICON_CHAR) { flush(); pieces.push({ kind: 'literal', text: 'icon' }); }
    else if (ch === SOFT_RETURN) buffer += ' ';
    else buffer += ch;
  }
  flush();
  return pieces;
}

function patternCounts(pattern) {
  const counts = { fit: 0, flagged: 0 };
  for (const id of pattern.memberIds) {
    const s = results.get(id).status;
    if (s === 'example' || s === 'matched') counts.fit += 1;
    if (s === 'flagged') counts.flagged += 1;
  }
  return counts;
}

function renderPatternList() {
  el.patternGroups.textContent = '';
  const byStyle = new Map();
  for (const pattern of patterns.values()) {
    if (!byStyle.has(pattern.style)) byStyle.set(pattern.style, []);
    byStyle.get(pattern.style).push(pattern);
  }
  for (const [style, list] of byStyle) {
    const group = clone('tpl-pattern-group');
    group.querySelector('.pattern-group__style').textContent = style;
    const rows = group.querySelector('.pattern-group__list');
    for (const pattern of list.sort((a, b) => b.memberIds.length - a.memberIds.length)) {
      const row = clone('tpl-pattern-row');
      const button = row.querySelector('.pattern-row');
      button.dataset.pattern = pattern.id;
      button.classList.toggle('pattern-row--active', pattern.id === activePatternId);
      fillPatternChips(row.querySelector('.pattern'), pattern);
      row.querySelector('.pattern-row__count').textContent = `×${pattern.memberIds.length}`;
      const statusEl = row.querySelector('.pattern-row__status');
      const { flagged } = patternCounts(pattern);
      let state = 'mapped';
      if (!mappings.has(pattern.id)) state = 'unmapped';
      else if (flagged) state = 'flagged';
      statusEl.textContent = { mapped: 'Mapped', unmapped: 'Not mapped', flagged: `${flagged} don't fit` }[state];
      statusEl.classList.add(`pattern-row__status--${state}`);
      button.setAttribute('aria-label', `${style} pattern, ${pattern.memberIds.length} paragraphs, ${statusEl.textContent}`);
      rows.append(row);
    }
    el.patternGroups.append(group);
  }
  const mapped = [...patterns.keys()].filter((id) => mappings.has(id)).length;
  el.patternSummary.textContent = `${mapped} of ${patterns.size} mapped`;
}

function renderStatus() {
  const all = [...results.values()];
  const mapped = all.filter((r) => r.status === 'example' || r.status === 'matched').length;
  const flagged = all.filter((r) => r.status === 'flagged').length;
  status('mapped').textContent = `${mapped} of ${all.length} paragraphs mapped`;
  status('flagged').textContent = flagged ? `${flagged} don't fit their pattern` : '';
  el.nextFlagged.hidden = flagged === 0;

  const types = ['General', 'Beer', 'Wine']
    .map((t) => [t, items.filter((i) => i.type === t).length])
    .filter(([, n]) => n)
    .map(([t, n]) => `${n} ${t.toLowerCase()}`);
  status('items').textContent = items.length ? `${items.length} items: ${types.join(', ')}` : 'No items yet';

  el.updateTemplate.disabled = !templateChanged;
  el.loadLibrary.disabled = items.length === 0;
}

function renderInspector() {
  const p = activeParagraphId && model.paragraphs.get(activeParagraphId);
  el.inspectorEmpty.hidden = Boolean(p);
  el.inspectorBody.hidden = !p;
  if (!p) return;

  const result = results.get(p.id);
  const pattern = patterns.get(patternOf.get(p.id));
  const mapping = mappings.get(pattern.id);
  inspector('style').textContent = p.style;
  const statusEl = inspector('status');
  statusEl.className = `pattern-status pattern-status--${result.status}`;
  statusEl.textContent = {
    example: 'Pattern example',
    matched: 'Follows its pattern',
    flagged: "Doesn't fit its pattern",
    unmapped: 'Pattern not mapped',
  }[result.status];

  // Selection
  const hasSelection = selection && selection.paragraphId === p.id && selection.start !== selection.end;
  el.inspectorSelection.hidden = !hasSelection;
  if (hasSelection) inspector('selection').textContent = `“${displayText(p, selection.start, selection.end)}”`;

  // Pattern
  fillPatternChips(inspector('pattern'), pattern);
  const { fit } = patternCounts(pattern);
  const n = pattern.memberIds.length;
  if (mapping) {
    const example = model.paragraphs.get(mapping.exampleId);
    inspector('pattern-meta').textContent = `Mapped from “${displayText(example, 0, example.text.length)}”. ${fit} of ${n} paragraph${n === 1 ? '' : 's'} fit.`;
  } else {
    inspector('pattern-meta').textContent = `${n} paragraph${n === 1 ? '' : 's'} share this pattern. Select text and choose a field type to map it.`;
  }
  el.inspectorBody.querySelector('[data-action="go-to-example"]').hidden = !mapping || result.status === 'example';
  el.inspectorBody.querySelector('[data-action="clear-mapping"]').hidden = !mapping;

  // Fields
  const list = inspector('fields');
  list.textContent = '';
  el.inspectorFields.hidden = !result.fields.length;
  result.fields.forEach((f, index) => {
    const row = clone('tpl-field-row');
    row.dataset.field = f.field;
    row.dataset.index = index;
    row.querySelector('.field-row__name').textContent = fieldLabel(f.field, f.ordinal, f.count);
    row.querySelector('.field-row__value').textContent = displayText(p, f.start, f.end);
    list.append(row);
  });

  // Item
  const item = itemOf.get(p.id);
  el.inspectorItem.hidden = !item;
  el.inspectorNoItem.hidden = Boolean(item);
  if (item) {
    inspector('item-type').textContent = item.type;
    const dl = inspector('item-fields');
    dl.textContent = '';
    for (const f of item.fields) {
      const row = clone('tpl-item-field');
      row.dataset.field = f.field;
      row.querySelector('.item-fields__name').textContent = f.label;
      row.querySelector('.item-fields__value').textContent = f.value;
      dl.append(row);
    }
  }
}

/* ==========================================================
   Rendering — library (Project Libraries tab)
   ========================================================== */

const ITEM_TYPES = ['General', 'Beer', 'Wine'];

/** Columns for a type: field labels in reading order (the order they appear in items),
    merged across items. Name is left out: it's already the Item column. */
function libraryColumns(list) {
  const columns = [];
  for (const item of list) {
    let after = -1;
    for (const f of item.fields) {
      if (f.field === 'name') continue;
      let index = columns.findIndex((c) => c.label === f.label);
      if (index === -1) {
        columns.splice(after + 1, 0, { label: f.label, field: f.field });
        index = after + 1;
      }
      after = Math.max(after, index);
    }
  }
  return columns;
}

function renderLibrary() {
  el.libraryGroups.textContent = '';
  el.libraryEmpty.hidden = items.length > 0;
  el.librarySummary.textContent = items.length
    ? `${items.length} items from ${ITEM_TYPES.map((t) => [t, items.filter((i) => i.type === t).length]).filter(([, n]) => n).map(([t, n]) => `${n} ${t.toLowerCase()}`).join(', ')}`
    : '';

  for (const type of ITEM_TYPES) {
    const list = items.filter((i) => i.type === type);
    if (!list.length) continue;
    const group = clone('tpl-library-group');
    group.querySelector('.library-group__title').textContent = type;
    group.querySelector('.library-group__count').textContent = list.length;
    const columns = libraryColumns(list);

    const headRow = group.querySelector('.library-table__head-row');
    for (const col of columns) {
      const th = clone('tpl-library-head-cell');
      th.dataset.field = col.field;
      th.textContent = col.label;
      headRow.insertBefore(th, headRow.lastElementChild);
    }

    const body = group.querySelector('.library-table__body');
    for (const item of list) {
      const row = clone('tpl-library-row');
      row.dataset.item = item.id;
      row.querySelector('.library-table__title').textContent = item.title;
      const action = row.lastElementChild;
      for (const col of columns) {
        const td = clone('tpl-library-cell');
        // A label can repeat within an item (e.g. a Price on an add-on line that joined it)
        const values = item.fields.filter((f) => f.label === col.label).map((f) => f.value);
        td.textContent = values.join(' · ');
        if (!values.length) td.classList.add('library-table__cell--empty');
        if (values.length > 1) td.classList.add('library-table__cell--multiple');
        row.insertBefore(td, action);
      }
      body.append(row);
    }
    el.libraryGroups.append(group);
  }
}

function showView(view) {
  el.app.dataset.view = view;
  el.tabs.forEach((tab) => {
    const active = tab.dataset.view === view;
    tab.classList.toggle('project-tabs__tab--active', active);
    tab.setAttribute('aria-selected', String(active));
  });
  if (view === 'library') renderLibrary();
}

function refresh() {
  matchAll();
  renderPages();
  renderPatternList();
  renderStatus();
  renderInspector();
}

/* ==========================================================
   Selection → paragraph offsets
   ========================================================== */

/** Convert a DOM boundary (node, offset) inside a paragraph to a character offset. */
function boundaryOffset(para, node, offset) {
  if (node.nodeType === Node.TEXT_NODE) {
    const atom = node.parentElement.closest('[data-start]');
    return atom ? Number(atom.dataset.start) + Math.min(offset, Number(atom.dataset.length)) : 0;
  }
  if (node === para || para.contains(node)) {
    const child = node.childNodes[offset];
    if (child) {
      const atom = child.matches?.('[data-start]') ? child : child.querySelector?.('[data-start]');
      if (atom) return Number(atom.dataset.start);
      // A <br> or empty node: use the next atom after it
      const next = [...para.querySelectorAll('[data-start]')].find((a) => child.compareDocumentPosition(a) & Node.DOCUMENT_POSITION_FOLLOWING);
      return next ? Number(next.dataset.start) : Number(para.dataset.length);
    }
    const atoms = node.querySelectorAll?.('[data-start]') || [];
    const last = atoms[atoms.length - 1] || (node.matches?.('[data-start]') ? node : null);
    return last ? Number(last.dataset.start) + Number(last.dataset.length) : Number(para.dataset.length);
  }
  return 0;
}

function readSelection() {
  const sel = document.getSelection();
  if (!sel || !sel.rangeCount) return;
  const range = sel.getRangeAt(0);
  const startPara = range.startContainer.parentElement?.closest('.menu-paragraph') || range.startContainer.closest?.('.menu-paragraph');
  const endPara = range.endContainer.parentElement?.closest('.menu-paragraph') || range.endContainer.closest?.('.menu-paragraph');
  if (!startPara && !endPara) return; // selection outside the menu: keep the last one

  if (startPara !== endPara) {
    selection = null;
    say('Select text within one paragraph.');
    renderInspector();
    return;
  }
  const p = model.paragraphs.get(startPara.dataset.paragraph);
  let start = boundaryOffset(startPara, range.startContainer, range.startOffset);
  let end = boundaryOffset(startPara, range.endContainer, range.endOffset);
  if (start > end) [start, end] = [end, start];
  const raw = { start, end }; // untrimmed, for the tray and Delete
  // Over-selection is common: for mapping, drop spaces and hidden characters at the edges
  if (start !== end) {
    while (start < end && (isIgnorable(p.text[start]) || HIDDEN_CHARS[p.text[start]])) start += 1;
    while (end > start && (isIgnorable(p.text[end - 1]) || HIDDEN_CHARS[p.text[end - 1]])) end -= 1;
  }

  selection = { paragraphId: p.id, start, end, raw };
  if (activeParagraphId !== p.id) {
    activeParagraphId = p.id;
    activePatternId = patternOf.get(p.id);
    updateActiveClasses();
    renderPatternList();
  }
  renderInspector();
}

/** Move highlights without re-rendering the menu (keeps the native selection). */
function updateActiveClasses() {
  const activeItem = itemOf.get(activeParagraphId);
  el.pages.querySelectorAll('.menu-paragraph').forEach((para) => {
    const id = para.dataset.paragraph;
    para.classList.toggle('menu-paragraph--active', id === activeParagraphId);
    para.classList.toggle('menu-paragraph--in-item', Boolean(activeItem) && itemOf.get(id) === activeItem);
    para.classList.toggle('menu-paragraph--in-pattern', Boolean(activePatternId) && patternOf.get(id) === activePatternId && id !== activeParagraphId);
  });
}

function goToParagraph(id) {
  activeParagraphId = id;
  activePatternId = patternOf.get(id);
  selection = null;
  updateActiveClasses();
  renderPatternList();
  renderInspector();
  el.pages.querySelector(`[data-paragraph="${id}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
}

/* ==========================================================
   Events
   ========================================================== */

el.pages.addEventListener('mouseup', () => requestAnimationFrame(readSelection));
el.pages.addEventListener('keyup', readSelection);

el.patternGroups.addEventListener('click', (event) => {
  const row = event.target.closest('.pattern-row');
  if (!row) return;
  const pattern = patterns.get(row.dataset.pattern);
  const mapping = mappings.get(pattern.id);
  // Go to the first paragraph that needs attention: one that doesn't fit, else the example, else the first
  const target = pattern.memberIds.find((id) => results.get(id).status === 'flagged') || mapping?.exampleId || pattern.memberIds[0];
  goToParagraph(target);
});

el.fieldPanel.addEventListener('click', (event) => {
  const chip = event.target.closest('.chip--field');
  if (chip) mapSelection(chip.dataset.field);
});

/* Keep the menu selection when clicking panel and tray buttons */
for (const area of [el.fieldPanel, el.tray]) {
  area.addEventListener('mousedown', (event) => {
    if (event.target.closest('button')) event.preventDefault();
  });
}

el.tray.addEventListener('click', (event) => {
  const chip = event.target.closest('.chip--char');
  if (chip) editText(CHAR_FOR_KEY[chip.dataset.char]);
});
el.trash.addEventListener('click', () => editText(''));

el.inspectorBody.addEventListener('click', (event) => {
  const action = event.target.closest('[data-action]')?.dataset.action;
  if (!action) return;
  const patternId = patternOf.get(activeParagraphId);
  if (action === 'remove-field') {
    removeField(activeParagraphId, Number(event.target.closest('.field-row').dataset.index));
  } else if (action === 'clear-mapping') {
    mappings.delete(patternId);
    templateChanged = true;
    refresh();
    say('Cleared the mapping for this pattern.');
  } else if (action === 'go-to-example' && mappings.has(patternId)) {
    goToParagraph(mappings.get(patternId).exampleId);
  }
});

el.nextFlagged.addEventListener('click', () => {
  const ids = model.storyOrder.flatMap((s) => (model.storyParagraphs.get(s) || []).map((p) => p.id)).filter((id) => results.get(id).status === 'flagged');
  if (!ids.length) return;
  const next = ids.find((id) => ids.indexOf(id) > ids.indexOf(activeParagraphId)) || ids[0];
  goToParagraph(next);
});

el.tabs.forEach((tab) => tab.addEventListener('click', () => showView(tab.dataset.view)));

el.libraryGroups.addEventListener('click', (event) => {
  const button = event.target.closest('[data-action="show-on-menu"]');
  if (!button) return;
  const item = items.find((i) => i.id === button.closest('.library-table__row').dataset.item);
  showView('mapping');
  goToParagraph(item.paragraphIds[0]);
});

el.zoom.addEventListener('change', () => document.documentElement.style.setProperty('--zoom', el.zoom.value));
el.reset.addEventListener('click', resetAll);
el.updateTemplate.addEventListener('click', () => say('Update Template isn’t built yet. It would write these patterns back to the source file as GREP styles and field tokens.'));
el.loadLibrary.addEventListener('click', () => say(`Load Content into Library isn’t built yet. It would send ${items.length} items to the library. Project Libraries shows what they'd be.`));

el.fieldSearch.addEventListener('input', () => {
  const q = el.fieldSearch.value.trim().toLowerCase();
  let shown = 0;
  document.querySelectorAll('.field-group').forEach((group) => {
    let groupShown = 0;
    group.querySelectorAll('.chip--field').forEach((chip) => {
      const match = !q || chip.textContent.toLowerCase().includes(q);
      chip.parentElement.hidden = !match;
      if (match) groupShown += 1;
    });
    group.hidden = groupShown === 0;
    shown += groupShown;
  });
  el.fieldEmpty.hidden = shown > 0;
});

el.fileInput.addEventListener('change', async () => {
  const file = el.fileInput.files[0];
  if (!file) return;
  start(JSON.parse(await file.text()));
});

/* ==========================================================
   Boot
   ========================================================== */

function start(json) {
  sourceJson = json;
  el.loadPanel.hidden = true;
  document.documentElement.style.setProperty('--zoom', el.zoom.value);
  model = parseModel(json);
  refresh();
}

fetch(encodeURI(JSON_URL))
  .then((res) => {
    if (!res.ok) throw new Error(res.status);
    return res.json();
  })
  .then(start)
  .catch(() => {
    el.loadPanel.hidden = false;
  });
