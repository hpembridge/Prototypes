#!/usr/bin/env python3
"""
IDML -> IDMS-style JSON
-----------------------
Turns an InDesign .idml package into the same JSON shape as Rob's
*.idms.json files (InDesign XML converted Json.NET-style):

  - attributes      -> "@Name"
  - child elements  -> keys; repeated siblings -> arrays
  - text + attrs    -> "#text"; text only -> plain string
  - empty element   -> null   (e.g. "Br": null)

An IDML is a zip of many XML files; an IDMS is one XML document. This
script stitches the IDML parts into a single <Document> in IDMS order:

  Color/Swatch/... (Resources/Graphic.xml)
  Root*StyleGroup  (Resources/Styles.xml)   <- paragraph, character, GREP, nested styles
  NumberingList, TransparencyDefaultContainerObject, Layer (designmap.xml)
  Spread           (Spreads/*.xml, designmap order)
  Story            (Stories/*.xml, designmap StoryList order)
  ColorGroup       (designmap.xml)

Page nodes are reduced to what Rob's converter writes:
  { "@Self", "@Bounds": "top,left,bottom,right" (normalized to 0,0), "PageItems": [ids] }

CharacterStyleRange nodes that mix <Content>, <Br/> and inline graphics also
get "#sequence": the same children in document order (Json.NET grouping
loses it). Existing keys are unchanged.

Special characters stored as <?ACE n?> processing instructions inside
<Content> (e.g. 7 = indent to here, 8 = right indent tab) become the
control character chr(n) so Content stays a plain string.

Usage:
  python3 idml_to_json.py "path/to/file.idml" [output.json]
Standard library only (Python 3.8+).
"""
import json
import re
import sys
import zipfile
import xml.etree.ElementTree as ET
from pathlib import Path

PAGE_ITEM_KINDS = {"Rectangle", "TextFrame", "Group", "Oval", "Polygon", "GraphicLine",
                   "Button", "MultiStateObject", "FormField", "TextBox", "CheckBox"}


def local(tag):
    return tag.split("}", 1)[1] if isinstance(tag, str) and "}" in tag else tag


def parse(data):
    parser = ET.XMLParser(target=ET.TreeBuilder(insert_pis=True))
    parser.feed(data)
    return parser.close()


def pis(data):
    """Processing instructions before the root element, e.g. <?aid ...?>."""
    head = data.decode("utf-8", "replace").split("<Document", 1)[0]
    out = {}
    for name, body in re.findall(r"<\?(\w+)\s+(.*?)\?>", head):
        if name == "xml":
            out["?xml"] = {"@" + k: v for k, v in re.findall(r'(\w+)="([^"]*)"', body)}
        else:
            out["?" + name] = body
    return out


# ---------- Json.NET-style element conversion ----------

def content_text(el):
    """<Content> may hold text mixed with <?ACE n?> special characters."""
    parts = [el.text or ""]
    for child in el:
        if child.tag is ET.ProcessingInstruction:
            m = re.match(r"ACE\s+(\d+)", child.text or "")
            parts.append(chr(int(m.group(1))) if m else "")
        parts.append(child.tail or "")
    return "".join(parts)


def convert(el):
    name = local(el.tag)
    if name == "Content":
        text = content_text(el)
        return text if text != "" or el.attrib else None

    obj = {"@" + local(k): v for k, v in el.attrib.items()}
    children = [c for c in el if c.tag is not ET.ProcessingInstruction and c.tag is not ET.Comment]
    text = (el.text or "").strip()

    if not children and not obj:
        return el.text if el.text else None

    if name == "CharacterStyleRange":
        sequence = sequence_of(children)
        if sequence:
            obj["#sequence"] = sequence

    for child in children:
        key = local(child.tag)
        value = convert(child)
        if key in obj:
            if not isinstance(obj[key], list):
                obj[key] = [obj[key]]
            obj[key].append(value)
        else:
            obj[key] = value
    if text:
        obj["#text"] = el.text
    return obj


SEQUENCE_KINDS = {"Content", "Br", "Table"} | PAGE_ITEM_KINDS


def sequence_of(children):
    """Json.NET groups same-name children, which loses where a <Br/> or an
    inline graphic sits between <Content> runs. "#sequence" keeps that order:
    [{"Content": "..."}, {"Rectangle": "<Self id>"}, {"Br": null}, ...]
    Added only to CharacterStyleRange; every other key stays as Rob's format has it."""
    seq = []
    for child in children:
        key = local(child.tag)
        if key == "Content":
            seq.append({"Content": content_text(child)})
        elif key == "Br":
            seq.append({"Br": None})
        elif key in SEQUENCE_KINDS:
            seq.append({key: child.get("Self")})
    kinds = {next(iter(e)) for e in seq}
    return seq if len(seq) > 1 and kinds != {"Content"} else None


def add(target, key, value):
    if key in target:
        if not isinstance(target[key], list):
            target[key] = [target[key]]
        target[key].append(value)
    else:
        target[key] = value


# ---------- Geometry (for Page.@Bounds and Page.PageItems) ----------

def matrix(s):
    return [float(n) for n in (s or "1 0 0 1 0 0").split()]


def mul(m, p):  # m applied, then parent p
    return [m[0]*p[0] + m[1]*p[2], m[0]*p[1] + m[1]*p[3],
            m[2]*p[0] + m[3]*p[2], m[2]*p[1] + m[3]*p[3],
            m[4]*p[0] + m[5]*p[2] + p[4], m[4]*p[1] + m[5]*p[3] + p[5]]


def apply(m, x, y):
    return x*m[0] + y*m[2] + m[4], x*m[1] + y*m[3] + m[5]


def item_bounds(el, parent):
    """Spread-space bounds: own PathGeometry, or union of children for Groups."""
    m = mul(matrix(el.get("ItemTransform")), parent)
    xs, ys = [], []
    props = next((c for c in el if local(c.tag) == "Properties"), None)
    if props is not None:
        for pt in props.iter():
            if local(pt.tag) == "PathPointType" and pt.get("Anchor"):
                x, y = (float(n) for n in pt.get("Anchor").split())
                px, py = apply(m, x, y)
                xs.append(px); ys.append(py)
    for child in el:
        if local(child.tag) in PAGE_ITEM_KINDS:
            bd = item_bounds(child, m)
            if bd:
                xs += [bd[0], bd[2]]; ys += [bd[1], bd[3]]
    return (min(xs), min(ys), max(xs), max(ys)) if xs else None


def page_rect(page):
    t, l, b, r = (float(n) for n in page.get("GeometricBounds").split())
    m = matrix(page.get("ItemTransform"))
    x1, y1 = apply(m, l, t)
    x2, y2 = apply(m, r, b)
    return (min(x1, x2), min(y1, y2), max(x1, x2), max(y1, y2)), (b - t, r - l)


def overlap(a, b):
    w = min(a[2], b[2]) - max(a[0], b[0])
    h = min(a[3], b[3]) - max(a[1], b[1])
    return w * h if w > 0 and h > 0 else 0


def num(n):
    n = round(n, 4)
    return str(int(n)) if n.is_integer() else str(n)


def convert_spread(spread):
    pages = [c for c in spread if local(c.tag) == "Page"]
    rects = [page_rect(p) for p in pages]
    owned = {p.get("Self"): [] for p in pages}
    for item in spread:
        if local(item.tag) not in PAGE_ITEM_KINDS:
            continue
        bd = item_bounds(item, [1, 0, 0, 1, 0, 0])
        if not bd:
            continue
        scores = [overlap(bd, r[0]) for r in rects]
        if scores and max(scores) > 0:
            owned[pages[scores.index(max(scores))].get("Self")].append(item.get("Self"))

    obj = convert(spread)
    page_json = []
    for p, (_, (h, w)) in zip(pages, rects):
        page_json.append({
            "@Self": p.get("Self"),
            "@Bounds": f"0,0,{num(h)},{num(w)}",
            "PageItems": owned[p.get("Self")],
        })
    if page_json:
        obj["Page"] = page_json[0] if len(page_json) == 1 else page_json
    return obj


# ---------- Assemble ----------

def build(idml_path):
    z = zipfile.ZipFile(idml_path)
    design_raw = z.read("designmap.xml")
    design = parse(design_raw)

    doc = {k: v for k, v in convert_attrs(design).items()}
    doc["@imported-from"] = Path(idml_path).stem

    def root_children(part, skip=()):
        root = parse(z.read(part))
        for c in root:
            if c.tag is ET.ProcessingInstruction or local(c.tag) in skip:
                continue
            add(doc, local(c.tag), convert(c))

    root_children("Resources/Graphic.xml")
    root_children("Resources/Styles.xml")

    designmap_keep = ["NumberingList", "TransparencyDefaultContainerObject", "Layer"]
    for key in designmap_keep:
        for c in design:
            if local(c.tag) == key:
                add(doc, key, convert(c))

    for c in design:
        if local(c.tag) == "Spread" and c.get("src"):
            for spread in parse(z.read(c.get("src"))):
                if local(spread.tag) == "Spread":
                    add(doc, "Spread", convert_spread(spread))

    story_files = {c.get("src") for c in design if local(c.tag) == "Story"}
    order = (design.get("StoryList") or "").split()
    stories = {}
    for src in story_files:
        for story in parse(z.read(src)):
            if local(story.tag) == "Story":
                stories[story.get("Self")] = convert(story)
    for sid in order + [s for s in stories if s not in order]:
        if sid in stories:
            add(doc, "Story", stories.pop(sid))

    for c in design:
        if local(c.tag) == "ColorGroup":
            add(doc, "ColorGroup", convert(c))

    out = pis(design_raw)
    out["Document"] = doc
    return out


def convert_attrs(el):
    keep = ["DOMVersion", "Self", "Name"]
    return {"@" + k: el.get(k) for k in keep if el.get(k) is not None}


if __name__ == "__main__":
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    src = Path(sys.argv[1])
    dst = Path(sys.argv[2]) if len(sys.argv) > 2 else src.with_suffix(".idml.json")
    data = build(src)
    dst.write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")
    d = data["Document"]
    count = lambda k: len(d[k]) if isinstance(d.get(k), list) else (1 if k in d else 0)
    print(f"Wrote {dst}  ({count('Spread')} spreads, {count('Story')} stories)")
