#!/usr/bin/env python3
"""
IDML JSON -> CSS
----------------
Writes a stylesheet from the paragraph and character styles in an
.idml.json file (made by ../idml-to-json/idml_to_json.py), so a menu
renders with its own typography without hand-copying values.

The page markup this CSS targets (see menu-field-mapper):
  .menu-paragraph[data-pstyle="NAME"]   one paragraph, by paragraph style
  [data-cstyle="PRICE"]                 text with a character style applied in the text
  [data-grep="GF"]                      text a GREP style gave a character style
  .text-frame[data-valign="BottomAlign"] a text frame's vertical justification

Units: the page is drawn at 1 pt = 1 px (the sheet is scaled for zoom),
so point values are written as px.

Rules (each one is spelled out where it's converted below):
  1. A style's value comes from the style, else the style it's based on,
     and so on up to [No paragraph style] (the document defaults).
  2. [No paragraph style] becomes the base .menu-paragraph rule.
     Every other paragraph style writes only what it changes.
  3. Character styles write only what they set (everything else is
     inherited from the paragraph, as in InDesign).
  4. Swatches become CSS custom properties (--swatch-omni-acorn), and a
     tint mixes the swatch with white.
  5. Properties that have no CSS equivalent are listed in a comment
     inside the rule ("not converted"), so nothing is dropped silently.

Usage:
  python3 idml_to_css.py "menu.idml.json" [output.css] [--name "Menu name"]
Standard library only (Python 3.8+).
"""
import json
import re
import sys
from pathlib import Path
from urllib.parse import unquote

# ---------------------------------------------------------------------------
# Fonts: InDesign names a family; browsers need a stack that falls back
# when the family isn't installed. Add families here as menus need them.
# ---------------------------------------------------------------------------
FONT_FALLBACKS = {
    "Arquitecta": '"Arquitecta", "Avenir Next", "Montserrat", sans-serif',
    "Caecilia Com": '"Caecilia Com", "Caecilia LT Std", "Rockwell", "Roboto Slab", Georgia, serif',
    "Axiforma": '"Axiforma", "Avenir Next", "Montserrat", sans-serif',
    "Minion Pro": '"Minion Pro", Georgia, serif',
}

# Font style names -> CSS weight. Matched as words in the style name
# ("Semibold Italic" -> 600 + italic). "Book" sits between Light and Regular.
WEIGHT_WORDS = [
    ("extralight", 200), ("ultralight", 200), ("hairline", 100), ("thin", 100),
    ("semibold", 600), ("demibold", 600), ("demi", 600),
    ("extrabold", 800), ("ultrabold", 800), ("heavy", 800), ("black", 900),
    ("light", 300), ("book", 350), ("regular", 400), ("roman", 400), ("normal", 400),
    ("medium", 500), ("bold", 700),
]
# Numbered families (Frutiger, Univers, Caecilia): "55 Roman", "56 Italic".
# First digit = weight, second digit 6 or 8 = italic.
NUMBERED_WEIGHTS = {"1": 100, "2": 200, "3": 200, "4": 300, "5": 400, "6": 500, "7": 700, "8": 800, "9": 900}

JUSTIFICATION = {
    "LeftAlign": ("left", None),
    "CenterAlign": ("center", None),
    "RightAlign": ("right", None),
    "LeftJustified": ("justify", "left"),
    "CenterJustified": ("justify", "center"),
    "RightJustified": ("justify", "right"),
    "FullyJustified": ("justify", "justify"),
    "ToBindingSide": ("left", None),       # approximation: no spreads on screen
    "AwayFromBindingSide": ("right", None),
}

CAPITALIZATION = {
    "Normal": ("text-transform: none", "font-variant-caps: normal"),
    "AllCaps": ("text-transform: uppercase",),
    "SmallCaps": ("font-variant-caps: small-caps",),
    "CapToSmallCap": ("font-variant-caps: all-small-caps",),
}

FIGURE_STYLE = {
    "TabularLining": "tabular-nums lining-nums",
    "ProportionalLining": "proportional-nums lining-nums",
    "TabularOldstyle": "tabular-nums oldstyle-nums",
    "ProportionalOldstyle": "proportional-nums oldstyle-nums",
    "Default": "normal",
}

# Properties that matter to the look but have no CSS rule here yet.
# Listed in the rule's "not converted" comment when a style sets them.
NOT_CONVERTED = {
    "@HorizontalScale": "100", "@VerticalScale": "100", "@Skew": "0",
    "@RuleAbove": "false", "@RuleBelow": "false",
    "@ParagraphShadingOn": "false", "@ParagraphBorderOn": "false",
    "@DropCapLines": "0", "@DropCapCharacters": "0",
    "@SpanColumnType": "SingleColumn",
    "@BulletsAndNumberingListType": "NoList",
}


# ---------------------------------------------------------------------------
# Reading the JSON
# ---------------------------------------------------------------------------
def as_list(v):
    return [] if v is None else v if isinstance(v, list) else [v]


def prop_text(v):
    return v.get("#text") if isinstance(v, dict) else v


def short_name(ref):
    """'ParagraphStyle/TOC%3aRETURN' -> 'TOC:RETURN' (same as app.js shortName)."""
    name = re.sub(r"^(Paragraph|Character)Style/", "", str(ref or "")).replace("$ID/", "")
    return unquote(name)


def collect(group, kind, out):
    """Styles live in nested groups; flatten them by name."""
    for key, value in (group or {}).items():
        if key == kind:
            for s in as_list(value):
                out[short_name(s["@Self"])] = s
        elif key.endswith("StyleGroup"):
            for g in as_list(value):
                collect(g, kind, out)
    return out


def read(style, key):
    """A style value: an attribute (@PointSize) or a property (Leading)."""
    if key.startswith("@"):
        return style.get(key)
    return prop_text((style.get("Properties") or {}).get(key))


def resolve(styles, name, key, stop_at_root=False):
    """Rule 1: walk the BasedOn chain until a style sets the key."""
    seen = set()
    current = name
    while current in styles and current not in seen:
        seen.add(current)
        style = styles[current]
        if stop_at_root and current.startswith("[No "):
            return None
        value = read(style, key)
        if value is not None:
            return value
        current = short_name(read(style, "BasedOn"))
    return None


# ---------------------------------------------------------------------------
# Converting values
# ---------------------------------------------------------------------------
def px(value):
    n = float(value)
    return f"{n:g}px"


def slug(text):
    return re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")


def swatch_var(ref):
    return f"--swatch-{slug(short_name(ref).replace('Color/', '').replace('Swatch/', ''))}"


def cmyk_to_rgb(c, m, y, k):
    """Naive CMYK -> sRGB. Screen preview only: no ICC profile is applied."""
    c, m, y, k = (v / 100 for v in (c, m, y, k))
    return tuple(round(255 * (1 - a) * (1 - k)) for a in (c, m, y))


def swatches(doc):
    """Rule 4: every Color becomes a custom property."""
    out = {}
    for color in as_list(doc.get("Color")):
        values = [float(v) for v in str(color.get("@ColorValue", "")).split()]
        space = color.get("@Space")
        if space == "CMYK" and len(values) == 4:
            rgb = cmyk_to_rgb(*values)
        elif space == "RGB" and len(values) == 3:
            rgb = tuple(round(v) for v in values)
        else:
            continue
        out[color["@Self"]] = (swatch_var(color["@Self"]), "rgb({} {} {})".format(*rgb))
    return out


def color_value(ref, tint, known):
    """Swatch + tint -> CSS color. Tint mixes toward white (paper)."""
    if ref in (None, "Swatch/None"):
        return "transparent"
    if ref == "Color/Paper":
        return "#fff"
    if ref not in known:
        return None
    var = f"var({known[ref][0]})"
    t = float(tint) if tint not in (None, "-1") else 100
    return var if t >= 100 else f"color-mix(in srgb, {var} {t:g}%, white)"


def font_weight_and_style(font_style):
    words = (font_style or "").strip().lower()
    italic = "italic" in words or "oblique" in words
    m = re.match(r"(\d)(\d)\b", words)
    if m:
        return NUMBERED_WEIGHTS.get(m.group(1), 400), italic or m.group(2) in "68"
    for word, weight in WEIGHT_WORDS:
        if word in words.replace(" ", ""):
            return weight, italic
    return 400, italic


# ---------------------------------------------------------------------------
# One rule
# ---------------------------------------------------------------------------
def declarations(get, known, is_paragraph):
    """
    The CSS for one style. `get(key)` returns the style's own value for a key
    (resolved through BasedOn), or None when the style doesn't set it.
    """
    css, skipped = [], []

    font = get("AppliedFont")
    if font:
        css.append(f"font-family: {FONT_FALLBACKS.get(font, json.dumps(font) + ', sans-serif')}")
    font_style = get("@FontStyle")
    if font_style:
        weight, italic = font_weight_and_style(font_style)
        css.append(f"font-weight: {weight}")
        css.append(f"font-style: {'italic' if italic else 'normal'}")
    size = get("@PointSize")
    if size:
        css.append(f"font-size: {px(size)}")

    leading = get("Leading")
    if leading == "Auto":
        auto = get("@AutoLeading") or "120"
        css.append(f"line-height: {float(auto) / 100:g}")
    elif leading:
        css.append(f"line-height: {px(leading)}")

    tracking = get("@Tracking")
    if tracking is not None:
        css.append(f"letter-spacing: {float(tracking) / 1000:g}em")

    caps = get("@Capitalization")
    if caps in CAPITALIZATION:
        css.extend(CAPITALIZATION[caps])

    fill, tint = get("@FillColor"), get("@FillTint")
    if fill is not None or tint is not None:
        value = color_value(fill or "Color/Black", tint, known)
        if value:
            css.append(f"color: {value}")

    if get("@Ligatures") == "false":
        css.append("font-variant-ligatures: none")
    figures = get("@OTFFigureStyle")
    if figures in FIGURE_STYLE and figures != "Default":
        css.append(f"font-variant-numeric: {FIGURE_STYLE[figures]}")

    decorations = [d for d, k in (("underline", "@Underline"), ("line-through", "@StrikeThru")) if get(k) == "true"]
    if decorations:
        css.append(f"text-decoration-line: {' '.join(decorations)}")
    shift = get("@BaselineShift")
    if shift not in (None, "0"):
        css.append(f"vertical-align: {px(shift)}")
    position = get("@Position")
    if position in ("Superscript", "OTSuperscript"):
        css.append("vertical-align: super")
    elif position in ("Subscript", "OTSubscript"):
        css.append("vertical-align: sub")
    if get("@NoBreak") == "true":
        css.append("white-space: nowrap")

    if is_paragraph:
        # InDesign adds space before and space after; flex column frames keep
        # CSS from collapsing the two margins into one (see base rules).
        for key, prop in (("@SpaceBefore", "margin-top"), ("@SpaceAfter", "margin-bottom"),
                          ("@LeftIndent", "padding-left"), ("@RightIndent", "padding-right"),
                          ("@FirstLineIndent", "text-indent")):
            value = get(key)
            if value is not None:
                css.append(f"{prop}: {px(value)}")
        align = get("@Justification")
        if align in JUSTIFICATION:
            main, last = JUSTIFICATION[align]
            css.append(f"text-align: {main}")
            if last:
                css.append(f"text-align-last: {last}")
        hyphens = get("@Hyphenation")
        if hyphens is not None:
            css.append(f"hyphens: {'auto' if hyphens == 'true' else 'manual'}")

    for key, default in NOT_CONVERTED.items():
        value = get(key)
        if value is not None and value != default:
            skipped.append(f"{key[1:]}={value}")
    return css, skipped


def rule(selector, css, skipped, title):
    lines = [f"/* {title} */"]
    lines.append(f"{selector} {{")
    lines += [f"  {d};" for d in css]
    if skipped:
        lines.append(f"  /* not converted: {', '.join(skipped)} */")
    lines.append("}")
    return "\n".join(lines)


# ---------------------------------------------------------------------------
# The stylesheet
# ---------------------------------------------------------------------------
BASE_RULES = """\
/* ---------- Frames ----------
   Paragraphs stack in a flex column so space before and space after add up
   (as in InDesign) instead of collapsing into one margin. */
.text-frame {
  display: flex;
  flex-direction: column;
}

/* InDesign ignores space before on the first paragraph in a frame */
.text-frame > .menu-paragraph:first-child { margin-top: 0; }

/* Vertical justification: the frame keeps its height and the text sits at its foot or middle */
.text-frame[data-valign="BottomAlign"],
.text-frame[data-valign="CenterAlign"] {
  height: calc(var(--frame-height) * 1px);
}
.text-frame[data-valign="BottomAlign"] { justify-content: flex-end; }
.text-frame[data-valign="CenterAlign"] { justify-content: center; }
"""


def build(doc, name):
    known = swatches(doc)
    pstyles = collect(doc.get("RootParagraphStyleGroup"), "ParagraphStyle", {})
    cstyles = collect(doc.get("RootCharacterStyleGroup"), "CharacterStyle", {})
    root = "[No paragraph style]"

    header = "\n".join([
        f"/* Generated from {name} by mapping/idml-to-css/idml_to_css.py.",
        "   Don't edit by hand: change the InDesign styles (or the converter) and run it again. */",
    ])
    swatch_block = "\n".join([
        "/* ---------- Swatches ---------- */",
        ":root {",
        *[f"  {var}: {value};" for var, value in known.values()],
        "}",
    ])
    parts = [header, swatch_block, BASE_RULES.rstrip()]

    # Rule 2: document defaults on every paragraph
    if root in pstyles:
        css, skipped = declarations(lambda k: read(pstyles[root], k), known, True)
        parts.append("/* ---------- Paragraph styles ---------- */")
        parts.append(rule(".menu-paragraph", css, skipped, "[No paragraph style]: document defaults"))

    for pname in pstyles:
        if pname.startswith("[No "):
            continue
        get = lambda k, n=pname: resolve(pstyles, n, k, stop_at_root=True)
        css, skipped = declarations(get, known, True)
        if css or skipped:
            parts.append(rule(f'.menu-paragraph[data-pstyle="{pname}"]', css, skipped, pname))

    # Rule 3: character styles, applied in the text or by a GREP style
    parts.append("\n/* ---------- Character styles ---------- */")
    for cname in cstyles:
        if cname.startswith("[No "):
            continue
        get = lambda k, n=cname: resolve(cstyles, n, k, stop_at_root=True)
        css, skipped = declarations(get, known, False)
        if css or skipped:
            parts.append(rule(f'.menu-page [data-cstyle="{cname}"],\n.menu-page [data-grep="{cname}"]', css, skipped, cname))

    return "\n\n".join(parts) + "\n"


def main():
    args = sys.argv[1:]
    name = None
    if "--name" in args:
        i = args.index("--name")
        name = args[i + 1]
        del args[i:i + 2]
    if not args:
        sys.exit(__doc__)
    source = Path(args[0])
    target = Path(args[1]) if len(args) > 1 else source.with_suffix("").with_suffix(".css")
    name = name or source.name
    doc = json.loads(source.read_text(encoding="utf-8"))["Document"]
    target.write_text(build(doc, name), encoding="utf-8")
    print(f"Wrote {target}")


if __name__ == "__main__":
    main()
