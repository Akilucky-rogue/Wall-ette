#!/usr/bin/env python3
"""
The fonts the app carries, cut down to what it uses (from 1.15.2, so nothing
is asked of Google Fonts):

  assets/fonts/icons.woff2      Material Symbols Outlined: every icon the code
                                names, at the one weight the app draws (200),
                                hollow and filled
  assets/fonts/statement-*.woff2  Inter and Manrope for the statement that
                                Export saves, which carries its fonts inside

scripts/icon-names.json lists the icons and the file they're in;
scripts/check-fonts.mjs fails when the code names one that isn't there. Then:

  pip install fonttools brotli
  npm pack material-symbols@0.51.0 --pack-destination /tmp/icons
  tar -xzf /tmp/icons/material-symbols-0.51.0.tgz -C /tmp/icons
  python3 scripts/icon-font.py /tmp/icons/package/material-symbols-outlined.woff2

A name is any word in quotes or alone between tags that Material Symbols has
too, so a few come along that are only words. Nothing here runs in a build.
"""
import hashlib
import io
import json
import os
import re
import sys
from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'assets', 'fonts')
at = lambda *p: os.path.join(ROOT, *p)


def words_in_code():
    text = [open(at('App.tsx'), encoding='utf-8').read()]
    for folder in ('components', 'services', 'utils', 'context'):
        for here, _, files in os.walk(at(folder)):
            text += [open(os.path.join(here, f), encoding='utf-8').read() for f in files if f.endswith(('.ts', '.tsx'))]
    text = '\n'.join(text)
    return set(re.findall(r"""['"`]([a-z0-9_]+)['"`]""", text)) | set(re.findall(r'>\s*([a-z0-9_]+)\s*<', text))


def narrowed(font, limits):
    """The font at these weights only, read back from its bytes (the subsetter needs a whole one)."""
    out = io.BytesIO()
    instancer.instantiateVariableFont(font, limits).save(out)
    out.seek(0)
    return TTFont(out)


def save(font, keep, path, names=None):
    options = subset.Options(flavor='woff2', layout_features=['*'], name_IDs=['*'], notdef_outline=True, layout_closure=names is None)
    s = subset.Subsetter(options)
    s.populate(glyphs=names or [], unicodes=keep)
    s.subset(font)
    # Google's own copyright and version stay in the file's name table.
    subset.save_font(font, path, options)
    print(f'{os.path.relpath(path, ROOT)}: {os.path.getsize(path) / 1024:.0f} KB')


def icons(source):
    font = TTFont(source)
    letters = {}
    for code, glyph in font.getBestCmap().items():
        if code < 128:
            letters[glyph] = chr(code).lower()
    drawn = {}
    for lookup in font['GSUB'].table.LookupList.Lookup:
        for table in lookup.SubTable:
            table = getattr(table, 'ExtSubTable', table)
            for first, ligatures in getattr(table, 'ligatures', {}).items():
                for ligature in ligatures:
                    drawn[''.join(letters.get(g, '?') for g in [first] + ligature.Component)] = ligature.LigGlyph
    used = sorted(words_in_code() & drawn.keys())
    font = narrowed(font, {'wght': 200, 'GRAD': 0, 'opsz': 24})
    path = os.path.join(OUT, 'icons.woff2')
    # The letters spell the names, each a ligature for its icon.
    save(font, [c for c in range(32, 127)], path, names=[drawn[n] for n in used])
    with open(at('scripts', 'icon-names.json'), 'w', encoding='utf-8') as f:
        json.dump({'from': 'material-symbols 0.51.0', 'sha256': hashlib.sha256(open(path, 'rb').read()).hexdigest(), 'icons': used}, f, indent=1)
        f.write('\n')
    print(len(used), 'icons')


def statement():
    # Latin with accents, the rupee and other currencies, dashes, quotes, dots and arrows.
    keep = [*range(0x20, 0x7F), *range(0xA0, 0x180), 0x2013, 0x2014, 0x2018, 0x2019, 0x201C, 0x201D, 0x2022, 0x2026, 0x2032, 0x2033, 0x20A8, 0x20AC, 0x20B9, 0x2190, 0x2192, 0x2212, 0x2248]
    # Fontsource splits each font by script: the rupee is in "latin-ext". Manrope is for the headings only.
    for name, part, limits in (('inter', 'latin', {'wght': (400, 700)}), ('inter', 'latin-ext', {'wght': (400, 700)}), ('manrope', 'latin', {'wght': 700})):
        font = TTFont(at('node_modules', '@fontsource-variable', name, 'files', f'{name}-{part}-wght-normal.woff2'))
        have = set(font.getBestCmap())
        save(narrowed(font, limits), [c for c in keep if c in have], os.path.join(OUT, f'statement-{name}-{part}.woff2'))


if __name__ == '__main__':
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    os.makedirs(OUT, exist_ok=True)
    icons(sys.argv[1])
    statement()
