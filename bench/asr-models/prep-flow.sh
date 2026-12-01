#!/usr/bin/env bash
# prep-flow.sh <out dir>: Flow's dictation clips (native/qrtz-helper/scripts/echo-clips.tsv, the echo-bench prompts)
# spoken with `say` at 16 kHz. Set "flow": each prompt in its own voice (the echo-bench set). Set "flow-x": every prompt
# again in each other installed English voice of a fixed list, for more words. Writes <out>/flow.json.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"; tsv="$here/../../native/qrtz-helper/scripts/echo-clips.tsv"
out="$1"; mkdir -p "$out"
have="$(say -v '?' | awk '{print $1}')"
extra=(Samantha Daniel Karen Moira Tessa Rishi Fred Ralph)
python3 - "$tsv" "$out" "$have" "${extra[@]}" <<'PY'
import json, re, subprocess, sys
tsv, out, have, extra = sys.argv[1], sys.argv[2], set(sys.argv[3].split()), sys.argv[4:]
rows, items = [l.rstrip("\n").split("\t") for l in open(tsv) if l.strip() and not l.startswith("#")], []
for name, voice, text in rows:
    ref = re.sub(r"\s+", " ", re.sub(r"\[\[slnc \d+\]\]", " ", text)).strip()
    for v in [voice] + [x for x in extra if x != voice]:
        if v not in have: continue
        p = f"{out}/{name}-{v}.wav"
        subprocess.run(["say", "-v", v, "-o", p, "--data-format=LEF32@16000", text], check=True)
        items.append({"id": f"{name}-{v}", "set": "flow" if v == voice else "flow-x", "path": p, "ref": ref})
json.dump(items, open(f"{out}/flow.json", "w"), indent=1)
print(len(items), "flow clips;", sum(i["set"] == "flow" for i in items), "in the primary set")
PY
