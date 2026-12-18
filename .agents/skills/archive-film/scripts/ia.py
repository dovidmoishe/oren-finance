#!/usr/bin/env python3
"""Search, inspect and download public-domain films from the Internet Archive.

  ia.py search "stock exchange" [--collection prelinger] [--rows 40] [--year 1930-1965]
  ia.py meta IDENTIFIER            # title, year, licence, rights, description
  ia.py files IDENTIFIER           # video files with size and format
  ia.py get IDENTIFIER DEST_DIR    # downloads the best MP4 and writes IDENTIFIER.source.json beside it

Standard library only. Always read `meta` before using a film: the licence or rights line is the proof you keep.
"""
import json, os, sys, urllib.parse, urllib.request

UA = {"User-Agent": "archive-film-skill/1.0"}


def fetch(url):
    with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=60) as r:
        return json.load(r)


def search(q, collection=None, rows=40, year=None):
    parts = [f"({q})", "mediatype:movies"]
    if collection:
        parts.append(f"collection:{collection}")
    if year:
        a, b = year.split("-")
        parts.append(f"year:[{a} TO {b}]")
    params = [("q", " AND ".join(parts)), ("rows", str(rows)), ("output", "json"), ("sort[]", "downloads desc")]
    params += [("fl[]", f) for f in ("identifier", "title", "year", "licenseurl", "collection", "downloads")]
    d = fetch("https://archive.org/advancedsearch.php?" + urllib.parse.urlencode(params))
    for doc in d["response"]["docs"]:
        lic = doc.get("licenseurl", "") or "-"
        cols = ",".join(c for c in doc.get("collection", []) if c in ("prelinger", "feature_films", "classic_tv", "publicdomainmovies", "nasa"))
        print(f"{doc['identifier']:<55} {str(doc.get('year', '?')):<6} {lic[:45]:<45} {cols:<20} {doc.get('title', '')[:70]}")


def meta(ident):
    m = fetch(f"https://archive.org/metadata/{ident}")["metadata"]
    for k in ("title", "year", "date", "creator", "sponsor", "licenseurl", "rights", "collection"):
        if k in m:
            print(f"{k:>10}: {m[k]}")
    desc = m.get("description", "")
    desc = desc if isinstance(desc, str) else " ".join(desc)
    print(f"{'desc':>10}: {desc[:900]}")
    print(f"{'page':>10}: https://archive.org/details/{ident}")


def video_files(ident):
    files = fetch(f"https://archive.org/metadata/{ident}")["files"]
    vids = [f for f in files if f.get("name", "").lower().endswith((".mp4", ".mpeg", ".mpg", ".mov", ".avi", ".ogv", ".m4v"))]
    return sorted(vids, key=lambda f: -int(f.get("size", 0)))


def files(ident):
    for f in video_files(ident):
        print(f"{int(f.get('size', 0)) / 1e6:8.1f} MB  {f.get('format', ''):<20} {f['name']}")


def get(ident, dest):
    vids = video_files(ident)
    mp4 = [f for f in vids if f["name"].lower().endswith(".mp4")]
    # Prefer the largest MP4 that is not the tiny 512kb derivative; fall back to anything playable.
    pick = next((f for f in mp4 if "512kb" not in f["name"]), mp4[0] if mp4 else (vids[0] if vids else None))
    if not pick:
        sys.exit(f"no video files in {ident}")
    os.makedirs(dest, exist_ok=True)
    out = os.path.join(dest, os.path.basename(pick["name"]))
    url = f"https://archive.org/download/{ident}/{urllib.parse.quote(pick['name'])}"
    print(f"downloading {url} ({int(pick.get('size', 0)) / 1e6:.0f} MB)")
    with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=600) as r, open(out, "wb") as fh:
        while chunk := r.read(1 << 20):
            fh.write(chunk)
    m = fetch(f"https://archive.org/metadata/{ident}")["metadata"]
    rec = {k: m.get(k) for k in ("title", "year", "date", "licenseurl", "rights", "collection")}
    rec.update(identifier=ident, page=f"https://archive.org/details/{ident}", file=os.path.basename(out))
    json.dump(rec, open(out.rsplit(".", 1)[0] + ".source.json", "w"), indent=1)
    print(out)


def main():
    a = sys.argv[1:]
    if not a:
        sys.exit(__doc__)
    cmd, rest = a[0], a[1:]
    if cmd == "search":
        opts = {"collection": None, "rows": 40, "year": None}
        q = []
        i = 0
        while i < len(rest):
            if rest[i].startswith("--"):
                opts[rest[i][2:]] = rest[i + 1]
                i += 2
            else:
                q.append(rest[i])
                i += 1
        search(" ".join(q), opts["collection"], int(opts["rows"]), opts["year"])
    elif cmd == "meta":
        meta(rest[0])
    elif cmd == "files":
        files(rest[0])
    elif cmd == "get":
        get(rest[0], rest[1])
    else:
        sys.exit(__doc__)


main()
