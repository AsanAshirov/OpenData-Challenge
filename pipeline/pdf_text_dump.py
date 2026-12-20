"""Dump text of an untrusted PDF (read-only) with PyMuPDF. Usage: python -I pdf_text_dump.py <pdf> [max_pages]"""
import sys, fitz
sys.stdout.reconfigure(encoding="utf-8")
doc = fitz.open(sys.argv[1]); mx = int(sys.argv[2]) if len(sys.argv) > 2 else 999
print("pages", doc.page_count)
for i, p in enumerate(doc):
    if i >= mx: break
    t = p.get_text()
    print(f"--- page {i+1} ---"); print(t[:2500])
