"""Profile SIAT SDMX JSON files: code levels, year range. Usage: python -I siat_profile.py <raw_siat_dir>"""
import json, os, sys, re
sys.stdout.reconfigure(encoding="utf-8")
def load(path):
    d = json.load(open(path, encoding="utf-8"))
    meta = None
    for el in d:
        if isinstance(el, dict) and "data" in el:
            return el, d
    return None, d
d = sys.argv[1]
for fn in sorted(os.listdir(d), key=lambda s: int(re.sub(r"\D","",s) or 0)):
    if not fn.endswith(".json"): continue
    el, full = load(os.path.join(d, fn))
    if el is None: print(fn, "NO DATA"); continue
    rows = el["data"]
    lv = {}
    years = set()
    for r in rows:
        L = len(str(r.get("Code","")))
        lv[L] = lv.get(L,0)+1
        for k,v in r.items():
            if k[:4].isdigit() and v not in (None,"","-"): years.add(k)
    ys = sorted(years)
    print(fn, "rows",len(rows), "levels",dict(sorted(lv.items())), "years", ys[0] if ys else None, "-", ys[-1] if ys else None, len(ys))
