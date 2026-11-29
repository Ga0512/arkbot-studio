"""project.py — a reconstruction project directory and its JSON files (system Python).

A project is one directory per scene. Every stage reads and writes inside it:

    project.json          name, references, created, toolkit version
    inventory.json        written by the agent: what is in the photo(s) and how each element is made
    asset_manifest.json   written by the tools: per-asset files, hashes, QC results, Tripo settings
    00_reference/         ref_01.png ... (+ references.json: size, sha256, EXIF focal if any)
    01_asset_images/<id>/ raw/ (GPT Image downloads as-is) -> front.png left.png right.png back.png
    02_models/<id>/       the Tripo download (zip kept) and its extracted files
    03_project/           landmarks.json, camera.json, params.json, scene.py, assets.blend
    04_renders/           checkpoints/ and compare/
    05_output/            <name>.blend
    prompts/              <id>.txt (paste into ChatGPT), <id>_crop.png, tripo/<id>.md
    reports/              one JSON report per stage
"""
import hashlib
import json
import os
import time

VERSION = "0.1.0"

LAYOUT = {
    "reference": "00_reference",
    "views": "01_asset_images",
    "models": "02_models",
    "scene": "03_project",
    "renders": "04_renders",
    "output": "05_output",
    "prompts": "prompts",
    "reports": "reports",
}
VIEWS = ("front", "left", "right", "back")
ROUTES = ("generate", "procedural", "library")


def sha256(path, chunk=1 << 20):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for b in iter(lambda: f.read(chunk), b""):
            h.update(b)
    return h.hexdigest()


def read_json(path, default=None):
    if not os.path.exists(path):
        return default
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def write_json(path, data):
    os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8", newline="\n") as f:
        json.dump(data, f, ensure_ascii=False, indent=1)
        f.write("\n")
    os.replace(tmp, path)
    return path


class Project:
    def __init__(self, root):
        self.root = os.path.abspath(root)
        if not os.path.exists(os.path.join(self.root, "project.json")):
            raise SystemExit(f"not a ref2scene project (no project.json): {self.root}")
        self.meta = read_json(os.path.join(self.root, "project.json"))
        self.name = self.meta["name"]

    def path(self, key, *parts):
        return os.path.join(self.root, LAYOUT.get(key, key), *parts)

    def rel(self, path):
        return os.path.relpath(path, self.root).replace("\\", "/")

    # ---------------------------------------------------------------- json files
    def load(self, name, default=None):
        return read_json(os.path.join(self.root, name), default)

    def save(self, name, data):
        return write_json(os.path.join(self.root, name), data)

    @property
    def inventory(self):
        inv = self.load("inventory.json")
        if inv is None:
            raise SystemExit("inventory.json is missing: write it first (see docs/WORKFLOW.md, stage 1)")
        return inv

    def elements(self, route=None):
        return [e for e in self.inventory["elements"] if route is None or e["route"] == route]

    def element(self, asset_id):
        for e in self.inventory["elements"]:
            if e["id"] == asset_id:
                return e
        raise SystemExit(f"unknown asset id {asset_id!r} (not in inventory.json)")

    def manifest(self):
        return self.load("asset_manifest.json", {"assets": {}})

    def update_manifest(self, asset_id, section, data):
        m = self.manifest()
        m.setdefault("assets", {}).setdefault(asset_id, {})[section] = data
        m["updated"] = time.strftime("%Y-%m-%dT%H:%M:%S")
        self.save("asset_manifest.json", m)
        return m

    def references(self):
        return self.meta.get("references", [])

    def reference_path(self, ref_id=None):
        refs = self.references()
        r = refs[0] if ref_id is None else next(x for x in refs if x["id"] == ref_id)
        return os.path.join(self.root, r["file"])
