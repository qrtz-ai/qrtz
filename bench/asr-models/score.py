#!/usr/bin/env python3
"""score.py <results dir> [--base parakeet-v2]: one table from the bench's result JSONs (<key>.json).
WER: Whisper's English normalizer (what the Open ASR Leaderboard uses) on both sides, then jiwer. dWER vs the base
model carries a 95 % paired bootstrap interval over clips. Latency: per clip, the median of passes after the first
(the first decode of a clip is a cold one); then p50/p90 over the clips. RTF: decode time / audio time."""
import glob, json, os, random, re, statistics, sys
import jiwer
from whisper_normalizer.english import EnglishTextNormalizer
_norm = EnglishTextNormalizer()
# Clock times: "three thirty", 3:30, 3.30 and "3 30" are all 330 (the normalizer spells them differently).
norm = lambda t: re.sub(r"\b(\d{1,2})[.: ](\d\d)\b", r"\1\2", _norm(re.sub(r"\b(\d{1,2})[.:](\d\d)\b", r"\1\2", t)))
d = sys.argv[1]; base = sys.argv[sys.argv.index("--base") + 1] if "--base" in sys.argv else "parakeet-v2"
models = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "models.json")))

def counts(rows):
    out = {}
    for r in rows:
        ref, hyp = norm(r["ref"]), norm(r["hyp"])
        if not ref.strip(): continue
        o = jiwer.process_words(ref, hyp if hyp.strip() else "<empty>")
        out[r["id"]] = (o.substitutions + o.deletions + o.insertions, len(ref.split()))
    return out
def wer(c, ids=None):
    ids = ids or c.keys(); e = sum(c[i][0] for i in ids); n = sum(c[i][1] for i in ids); return 100 * e / max(n, 1)
def boot(a, b, ids, n=2000):
    ids = list(ids); rng = random.Random(1); ds = []
    for _ in range(n):
        s = [rng.choice(ids) for _ in ids]; ds.append(wer(a, s) - wer(b, s))
    ds.sort(); return ds[int(.025 * n)], ds[int(.975 * n)]
def pct(xs, p): xs = sorted(xs); return xs[min(len(xs) - 1, int(p * len(xs)))] if xs else float("nan")

res = {os.path.basename(p)[:-5]: json.load(open(p)) for p in glob.glob(os.path.join(d, "*.json"))
       if not p.endswith((".files.json", "summary.json"))}
sets = [("flow", ["flow"]), ("flow+x", ["flow", "flow-x"]), ("ls-clean", ["test-clean"]), ("ls-other", ["test-other"]), ("ls-all", ["test-clean", "test-other"])]
C = {k: {s: counts([r for r in v["rows"] if r["set"] in ss]) for s, ss in sets} for k, v in res.items()}
hdr = ["model", "WER flow (21)", "WER flow+voices", "WER LS clean", "WER LS other", "WER LS 300", "dWER flow+voices vs base [95% CI]", "dWER LS vs base [95% CI]",
       "flow decode p50 / p90 ms", "short (<3 s) p50 ms", "RTF LS", "cold load s", "warm load s", "footprint MB (load / peak)", "download MB", "errors"]
lines = ["| " + " | ".join(hdr) + " |", "|" + "---|" * len(hdr)]
order = [k for k in models if k in res] + [k for k in res if k not in models]
summary = {}
for k in order:
    v = res[k]; c = C[k]
    flow = [r for r in v["rows"] if r["set"].startswith("flow")]
    lat = [statistics.median(r["decodeMs"][1:] or r["decodeMs"]) for r in flow]
    short = [statistics.median(r["decodeMs"][1:] or r["decodeMs"]) for r in flow if r["audioSec"] < 3]
    ls = [r for r in v["rows"] if r["set"].startswith("test-")]
    rtf = sum(r["decodeMs"][0] for r in ls) / 1000 / max(sum(r["audioSec"] for r in ls), 1e-9)
    def dcol(s):
        if k == base or base not in C: return "—"
        ids = set(c[s]) & set(C[base][s]); lo, hi = boot(c[s], C[base][s], ids)
        return f"{wer(c[s], ids) - wer(C[base][s], ids):+.2f} [{lo:+.2f}, {hi:+.2f}]"
    fj = os.path.join(d, k + ".files.json"); mb = json.load(open(fj))["bytes"] / 1e6 if os.path.exists(fj) else float("nan")
    row = [k] + [f"{wer(c[s]):.2f}" for s in ("flow", "flow+x", "ls-clean", "ls-other", "ls-all")] + [dcol("flow+x"), dcol("ls-all"),
           f"{pct(lat, .5):.0f} / {pct(lat, .9):.0f}", f"{pct(short, .5):.0f}", f"{rtf:.3f}", f"{v['coldLoadMs'] / 1000:.1f}",
           f"{(v['warmLoadMs'] or float('nan')) / 1000:.1f}", f"{v['footprintAfterLoadMB']:.0f} / {v['footprintPeakMB']:.0f}", f"{mb:.0f}", str(len(v["errors"]))]
    lines.append("| " + " | ".join(row) + " |")
    summary[k] = dict(zip(hdr, row))
print("\n".join(lines))
m = next(iter(res.values())); print(f"\nmachine: {m['machine']}; {m['os']}; clips: {len(m['rows'])}")
json.dump(summary, open(os.path.join(d, "summary.json"), "w"), indent=1)
if "--diffs" in sys.argv:
    for k in order:
        if k == base: continue
        b = {r["id"]: r for r in res[base]["rows"]}
        print(f"\n## {k}: Flow clips that differ from {base}")
        for r in res[k]["rows"]:
            if r["set"].startswith("flow") and r["id"] in b and norm(r["hyp"]) != norm(b[r["id"]]["hyp"]):
                print(f"- {r['id']}\n  ref:  {r['ref']}\n  base: {b[r['id']]['hyp']}\n  this: {r['hyp']}")
