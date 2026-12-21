"""Stage a tested Pages ZIP as plain files without executing the PR's code."""

import re
import stat
import sys
from pathlib import Path
from zipfile import ZipFile

REQUIRED = {"index.html", "machine.html", "navigation.js", "assets/workshop.js"}
ROOT = {"index.html", "machine.html", "navigation.js", "music.js", "site.css",
        "workshop.css", "favicon.ico", "favicon.svg"}
DIRECTORIES = {"assets/", "assets/fonts/", "machines/", "vendor/"}
ASSET = re.compile(r"(?:assets/(?:fonts/)?|machines/|vendor/)[a-zA-Z0-9][a-zA-Z0-9_-]*"
                   r"\.(?:js|css|txt|woff2|mp3|glb|webp|zip|nc|gc|gcode|svg|dxf)")


def stage(archive, destination):
    with ZipFile(archive) as build:
        files = build.infolist()
        if len(files) > 20_000 or sum(f.file_size for f in files) > 256 * 1024**2:
            raise ValueError("Preview archive exceeds the staging limit")
        seen = set()
        for item in files:
            name = item.filename
            kind = stat.S_IFMT(item.external_attr >> 16)
            if (name != item.orig_filename or name.lower() in seen or
                    kind not in (0, stat.S_IFDIR if item.is_dir() else stat.S_IFREG) or
                    item.file_size > 25 * 1024**2):
                raise ValueError("Unsafe, duplicate or oversized preview entry")
            seen.add(name.lower())
            if name in {"CNAME", ".nojekyll"} or name in DIRECTORIES:
                continue
            # An allowlist also excludes _worker.js, functions, _redirects,
            # _routes.json, _headers, dotfiles and Wrangler configuration.
            if name not in ROOT and not ASSET.fullmatch(name):
                raise ValueError("Unexpected preview path: " + ascii(name))
        if not REQUIRED.issubset(build.namelist()):
            raise ValueError("Incomplete workshop build")

        destination.mkdir(parents=True, exist_ok=False)
        for item in files:
            if item.is_dir() or item.filename in {"CNAME", ".nojekyll"}:
                continue
            target = destination / item.filename
            target.parent.mkdir(exist_ok=True, parents=True)
            target.write_bytes(build.read(item))


if __name__ == "__main__":
    _, directory, output = sys.argv
    archive, = Path(directory).iterdir()
    stage(archive, Path(output))
