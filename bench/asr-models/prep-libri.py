#!/usr/bin/env python3
"""prep-libri.py <LibriSpeech root> <out json>: the linux-crosscheck eval set (docs/echo/linux-crosscheck/evalset.py:
150 test-clean + 150 test-other utterances, random.Random(7)), as bench clips (paths relative to the root)."""
import glob, json, os, random, sys
root, out, items = sys.argv[1], sys.argv[2], []
for split, n in (("test-clean", 150), ("test-other", 150)):
    s = []
    for t in sorted(glob.glob(f"{root}/{split}/*/*/*.trans.txt")):
        d = os.path.dirname(t)
        for line in open(t):
            i, ref = line.strip().split(" ", 1); s.append((split, i, f"{d}/{i}.flac", ref))
    random.Random(7).shuffle(s); items += s[:n]
json.dump([{"id": i, "set": sp, "path": os.path.relpath(p, root), "ref": r} for sp, i, p, r in items], open(out, "w"), indent=1)
print(len(items))
