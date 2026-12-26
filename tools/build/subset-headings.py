"""Regenerate the checked-in heading font from the installed Fontsource package.

Run with Python 3, fonttools==4.69.1 and brotli==1.2.1 from the repo root.
The normal site build needs none of these Python packages.
"""

from pathlib import Path
from tempfile import TemporaryDirectory

from fontTools.merge import Merger
from fontTools.subset import Subsetter
from fontTools.ttLib import TTFont

source = Path("node_modules/@fontsource/shippori-mincho-b1/files")
chars = set(map(ord, "実用技術工作機械"))
with TemporaryDirectory() as folder:
    inputs = []
    for path in sorted(source.glob("*-800-normal.woff2")):
        font = TTFont(path, recalcTimestamp=False)
        glyphs = chars.intersection(font.getBestCmap())
        if not glyphs:
            continue
        subset = Subsetter()
        subset.populate(unicodes=glyphs)
        subset.subset(font)
        name = Path(folder) / (path.stem + ".ttf")
        font.flavor = None
        font.save(name)
        inputs.append(str(name))
        chars -= glyphs
        if not chars:
            break
    if chars:
        raise ValueError(f"Missing characters {chars}")

    output = Merger().merge(inputs)
    # Keep the original timestamps for reproducible output.
    for key in ("created", "modified"):
        setattr(output["head"], key, getattr(font["head"], key))
    output.flavor = "woff2"
    output.recalcTimestamp = False
    output.save("website/assets/shippori-headings.woff2")
