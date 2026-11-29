#!/usr/bin/env python3
"""Build data/*.json for the Mishnayot PWA from Sefaria's public export.

Sources (all marked "Public Domain" in their Sefaria version records):
  Mishnah   - "Torat Emet 357" (vocalized)
  Bikkurim 4 - "Version of the Gemara - vocalized" (Torat Emet has no chapter 4)
  Bartenura - "On Your Way"

Usage:  python3 scripts/build_data.py <cache_dir> <out_dir>
The cache dir keeps the raw downloads so re-runs are offline.
"""
import html, json, os, re, subprocess, sys, urllib.parse

SHA = "bb79132716432e0ca5d0e071b4f6d46fa622aa27"  # Sefaria-Export-Archive, 2025-03-18 snapshot
BASE = f"https://raw.githubusercontent.com/Sefaria/Sefaria-Export-Archive/{SHA}/json/Mishnah/"

SEDARIM = [
    ("zeraim", "זרעים", "Seder Zeraim", ["Berakhot", "Peah", "Demai", "Kilayim", "Sheviit", "Terumot",
        "Maasrot", "Maaser Sheni", "Challah", "Orlah", "Bikkurim"]),
    ("moed", "מועד", "Seder Moed", ["Shabbat", "Eruvin", "Pesachim", "Shekalim", "Yoma", "Sukkah", "Beitzah",
        "Rosh Hashanah", "Ta'anit", "Megillah", "Moed Katan", "Chagigah"]),
    ("nashim", "נשים", "Seder Nashim", ["Yevamot", "Ketubot", "Nedarim", "Nazir", "Sotah", "Gittin", "Kiddushin"]),
    ("nezikin", "נזיקין", "Seder Nezikin", ["Bava Kamma", "Bava Metzia", "Bava Batra", "Sanhedrin", "Makkot",
        "Shevuot", "Eduyot", "Avodah Zarah", "Avot", "Horayot"]),
    ("kodashim", "קדשים", "Seder Kodashim", ["Zevachim", "Menachot", "Chullin", "Bekhorot", "Arakhin", "Temurah",
        "Keritot", "Meilah", "Tamid", "Middot", "Kinnim"]),
    ("tahorot", "טהרות", "Seder Tahorot", ["Kelim", "Oholot", "Negaim", "Parah", "Tahorot", "Mikvaot", "Niddah",
        "Makhshirin", "Zavim", "Tevul Yom", "Yadayim", "Oktzin"]),
]


def folder(name):
    return "Pirkei Avot" if name == "Avot" else "Mishnah " + name


def bart_folder(name):
    if name == "Avot":
        return "Bartenura on Pirkei Avot"
    return "Bartenura on Mishnah " + name.replace("'", "")


def fetch(cache, rel, local):
    path = os.path.join(cache, local)
    if not (os.path.exists(path) and os.path.getsize(path) > 200):
        os.makedirs(os.path.dirname(path), exist_ok=True)
        url = BASE + urllib.parse.quote(rel)
        subprocess.run(["curl", "-fsS", "-m", "90", "--retry", "3", "-o", path, url], check=True)
    with open(path, encoding="utf8") as f:
        return json.load(f)


IMG = re.compile(r'<img src="(data:image/(?:png|jpeg);base64,[A-Za-z0-9+/=]+)"\s*/?>')
TOKEN = re.compile(r"<[^>]*>")


def clean_mishnah(s):
    s = re.sub(r"<br\s*/?>", "\n", s)
    s = TOKEN.sub("", s)                      # page markers etc.
    s = html.unescape(s)
    s = re.sub(r"[ \t]+", " ", s)
    s = re.sub(r" *\n+ *", "\n", s)
    return s.strip()


def clean_comment(s):
    """Keep only <b>, <br> and inline data: images. Everything else is escaped or dropped."""
    out, pos = [], 0
    for m in TOKEN.finditer(s):
        out.append(html.escape(html.unescape(s[pos:m.start()]), quote=False))
        tag = m.group(0)
        low = tag.lower().replace(" ", "")
        if low in ("<b>", "</b>"):
            out.append(low)
        elif low in ("<br>", "<br/>"):
            out.append("<br>")
        else:
            im = IMG.fullmatch(tag)
            if im:
                out.append(f'<img src="{im.group(1)}" alt="">')
        pos = m.end()
    out.append(html.escape(html.unescape(s[pos:]), quote=False))
    return re.sub(r"\s+", " ", "".join(out)).strip()


def main(cache, out):
    os.makedirs(out, exist_ok=True)
    index = {"v": 1, "sedarim": []}
    total = 0
    for sid, she, sfolder, names in SEDARIM:
        seder = {"id": sid, "he": she, "m": []}
        for name in names:
            mid = re.sub(r"[^a-z]", "", name.lower())
            src = fetch(cache, f"{sfolder}/{folder(name)}/Hebrew/Torat Emet 357.json", f"m/{folder(name)}.json")
            assert src.get("license") == "Public Domain", (name, src.get("license"))
            text = [list(p) for p in src["text"]]
            if name == "Bikkurim":
                extra = fetch(cache, f"{sfolder}/{folder(name)}/Hebrew/Version of the Gemara - vocalized.json",
                              "extra/bikkurim_gemara_voc.json")
                assert extra.get("license") == "Public Domain"
                assert len(text) == 3 and len(extra["text"]) == 4
                text.append(extra["text"][3])
            bsrc = fetch(cache, f"Rishonim on Mishnah/Bartenura/{sfolder}/{bart_folder(name)}/Hebrew/On Your Way.json",
                         f"b/{bart_folder(name)}.json")
            assert bsrc.get("license") == "Public Domain", (name, bsrc.get("license"))
            btext = bsrc["text"]
            m, b = [], []
            for pi, perek in enumerate(text):
                mp, bp = [], []
                for mi, mishnah in enumerate(perek):
                    t = clean_mishnah(mishnah)
                    assert t, (name, pi + 1, mi + 1)
                    mp.append(t)
                    comments = []
                    if pi < len(btext) and mi < len(btext[pi]):
                        comments = [c for c in (clean_comment(x) for x in btext[pi][mi]) if c]
                    bp.append(comments)
                m.append(mp)
                b.append(bp)
            he = src["heTitle"].replace("משנה ", "", 1)
            counts = [len(p) for p in m]
            total += sum(counts)
            seder["m"].append({"id": mid, "he": he, "en": name, "c": counts})
            with open(os.path.join(out, mid + ".json"), "w", encoding="utf8") as f:
                json.dump({"id": mid, "m": m, "b": b}, f, ensure_ascii=False, separators=(",", ":"))
        index["sedarim"].append(seder)
    index["total"] = total
    # plain-language explanations live in <out>/explain/<id>.json and are written separately
    counts = {m["id"]: m["c"] for s in index["sedarim"] for m in s["m"]}
    xdir = os.path.join(out, "explain")
    index["x"] = []
    for name in sorted(os.listdir(xdir)) if os.path.isdir(xdir) else []:
        with open(os.path.join(xdir, name), encoding="utf8") as f:
            x = json.load(f)
        assert [len(p) for p in x["e"]] == counts[x["id"]], ("explanation shape", name)
        assert all(isinstance(t, str) and t.strip() and "<" not in t for p in x["e"] for t in p), name
        index["x"].append(x["id"])
    with open(os.path.join(out, "index.json"), "w", encoding="utf8") as f:
        json.dump(index, f, ensure_ascii=False, separators=(",", ":"))
    print("masechtot", sum(len(s["m"]) for s in index["sedarim"]), "mishnayot", total, "explained", index["x"])


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
