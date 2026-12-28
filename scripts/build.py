#!/usr/bin/env python3
"""Build the reproducible ZotGrid XPI, and the file Zotero reads to learn of a new
version, with the Python standard library only.

    python3 scripts/build.py
"""
import hashlib
import json
from pathlib import Path
import zipfile

# The folder of the project: this script sits one level below it.
ROOT = Path(__file__).resolve().parents[1]
# Everything Zotero loads when the plugin runs, and nothing else: tests, documents
# and this script stay out of the package. A source file added to the plugin must
# be added here as well; left out, it is missing from the package and bootstrap.js
# fails when it loads it. The licence is added by build().
RUNTIME_FILES = (
    "bootstrap.js",
    "covers.js",
    "epub-cover.js",
    "grid.css",
    "grid.js",
    "icons/icon-48.png",
    "icons/icon-96.png",
    "icons/icon.svg",
    "manifest.json",
    "model.js",
    "prefs-pane.js",
    "prefs.js",
    "prefs.xhtml",
    "snapshot.js",
    "strings.js",
    "thumbnail-renderer.html",
    "thumbnail-renderer.js",
    "thumbnails.js",
    "viewer.js",
)
# Where the packages are published. The update address of the manifest and the
# download address written in updates.json are both built on it.
RELEASES = "https://github.com/theochass/ZotGrid/releases"


# Add one file to the archive with a fixed date, fixed permissions and no other
# metadata: the same sources then always give the same bytes, hence the same hash.
def add_file(archive, path, name):
    info = zipfile.ZipInfo(name, (2026, 12, 27, 0, 0, 0))
    info.compress_type = zipfile.ZIP_DEFLATED
    info.external_attr = 0o644 << 16
    archive.writestr(info, path.read_bytes())


# Check the manifest, then write into dist/ the package (<name>-<version>.xpi),
# its SHA-256 and updates.json. An assertion stops the build when the manifest
# lacks what Zotero needs or names another update address.
def build():
    manifest = json.loads((ROOT / "manifest.json").read_text())
    app = manifest["applications"]["zotero"]
    # Zotero needs the first two to install and to update the plugin; the last two
    # say which versions of Zotero may load it, and are repeated in updates.json.
    for key in ("id", "update_url", "strict_min_version", "strict_max_version"):
        assert app.get(key), f"Missing required Zotero manifest field: {key}"
    assert app["update_url"] == f"{RELEASES}/latest/download/updates.json", "Unexpected update address"
    version = manifest["version"]
    dist = ROOT / "dist"
    dist.mkdir(exist_ok=True)
    target = dist / f"{manifest['name']}-{version}.xpi"
    # In alphabetical order, whatever the order of the list above: again for
    # identical bytes.
    names = sorted(RUNTIME_FILES + ("LICENSE",))
    with zipfile.ZipFile(target, "w") as archive:
        for name in names:
            add_file(archive, ROOT / name, name)
    # Read the archive back: every file intact, and exactly the list wanted.
    with zipfile.ZipFile(target) as archive:
        assert archive.testzip() is None
        assert archive.namelist() == names
    # The hash is written for people in SHA256SUMS.txt and for Zotero in
    # updates.json: Zotero refuses a download that does not match it.
    digest = hashlib.sha256(target.read_bytes()).hexdigest()
    (dist / "SHA256SUMS.txt").write_text(f"{digest}  {target.name}\n")
    # What Zotero reads at the update address to learn that a version exists.
    updates = {"addons": {app["id"]: {"updates": [{
        "version": version,
        "update_link": f"{RELEASES}/download/v{version}/{target.name}",
        "update_hash": f"sha256:{digest}",
        "applications": {"zotero": {
            "strict_min_version": app["strict_min_version"],
            "strict_max_version": app["strict_max_version"],
        }},
    }]}}}
    (dist / "updates.json").write_text(json.dumps(updates, indent=2) + "\n")
    print(f"Built {target.name} ({target.stat().st_size:,} bytes)")


if __name__ == "__main__":
    build()
