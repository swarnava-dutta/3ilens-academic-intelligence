"""The theme's hex copies stay in step with the theme itself.

frontend/src/app/globals.css (`@theme static`) is the one source of the colours. A few places cannot
read a CSS variable (the viewport theme colour, exported chart images), so frontend/src/theme/index.ts
keeps hex copies of some of them, and app/icon.svg draws the navy tile and three logo bars. The frontend has no
test runner, so this reads the files the same way test_contract.py reads types.ts.
"""

from __future__ import annotations

import re
from pathlib import Path

FRONTEND = Path(__file__).resolve().parents[2] / "frontend" / "src"
GLOBALS_CSS = FRONTEND / "app" / "globals.css"
THEME_TS = FRONTEND / "theme" / "index.ts"
ICON_SVG = FRONTEND / "app" / "icon.svg"

HEX = r"#[0-9a-fA-F]{6}"


def _theme_block() -> str:
    css = GLOBALS_CSS.read_text(encoding="utf-8")
    start = css.index("@theme static {")
    depth = 0
    for i in range(start, len(css)):
        if css[i] == "{":
            depth += 1
        elif css[i] == "}":
            depth -= 1
            if depth == 0:
                return css[start : i + 1]
    raise AssertionError("@theme static block is not closed")


def css_colours() -> dict[str, str]:
    """`--color-<name>: #hex` pairs (references to other variables are skipped)."""
    block = re.sub(r"/\*.*?\*/", "", _theme_block(), flags=re.S)
    return {m[1]: m[2].lower() for m in re.finditer(rf"--color-([a-z0-9-]+)\s*:\s*({HEX})\s*;", block)}


def css_references() -> dict[str, str]:
    """`--color-<name>: var(--color-<other>)` pairs."""
    block = re.sub(r"/\*.*?\*/", "", _theme_block(), flags=re.S)
    return {m[1]: m[2] for m in re.finditer(r"--color-([a-z0-9-]+)\s*:\s*var\(--color-([a-z0-9-]+)\)\s*;", block)}


def ts_palette() -> dict[str, str]:
    ts = THEME_TS.read_text(encoding="utf-8")
    body = ts[ts.index("export const palette = {") : ts.index("} as const;")]
    return {m[1]: m[2].lower() for m in re.finditer(rf'"?([a-z0-9-]+)"?\s*:\s*"({HEX})"', body)}


def test_ts_palette_matches_globals_css():
    css = css_colours()
    ts = ts_palette()
    assert ts, "no palette entries parsed from theme/index.ts"
    missing = sorted(set(ts) - set(css))
    assert not missing, f"theme/index.ts names colours globals.css does not define as hex: {missing}"
    drift = {name: (ts[name], css[name]) for name in ts if ts[name] != css[name]}
    assert not drift, f"theme/index.ts (ts, css) differs from globals.css: {drift}"


def test_semantic_names_point_at_defined_colours():
    css = css_colours()
    refs = css_references()
    for name in ("primary", "primary-hover", "secondary", "success", "warning", "danger", "info", "border"):
        assert name in refs, f"--color-{name} is missing from the theme"
    assert css["ring"] == "#0b8fb0", "the light-surface focus ring is not the approved cyan"
    tailwind_palettes = ("slate-",)
    dangling = {
        name: target
        for name, target in refs.items()
        if target not in css and target not in refs and not target.startswith(tailwind_palettes)
    }
    assert not dangling, f"theme names point at undefined colours: {dangling}"


def test_primary_and_secondary_values():
    """The two brand roles resolve to the approved blue and navy."""
    css = css_colours()
    refs = css_references()
    assert css[refs["primary"]] == "#0875b7"
    assert css[refs["secondary"]] == "#052b4b"


def test_logo_uses_theme_colours():
    svg = ICON_SVG.read_text(encoding="utf-8").lower()
    css = css_colours()
    assert css["ink-900"] in svg, "icon.svg tile is not ink-900"
    for name in ("lime", "mint", "highlight"):
        assert css[name] in svg, f"icon.svg is missing the {name} logo bar"


SOURCE_FILES = [p for p in FRONTEND.rglob("*") if p.suffix in (".ts", ".tsx") and p != THEME_TS]


def test_components_take_colours_from_the_theme():
    """No component keeps its own hex copy of a colour: charts and status marks read the theme's CSS
    variables (`var(--color-...)`, charts/core.tsx `token`), so a token change reaches every chart.
    Only theme/index.ts holds hex copies, and those are checked above."""
    copies = {
        str(path.relative_to(FRONTEND)): sorted(set(re.findall(r"#[0-9a-fA-F]{6}\b|[\"']#[0-9a-fA-F]{3}[\"']", text)))
        for path in SOURCE_FILES
        if (text := path.read_text(encoding="utf-8"))
    }
    copies = {name: found for name, found in copies.items() if found}
    assert not copies, f"hex colours outside the theme (use var(--color-...) or charts/core token): {copies}"


def test_colour_variables_used_in_code_are_defined():
    """Every `var(--color-x)` and charts/core `token("x")` in the code names a colour the theme defines
    (or a Tailwind slate step the theme itself builds on)."""
    defined = set(css_colours()) | set(css_references())
    used: dict[str, set[str]] = {}
    for path in SOURCE_FILES:
        text = path.read_text(encoding="utf-8")
        names = set(re.findall(r"var\(--color-([a-z0-9-]+)\)", text)) | set(re.findall(r"\btoken\(\"([a-z0-9-]+)\"\)", text))
        for name in names:
            if "${" not in name and name not in defined and not name.startswith("slate-"):
                used.setdefault(name, set()).add(str(path.relative_to(FRONTEND)))
    assert not used, f"colour variables the theme does not define: {used}"
