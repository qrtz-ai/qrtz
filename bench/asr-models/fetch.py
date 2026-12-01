#!/usr/bin/env python3
"""fetch.py <model key> <dest>: download one bench model from Hugging Face at its pinned revision (models.json),
only the listed top-level entries, and record every file's sha256 in <dest>/<key>/files.json. Prints the dir."""
import hashlib, json, os, shutil, sys, urllib.request
here = os.path.dirname(os.path.abspath(__file__))
key, dest = sys.argv[1], sys.argv[2]
m = json.load(open(os.path.join(here, "models.json")))[key]
out = os.path.join(dest, key); os.makedirs(out, exist_ok=True)
sub = m.get("subdir", "")
def tree(path):
    url = f"https://huggingface.co/api/models/{m['repo']}/tree/{m['revision']}/{path}".rstrip("/")
    for e in json.load(urllib.request.urlopen(url)):
        if e["type"] == "directory": yield from tree(e["path"])
        else: yield e
files = []
for inc in m["include"]:
    p = f"{sub}/{inc}" if sub else inc
    entries = list(tree(p)) if inc.endswith(".mlmodelc") else [{"path": p, "size": None}]
    for e in entries:
        rel = e["path"][len(sub) + 1:] if sub else e["path"]
        local = os.path.join(out, rel); os.makedirs(os.path.dirname(local), exist_ok=True)
        urllib.request.urlretrieve(f"https://huggingface.co/{m['repo']}/resolve/{m['revision']}/{e['path']}", local)
        h = hashlib.sha256(open(local, "rb").read()).hexdigest()
        files.append({"path": rel, "size": os.path.getsize(local), "sha256": h})
for a, b in m.get("alias", {}).items():
    shutil.copytree(os.path.join(out, a), os.path.join(out, b), dirs_exist_ok=True)
json.dump({"repo": m["repo"], "revision": m["revision"], "bytes": sum(f["size"] for f in files), "files": files},
          open(os.path.join(out, "files.json"), "w"), indent=1)
print(out)
