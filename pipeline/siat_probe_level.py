"""Probe SIAT SDMX JSON files: print title, number of territories, years, and sample values.
Usage: python -I siat_probe_level.py <file1.json> [file2.json ...]"""
import json, sys
sys.stdout.reconfigure(encoding="utf-8")
for p in sys.argv[1:]:
    d = json.load(open(p, encoding="utf-8"))
    if isinstance(d, list):
        d = d[0]
    meta = d.get("metadata") or {}
    data = d.get("data") or []
    keys = list(d.keys())
    title = ""
    for m in (meta if isinstance(meta, list) else [meta]):
        if isinstance(m, dict):
            title = m.get("name_ru") or m.get("NAME_RU") or title
    print("==", p.split("/")[-1].split("\\")[-1], "keys:", keys[:8], "rows:", len(data))
    if data:
        r0 = data[0]
        print("   cols:", list(r0.keys())[:12])
        codes = [r.get("Code") or r.get("code") for r in data]
        print("   codes sample:", codes[:3], "...", codes[-3:])
        long_codes = [c for c in codes if c and len(str(c)) >= 7]
        print("   n 7-digit codes:", len(long_codes))
