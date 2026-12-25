#!/usr/bin/env python3
"""Dựng dữ liệu từ điển thật (10 gói) cho R-Trans từ nguồn mở giấy phép sạch.

Chỉ dùng Python stdlib. Không sửa dữ liệu trong repo: nguồn tải vào
<out>/cache, kết quả JSONL ghi vào <out> (mặc định /tmp/full-data).

  python3 scripts/build_full_data.py [--out data/full] [--refresh]

Mỗi dòng JSONL: {"headword","phonetic","pos","meanings","examples",
"aliases","lang_pair"} — khớp đầu vào của scripts/build_pack.py.

NGUỒN (kiểm chứng giấy phép khi chạy, ghi vào SOURCES.json):
- Wiktionary tiếng Việt qua kaikki.org/wiktextract (CC BY-SA 4.0):
  mục tiếng Anh/Nhật/Trung/Hàn với nghĩa tiếng Việt (phần lớn nhập từ
  FVDP của Hồ Ngọc Đức, GPL — xem ghi chú trong SOURCES.json), mục tiếng
  Việt với bảng dịch sang en/ja/zh/ko.
- Wiktionary tiếng Anh qua kaikki.org (CC BY-SA 4.0): mục tiếng Việt
  gloss tiếng Anh (vi->en); mục tiếng Anh lọc theo headword để lấy IPA
  Received Pronunciation (Anh-Anh) / General American (Anh-Mỹ), dạng
  chính tả colour/color..., và bản dịch tiếng Việt; mục Nhật/Hàn/Trung
  lọc theo headword để lấy kana/romaji/romanization/dạng chữ.
- Wiktionary tiếng Nhật/Hàn/Trung qua kaikki.org (CC BY-SA 4.0): chỉ lấy
  mục có bản dịch tiếng Việt.
- VNEDICT (Paul Denisowski, CC BY 3.0): Việt-Anh.
- CVDICT (Phong Phan, CC BY-SA 4.0; bản dịch Việt của CC-CEDICT, phần
  lớn dịch máy rồi rà soát tay — ghi rõ trong SOURCES.json): Trung-Việt
  kèm giản thể/phồn thể/pinyin. CC-CEDICT (MDBG, CC BY-SA 4.0) tải kèm
  để bổ sung pinyin/dạng chữ còn thiếu.
- KRDICT / 한국어기초사전 (Viện Ngôn ngữ Quốc gia Hàn Quốc,
  CC BY-SA 2.0 KR; không lấy audio/hình ảnh): Hàn-Việt có sẵn bản dịch
  tiếng Việt. Tải qua bản mirror spellcheck-ko/korean-dict-nikl (repo ghi
  rõ nguồn + giấy phép; ngày xuất nằm trong XML).
- JMdict + KANJIDIC2 (EDRDG, CC BY-SA 4.0): CHỈ bổ sung cách đọc
  kana/kanji + từ loại cho mục Nhật đã có nghĩa Việt từ nguồn trên.
  Gloss tiếng Anh của JMdict không dùng làm nghĩa tiếng Việt.

NGUYÊN TẮC: không bịa nghĩa. Nghĩa tiếng Việt luôn lấy từ nguồn thật.
Chiều ngược (vi->zh/ja/ko, một phần vi->en) dựng bằng cách đảo cặp
nghĩa ngắn (<=5 từ) của chiều xuôi + bảng dịch trực tiếp nếu có; cách
làm này ghi rõ trong SOURCES.json. File kaikki quá lớn (English ~534MB
gz) được stream-lọc, cache chỉ giữ bản trích đã lọc (ghi số dòng quét/
giữ), không lưu bản thô khổng lồ.
"""
import argparse
import gzip
import html
import hashlib
import json
import re
import sys
import time
import unicodedata
import urllib.request
import xml.etree.ElementTree as ET
import zipfile
from collections import Counter, defaultdict
from datetime import datetime, timezone
from pathlib import Path

UA = {"User-Agent": "R-Trans-data-build/1.0 (open dictionary data build)"}
PACKS = ["en-GB-vi", "vi-en-GB", "en-US-vi", "vi-en-US", "zh-vi",
         "vi-zh", "ja-vi", "vi-ja", "ko-vi", "vi-ko"]
MAX_MEANINGS, MAX_EXAMPLES, MAX_ALIASES = 10, 2, 10

POS_VI = {
    "noun": "danh từ", "verb": "động từ", "adj": "tính từ",
    "adjective": "tính từ", "adv": "trạng từ", "adverb": "trạng từ",
    "intj": "thán từ", "interjection": "thán từ", "pron": "đại từ",
    "pronoun": "đại từ", "prep": "giới từ", "preposition": "giới từ",
    "conj": "liên từ", "conjunction": "liên từ", "num": "số từ",
    "numeral": "số từ", "particle": "trợ từ", "phrase": "cụm từ",
    "name": "danh từ riêng", "proper noun": "danh từ riêng",
    "proverb": "tục ngữ", "character": "ký tự", "article": "mạo từ",
    "determiner": "từ hạn định", "prefix": "tiền tố", "suffix": "hậu tố",
    "affix": "phụ tố", "infix": "trung tố", "counter": "lượng từ",
    "classifier": "lượng từ", "auxiliary": "trợ động từ",
    "auxiliary verb": "trợ động từ", "modal verb": "động từ khuyết thiếu",
    "romanization": "", "unknown": "", "": "",
}
POS_KO = {
    "명사": "danh từ", "동사": "động từ", "형용사": "tính từ",
    "부사": "trạng từ", "감탄사": "thán từ", "대명사": "đại từ",
    "수사": "số từ", "조사": "trợ từ", "관형사": "định từ",
    "접사": "phụ tố", "접두사": "tiền tố", "접미사": "hậu tố",
    "의존명사": "danh từ phụ thuộc", "보조동사": "trợ động từ",
    "보조형용사": "trợ tính từ", "어미": "đuôi từ", "구": "cụm từ",
    "품사 없음": "", "없음": "",
}


def log(*a):
    print(f"[{datetime.now().strftime('%H:%M:%S')}]", *a, flush=True)


def sha256_of(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def clean(text, cap=300):
    t = " ".join(html.unescape(str(text or "")).split()).strip(" ;,")
    t = re.sub(r"\s+([,.;:!?])", r"\1", t)
    if len(t) > cap:
        t = t[:cap].rsplit(" ", 1)[0].rstrip(" ,;") + "…"
    return t


def dedup(seq, cap=None):
    seen, out = set(), []
    for x in seq:
        x = clean(x) if isinstance(x, str) else x
        if not x:
            continue
        k = x.lower() if isinstance(x, str) else x
        if k in seen:
            continue
        seen.add(k)
        out.append(x)
        if cap and len(out) >= cap:
            break
    return out


class Store:
    """Gộp mục theo (headword không phân biệt hoa/thường, pos)."""

    def __init__(self, lang_pair):
        self.lang_pair = lang_pair
        self.entries = {}
        self._by_head = {}  # headword.lower() -> [entry]; tránh quét O(n^2)

    def add(self, headword, pos="", meanings=(), examples=(), aliases=(),
            phonetic="", phonetic_priority=0, synonyms=(), antonyms=()):
        headword = clean(headword, 90)
        if not headword or "{" in headword or len(headword) > 90:
            return None
        meanings = [clean(m) for m in meanings if clean(m)]
        if not meanings:
            return None
        pos = POS_VI.get(pos, pos) if pos in POS_VI else pos
        key = (headword.lower(), pos)
        e = self.entries.get(key)
        if e is None:
            e = {"headword": headword, "phonetic": "", "pos": pos,
                 "meanings": [], "examples": [], "aliases": [],
                 "synonyms": [], "antonyms": [],
                 "lang_pair": self.lang_pair, "_phon_prio": -1}
            self.entries[key] = e
            self._by_head.setdefault(headword.lower(), []).append(e)
        e["meanings"] = dedup(e["meanings"] + meanings, MAX_MEANINGS)
        e["examples"] = dedup(e["examples"] + [clean(x, 200) for x in examples],
                              MAX_EXAMPLES)
        e["aliases"] = dedup(
            [a for a in e["aliases"] + list(aliases)
             if a and a.lower() != headword.lower()], MAX_ALIASES)
        if synonyms:
            e["synonyms"] = dedup(
                [s for s in e["synonyms"] + list(synonyms)
                 if s and s.lower() != headword.lower()], 12)
        if antonyms:
            e["antonyms"] = dedup(
                [s for s in e["antonyms"] + list(antonyms)
                 if s and s.lower() != headword.lower()], 12)
        if phonetic and phonetic_priority >= e["_phon_prio"]:
            e["phonetic"] = clean(phonetic, 80)
            e["_phon_prio"] = phonetic_priority
        return e

    def get(self, headword, pos=None):
        if pos is not None:
            hit = self.entries.get((headword.lower(), POS_VI.get(pos, pos)))
            if hit is not None:
                return hit
        hits = self._by_head.get(headword.lower())
        return hits[0] if hits else None

    def headwords(self):
        return {e["headword"] for e in self.entries.values()}

    def __len__(self):
        return len(self.entries)

    def write(self, path: Path):
        rows = sorted(self.entries.values(),
                      key=lambda e: (e["headword"].lower(), e["pos"]))
        with path.open("w", encoding="utf-8") as f:
            for e in rows:
                obj = {k: e[k] for k in ("headword", "phonetic", "pos",
                                         "meanings", "examples", "aliases",
                                         "lang_pair")}
                if e.get("synonyms"):
                    obj["synonyms"] = e["synonyms"]
                if e.get("antonyms"):
                    obj["antonyms"] = e["antonyms"]
                f.write(json.dumps(obj, ensure_ascii=False) + "\n")
        return len(rows), path.stat().st_size


# ---------------------------------------------------------------- tải nguồn
class Fetcher:
    def __init__(self, cache: Path, refresh=False):
        self.cache = cache
        self.cache.mkdir(parents=True, exist_ok=True)
        self.refresh = refresh
        self.sources = []

    def _open(self, url):
        req = urllib.request.Request(url, headers=UA)
        return urllib.request.urlopen(req, timeout=120)

    def download(self, sid, name, url, filename, license_, license_url,
                 used_for, note="", gzip_cache=False):
        path = self.cache / filename
        meta = {"id": sid, "name": name, "url": url, "license": license_,
                "license_url": license_url, "used_for": used_for,
                "note": note}
        if path.exists() and not self.refresh and path.stat().st_size > 0:
            meta.update(cache_file=filename, bytes=path.stat().st_size,
                        sha256=sha256_of(path), from_cache=True)
            log(f"cache: {filename} ({path.stat().st_size/1e6:.1f} MB)")
        else:
            log(f"tải: {url}")
            tmp = path.with_suffix(path.suffix + ".part")
            with self._open(url) as r:
                meta["http_last_modified"] = r.headers.get("Last-Modified")
                meta["final_url"] = r.geturl()
                if gzip_cache:
                    with gzip.open(tmp, "wb", compresslevel=6) as out:
                        while chunk := r.read(1 << 20):
                            out.write(chunk)
                else:
                    with tmp.open("wb") as out:
                        while chunk := r.read(1 << 20):
                            out.write(chunk)
            tmp.replace(path)
            meta.update(cache_file=filename, bytes=path.stat().st_size,
                        sha256=sha256_of(path), from_cache=False)
            log(f"  -> {filename} ({path.stat().st_size/1e6:.1f} MB)")
        self.sources.append(meta)
        return path, meta

    def fetch_text(self, url, cap=300_000):
        try:
            with self._open(url) as r:
                return r.read(cap).decode("utf-8", "ignore")
        except Exception as e:  # kiểm chứng giấy phép: lỗi thì ghi, không dừng
            log(f"  (không tải được {url}: {e})")
            return ""


WORD_RE = re.compile(rb'"word":\s*"((?:[^"\\]|\\.)*)"')


def stream_filter_kaikki(fetcher, sid, name, url, cache_name, license_,
                         license_url, used_for, word_set=None,
                         trans_codes=(), lang_codes=None, note="",
                         keep_senses="full"):
    """Stream file kaikki lớn, cache chỉ dòng khớp (đã rút gọn trường).

    Khớp khi: headword thuộc word_set, hoặc có bản dịch sang trans_codes.
    keep_senses: "full" | "examples" | "none" — bỏ gloss không cần để
    cache nhẹ. Bản dịch chỉ giữ trans_codes, sounds/forms rút gọn.
    """
    key_src = ("\n".join(sorted(word_set or [])) + keep_senses).encode()
    key = hashlib.sha1(key_src).hexdigest()[:8]
    filename = f"{cache_name}-v4-{key}.jsonl.gz"
    path = fetcher.cache / filename
    meta = {"id": sid, "name": name, "url": url, "license": license_,
            "license_url": license_url, "used_for": used_for, "note": note}
    if path.exists() and not fetcher.refresh and path.stat().st_size > 0:
        meta.update(cache_file=filename, bytes=path.stat().st_size,
                    sha256=sha256_of(path), from_cache=True)
        fetcher.sources.append(meta)
        log(f"cache (đã lọc): {filename} ({path.stat().st_size/1e6:.1f} MB)")
        return path, meta
    needles = [f'"code": "{c}"'.encode() for c in trans_codes] + \
              [f'"lang_code": "{c}"'.encode() for c in trans_codes]
    lowered = {w.lower() for w in (word_set or set())}
    scanned = kept = 0
    log(f"stream-lọc: {url} (word_set={len(lowered)}, trans={trans_codes})")
    t0 = time.time()
    tmp = path.with_suffix(".part")
    with fetcher._open(url) as r:
        meta["http_last_modified"] = r.headers.get("Last-Modified")
        meta["final_url"] = r.geturl()
        gz_in = gzip.GzipFile(fileobj=r)
        with gzip.open(tmp, "wt", encoding="utf-8", compresslevel=6) as out:
            for line in gz_in:
                scanned += 1
                hit = any(n in line for n in needles)
                if not hit and lowered:
                    m = WORD_RE.search(line)
                    if m:
                        try:
                            w = json.loads(b'"' + m.group(1) + b'"')
                        except Exception:
                            w = ""
                        hit = w.lower() in lowered
                if not hit:
                    continue
                try:
                    o = json.loads(line)
                except Exception:
                    continue
                if lang_codes and o.get("lang_code") not in lang_codes:
                    continue
                slim = {k: o[k] for k in ("word", "lang_code", "pos",
                                          "synonyms", "antonyms")
                        if k in o}
                if keep_senses != "none" and o.get("senses"):
                    senses = []
                    for s in o["senses"]:
                        item = {}
                        if keep_senses == "full" and s.get("glosses"):
                            item["glosses"] = [g for g in s["glosses"]
                                               if "spelling of" in g]
                            if not item["glosses"]:
                                del item["glosses"]
                        has_vi = any((tr.get("code") or tr.get("lang_code"))
                                     == "vi"
                                     for tr in o.get("translations", []) or [])
                        if s.get("examples") and (keep_senses != "full"
                                                  or has_vi):
                            item["examples"] = [
                                {k: ex[k] for k in ("text", "translation")
                                 if k in ex} for ex in s["examples"][:2]]
                        for rel_key in ("synonyms", "antonyms"):
                            if s.get(rel_key):
                                item[rel_key] = [
                                    {"word": x.get("word")} if isinstance(x, dict) else x
                                    for x in s[rel_key][:12]
                                ]
                        if item:
                            senses.append(item)
                    if senses:
                        slim["senses"] = senses
                if o.get("sounds"):
                    slim["sounds"] = [
                        {k: s[k] for k in ("ipa", "tags") if k in s}
                        for s in o["sounds"] if s.get("ipa")]
                if o.get("forms"):
                    slim["forms"] = [
                        {k: f[k] for k in ("form", "tags", "roman")
                         if k in f} for f in o["forms"] if f.get("form")]
                if o.get("translations"):
                    slim["translations"] = [
                        {k: t[k] for k in ("word", "code", "lang_code",
                                           "roman", "sense") if k in t}
                        for t in o["translations"]
                        if not trans_codes or (t.get("code")
                                               or t.get("lang_code"))
                        in trans_codes]
                out.write(json.dumps(slim, ensure_ascii=False) + "\n")
                kept += 1
    tmp.replace(path)
    meta.update(cache_file=filename, bytes=path.stat().st_size,
                sha256=sha256_of(path), from_cache=False,
                scanned_lines=scanned, kept_lines=kept,
                note=(note + " File gốc stream-lọc, cache chỉ giữ bản trích "
                      "khớp điều kiện (đã rút gọn trường).").strip())
    fetcher.sources.append(meta)
    log(f"  -> quét {scanned} dòng, giữ {kept}, "
        f"{path.stat().st_size/1e6:.1f} MB, {time.time()-t0:.0f}s")
    return path, meta


def iter_jsonl_gz(path):
    with gzip.open(path, "rt", encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if line:
                yield json.loads(line)


# ------------------------------------------------- phiên âm / chuyển tự
TONE_MARKS = {"a": "āáǎàa", "e": "ēéěèe", "i": "īíǐìi",
              "o": "ōóǒòo", "u": "ūúǔùu", "ü": "ǖǘǚǜü"}


def pinyin_tone_marks(pinyin_num):
    out = []
    for syl in pinyin_num.split():
        m = re.match(r"^([a-züv:]+?)([1-5])?$", syl.lower())
        if not m:
            out.append(syl)
            continue
        body, tone = m.group(1).replace("u:", "ü").replace("v", "ü"), \
            int(m.group(2) or 5)
        for vowel in ("a", "e", "ou"):
            if vowel in body:
                i = body.index(vowel[0])
                body = body[:i] + TONE_MARKS[vowel[0]][tone - 1] + body[i+1:]
                break
        else:
            for i in range(len(body) - 1, -1, -1):
                if body[i] in TONE_MARKS:
                    body = body[:i] + TONE_MARKS[body[i]][tone - 1] + body[i+1:]
                    break
        out.append(body)
    return " ".join(out)


KANA_ROMAJI = {}
_pairs = """あ a い i う u え e お o か ka き ki く ku け ke こ ko さ sa し shi
す su せ se そ so た ta ち chi つ tsu て te と to な na に ni ぬ nu ね ne の no
は ha ひ hi ふ fu へ he ほ ho ま ma み mi む mu め me も mo や ya ゆ yu よ yo
ら ra り ri る ru れ re ろ ro わ wa を wo ん n が ga ぎ gi ぐ gu げ ge ご go
ざ za じ ji ず zu ぜ ze ぞ zo だ da ぢ ji づ zu で de ど do ば ba び bi ぶ bu
べ be ぼ bo ぱ pa ぴ pi ぷ pu ぺ pe ぽ po ぁ a ぃ i ぅ u ぇ e ぉ o""".split()
for _i in range(0, len(_pairs), 2):
    _k, _r = _pairs[_i], _pairs[_i + 1]
    KANA_ROMAJI[_k] = _r
    KANA_ROMAJI[chr(ord(_k) + 0x60)] = _r  # katakana tương ứng
_COMBO = {"きゃ": "kya", "きゅ": "kyu", "きょ": "kyo", "しゃ": "sha",
          "しゅ": "shu", "しょ": "sho", "ちゃ": "cha", "ちゅ": "chu",
          "ちょ": "cho", "にゃ": "nya", "にゅ": "nyu", "にょ": "nyo",
          "ひゃ": "hya", "ひゅ": "hyu", "ひょ": "hyo", "みゃ": "mya",
          "みゅ": "myu", "みょ": "myo", "りゃ": "rya", "りゅ": "ryu",
          "りょ": "ryo", "ぎゃ": "gya", "ぎゅ": "gyu", "ぎょ": "gyo",
          "じゃ": "ja", "じゅ": "ju", "じょ": "jo", "ぢゃ": "ja",
          "ぢゅ": "ju", "ぢょ": "jo", "びゃ": "bya", "びゅ": "byu",
          "びょ": "byo", "ぴゃ": "pya", "ぴゅ": "pyu", "ぴょ": "pyo",
          "ふぁ": "fa", "ふぃ": "fi", "ふぇ": "fe", "ふぉ": "fo",
          "うぃ": "wi", "うぇ": "we", "ゔぁ": "va"}
for _k, _r in _COMBO.items():
    KANA_ROMAJI[_k] = _r
    KANA_ROMAJI["".join(chr(ord(c) + 0x60) for c in _k)] = _r


def kana_to_romaji(kana):
    if not kana or not re.search(r"[ぁ-ヶ]", kana):
        return ""
    out, i = [], 0
    while i < len(kana):
        two = kana[i:i+2]
        if two in KANA_ROMAJI:
            out.append(KANA_ROMAJI[two]); i += 2; continue
        c = kana[i]
        if c in "っッ":
            nxt = KANA_ROMAJI.get(kana[i+1:i+3]) or KANA_ROMAJI.get(kana[i+1:i+2], "")
            if nxt:
                out.append("t" if nxt.startswith("ch") else nxt[0])
            i += 1; continue
        if c == "ー":
            if out and out[-1]:
                out.append(out[-1][-1])
            i += 1; continue
        out.append(KANA_ROMAJI.get(c, c if c.isascii() else ""))
        i += 1
    r = "".join(out)
    r = r.replace("ou", "ō").replace("uu", "ū")
    return r if re.fullmatch(r"[a-zā-ū' -]+", r) else ""


_RR_INIT = ["g", "kk", "n", "d", "tt", "r", "m", "b", "pp", "s", "ss", "",
            "j", "jj", "ch", "k", "t", "p", "h"]
_RR_MED = ["a", "ae", "ya", "yae", "eo", "e", "yeo", "ye", "o", "wa",
           "wae", "oe", "yo", "u", "wo", "we", "wi", "yu", "eu", "ui", "i"]
_RR_FIN = ["", "k", "k", "ks", "n", "nj", "nh", "t", "l", "lk", "lm",
           "lb", "ls", "lt", "lp", "lh", "m", "p", "ps", "t", "t", "ng",
           "t", "t", "k", "t", "p", "t"]


def hangul_to_rr(word):
    """Romanization Revised Romanization cơ bản (không xử lý biến âm nối)."""
    out = []
    for c in word:
        code = ord(c) - 0xAC00
        if 0 <= code < 11172:
            out.append(_RR_INIT[code // 588] + _RR_MED[(code % 588) // 28]
                       + _RR_FIN[code % 28])
        elif c.isspace():
            out.append(" ")
        else:
            return ""
    return "".join(out).strip()


def plain_latin(s):
    s = unicodedata.normalize("NFD", s)
    return "".join(c for c in s if not unicodedata.combining(c))


# ------------------------------------------------------------- parse nguồn
def glosses_of(entry):
    out = []
    for s in entry.get("senses", []) or []:
        for g in s.get("glosses", []) or []:
            g = clean(g).rstrip(".")
            if g and not g.lower().startswith(("xem ", "như ", "see ")):
                out.append(g)
    return out


def examples_of(entry):
    out = []
    for s in entry.get("senses", []) or []:
        for ex in s.get("examples", []) or []:
            text = clean(ex.get("text", ""), 160)
            tr = clean(ex.get("translation", ""), 160)
            if text:
                out.append(f"{text} — {tr}" if tr else text)
    return out


def relations_of(entry, key):
    out = []
    for item in entry.get(key, []) or []:
        w = clean(item.get("word") if isinstance(item, dict) else item, 60)
        if w:
            out.append(w)
    for s in entry.get("senses", []) or []:
        for item in s.get(key, []) or []:
            w = clean(item.get("word") if isinstance(item, dict) else item, 60)
            if w:
                out.append(w)
    return dedup(out, 12)


def ipa_of(entry, prefer_tags=()):
    sounds = [s for s in entry.get("sounds", []) or [] if s.get("ipa")]
    for want in prefer_tags:
        for s in sounds:
            if any(want.lower() in t.lower() for t in s.get("tags", [])):
                return s["ipa"]
    for s in sounds:
        if not s.get("tags"):
            return s["ipa"]
    return sounds[0]["ipa"] if sounds else ""


def forms_of(entry, skip_tags=("obsolete", "archaic", "romanization")):
    out = []
    for f in entry.get("forms", []) or []:
        tags = [t.lower() for t in f.get("tags", [])]
        if any(t in skip_tags for t in tags):
            continue
        if f.get("form") and f["form"].lower() != "usage notes":
            out.append(f["form"])
    return out


CEDICT_RE = re.compile(r"^(\S+)\s+(\S+)\s+\[([^\]]+)\]\s+/(.*)/\s*$")


def parse_cedict_like(path, store=None):
    """CVDICT/CC-CEDICT: phồn giản [pinyin] /nghĩa/.../ ; trả map giản->(phồn,pinyin)."""
    index = {}
    opener = gzip.open if str(path).endswith(".gz") else open
    with opener(path, "rt", encoding="utf-8", errors="ignore") as f:
        for line in f:
            if line.startswith("#"):
                continue
            m = CEDICT_RE.match(line.strip())
            if not m:
                continue
            trad, simp, pinyin, senses = m.groups()
            index.setdefault(simp, (trad, pinyin))
            if store is None:
                continue
            meanings = [clean(s).rstrip(".") for s in senses.split("/")
                        if clean(s) and not s.strip().startswith("CL:")]
            if not meanings:
                continue
            aliases = [trad] if trad != simp else []
            plain = re.sub(r"[1-5]", "", pinyin).replace("u:", "ü")
            aliases += [plain, plain.replace(" ", ""), pinyin]
            store.add(simp, "", meanings, aliases=aliases,
                      phonetic=pinyin_tone_marks(pinyin), phonetic_priority=2)
    return index


def parse_vnedict(zip_path, store):
    n = 0
    with zipfile.ZipFile(zip_path) as z:
        name = [x for x in z.namelist() if x.lower().endswith(".txt")][0]
        text = z.read(name).decode("utf-8", "ignore")
    for line in text.splitlines():
        line = line.strip()
        if not line or line.startswith("#") or " : " not in line:
            continue
        head, gloss = line.split(" : ", 1)
        meanings = [clean(g) for g in gloss.split(";") if clean(g)]
        if store.add(head, "", meanings):
            n += 1
    return n


def extract_krdict(fetcher):
    """Stream 11 file XML KRDICT (mirror), cache bản trích nghĩa Việt."""
    filename = "krdict-vi-extract-v2.jsonl.gz"
    path = fetcher.cache / filename
    meta = {"id": "krdict",
            "name": "KRDICT 한국어기초사전 (Basic Korean Dictionary), "
                    "National Institute of Korean Language — mirror "
                    "spellcheck-ko/korean-dict-nikl",
            "url": "https://krdict.korean.go.kr/ (bản mirror: "
                   "https://github.com/spellcheck-ko/korean-dict-nikl)",
            "license": "CC BY-SA 2.0 KR",
            "license_url": "https://creativecommons.org/licenses/by-sa/2.0/kr/",
            "used_for": ["ko-vi", "vi-ko"],
            "note": "Chỉ lấy text (lemma/nghĩa Việt/ví dụ Hàn); không lấy "
                    "audio/hình ảnh (giấy phép riêng). Cache là bản trích "
                    "nghĩa Việt từ 11 file XML gốc."}
    if path.exists() and not fetcher.refresh and path.stat().st_size > 0:
        meta.update(cache_file=filename, bytes=path.stat().st_size,
                    sha256=sha256_of(path), from_cache=True)
        fetcher.sources.append(meta)
        log(f"cache (đã trích): {filename}")
        return path
    creation = ""
    kept = 0
    tmp = path.with_suffix(".part")
    with gzip.open(tmp, "wt", encoding="utf-8", compresslevel=6) as out:
        for i in range(1, 12):
            url = ("https://raw.githubusercontent.com/spellcheck-ko/"
                   f"korean-dict-nikl/master/krdict/{i:03d}.xml")
            log(f"stream KRDICT {i:03d}.xml")
            with fetcher._open(url) as r:
                # XML gốc có vài ký tự điều khiển / & trần không hợp lệ:
                # làm sạch theo chunk rồi mới đưa vào parser.
                parser = ET.XMLPullParser(events=("end",))

                def cleaned_events():
                    buf = b""
                    while True:
                        chunk = r.read(1 << 20)
                        if not chunk:
                            break
                        buf += chunk
                        cut = buf.rfind(b"\n")
                        if cut < 0:
                            continue
                        part, buf = buf[:cut + 1], buf[cut + 1:]
                        text = part.decode("utf-8", "ignore")
                        text = re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f]", "", text)
                        text = re.sub(
                            r"&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);)",
                            "&amp;", text)
                        parser.feed(text.encode("utf-8"))
                        yield from parser.read_events()
                    if buf:
                        parser.feed(buf)
                    parser.close()
                    yield from parser.read_events()

                for _event, elem in cleaned_events():
                    if elem.tag == "feat" and elem.get("att") == "creationDate":
                        creation = elem.get("val", "")
                    if elem.tag != "LexicalEntry":
                        continue
                    lemma = pos = pron = ""
                    senses = []
                    word_forms = []
                    for child in elem:
                        if child.tag == "feat" and child.get("att") == "partOfSpeech":
                            pos = child.get("val", "")
                        elif child.tag == "Lemma":
                            for f in child:
                                if f.get("att") == "writtenForm":
                                    lemma = f.get("val", "")
                        elif child.tag == "WordForm":
                            wf_type = wf_form = ""
                            for f in child:
                                if f.get("att") == "pronunciation":
                                    pron = f.get("val", "")
                                elif f.get("att") == "type":
                                    wf_type = f.get("val", "")
                                elif f.get("att") == "writtenForm":
                                    wf_form = f.get("val", "")
                            if wf_form and wf_type != "발음":
                                word_forms.append(wf_form)
                        elif child.tag == "Sense":
                            vi_lemma = vi_def = example = ""
                            for sc in child:
                                if sc.tag == "SenseExample" and not example:
                                    for f in sc:
                                        if f.get("att") == "example":
                                            example = f.get("val", "")
                                elif sc.tag == "Equivalent":
                                    lang = lem = dfn = ""
                                    for f in sc:
                                        if f.get("att") == "language":
                                            lang = f.get("val", "")
                                        elif f.get("att") == "lemma":
                                            lem = f.get("val", "")
                                        elif f.get("att") == "definition":
                                            dfn = f.get("val", "")
                                    if lang == "베트남어":
                                        vi_lemma, vi_def = lem, dfn
                            if vi_lemma or vi_def:
                                senses.append({"vi_lemma": clean(vi_lemma),
                                               "vi_def": clean(vi_def, 220),
                                               "example": clean(example, 140)})
                    if lemma and senses:
                        out.write(json.dumps(
                            {"word": lemma, "pos_ko": pos, "pron": pron,
                             "forms": dedup(word_forms, 10),
                             "senses": senses}, ensure_ascii=False) + "\n")
                        kept += 1
                    elem.clear()
    tmp.replace(path)
    meta.update(cache_file=filename, bytes=path.stat().st_size,
                sha256=sha256_of(path), from_cache=False, kept_lines=kept,
                version_or_date=f"XML creationDate {creation}" if creation else "")
    fetcher.sources.append(meta)
    log(f"  -> KRDICT trích {kept} mục, creationDate={creation}")
    return path


def parse_jmdict(path):
    """Map headword -> {readings, kanji, pos}. Không lấy gloss làm nghĩa Việt."""
    index = {}
    with gzip.open(path, "rb") as f:
        for _event, elem in ET.iterparse(f, events=("end",)):
            if elem.tag != "entry":
                continue
            kanji = [k.text for k in elem.findall("./k_ele/keb") if k.text]
            readings = [r.text for r in elem.findall("./r_ele/reb") if r.text]
            pos = [p.text for p in elem.findall("./sense/pos") if p.text]
            for head in kanji + readings:
                slot = index.setdefault(head, {"readings": [], "kanji": [],
                                               "pos": []})
                slot["readings"] = dedup(slot["readings"] + readings, 4)
                slot["kanji"] = dedup(slot["kanji"] + kanji, 4)
                slot["pos"] = dedup(slot["pos"] + pos, 3)
            elem.clear()
    return index


def parse_kanjidic(path):
    index = {}
    with gzip.open(path, "rb") as f:
        for _event, elem in ET.iterparse(f, events=("end",)):
            if elem.tag != "character":
                continue
            literal = elem.findtext("./literal") or ""
            readings = []
            for r in elem.findall("./reading_meaning/rmgroup/reading"):
                if r.get("r_type") in ("ja_on", "ja_kun") and r.text:
                    readings.append(r.text.split(".")[0].replace("-", ""))
            if literal and readings:
                index[literal] = dedup(readings, 6)
            elem.clear()
    return index


# ------------------------------------------------------------------- đảo cặp
def short_candidates(meanings, max_words=4, max_len=40):
    out = []
    for m in meanings:
        for part in re.split(r"[;/]", m):
            for sub in part.split(","):
                cand = clean(re.sub(r"^\([^)]*\)\s*", "", sub)).rstrip(".")
                cand = re.sub(r"\s*\([^)]*\)\s*$", "", cand).strip()
                if (cand and len(cand) <= max_len
                        and len(cand.split()) <= max_words
                        and not re.search(r"[0-9<>{}\[\]=+*()]", cand)
                        and cand.lower() not in ("xem", "như")):
                    out.append(cand)
    return dedup(out)


def invert(source: Store, target: Store, meaning_of=None):
    n = 0
    for e in list(source.entries.values()):
        for cand in short_candidates(e["meanings"]):
            meaning = meaning_of(e) if meaning_of else e["headword"]
            if target.add(cand, e["pos"], [meaning]):
                n += 1
    return n


# ---------------------------------------------------------------------- main
def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--out", default="data/full",
                    help="thư mục xuất JSONL + SOURCES.json + cache/ "
                         "(mặc định data/full trong repo, đã gitignore)")
    ap.add_argument("--refresh", action="store_true",
                    help="tải lại nguồn thay vì dùng cache")
    args = ap.parse_args()
    t_start = time.time()
    out_dir = Path(args.out)
    out_dir.mkdir(parents=True, exist_ok=True)
    fetcher = Fetcher(out_dir / "cache", refresh=args.refresh)
    stats = {}

    # --- kiểm chứng giấy phép + ngày dump (ghi vào SOURCES.json) ---
    licence_checks = {}
    for key, url, needle in [
        ("wiktionary", "https://en.wiktionary.org/wiki/Wiktionary:Copyrights",
         "Attribution-ShareAlike"),
        ("vnedict", "http://www.denisowski.org/Vietnamese/vnedict_readme.htm",
         "Creative Commons Attribution 3.0"),
        ("cvdict", "https://raw.githubusercontent.com/ph0ngp/CVDICT/main/README.md",
         "Attribution-ShareAlike 4.0"),
        ("krdict_mirror",
         "https://raw.githubusercontent.com/spellcheck-ko/korean-dict-nikl/master/README.md",
         "CC-BY-SA 2.0"),
        ("edrdg", "https://www.edrdg.org/edrdg/licence.html",
         "Attribution-ShareAlike Licence (V4.0)"),
    ]:
        text = fetcher.fetch_text(url)
        licence_checks[key] = {"url": url, "keyword_found": needle in text,
                               "checked_at": datetime.now(timezone.utc).isoformat()}
        log(f"giấy phép {key}: {'thấy' if needle in text else 'KHÔNG thấy'} "
            f"'{needle}' tại {url}")
    dump_dates = {}
    for ed, url in [("enwiktionary", "https://kaikki.org/dictionary/rawdata.html"),
                    ("viwiktionary", "https://kaikki.org/viwiktionary/rawdata.html"),
                    ("zhwiktionary", "https://kaikki.org/zhwiktionary/rawdata.html"),
                    ("jawiktionary", "https://kaikki.org/jawiktionary/rawdata.html"),
                    ("kowiktionary", "https://kaikki.org/kowiktionary/rawdata.html")]:
        text = fetcher.fetch_text(url)
        m = re.search(r"extracted on\s*([0-9-]+).*?dump\s*dated\s*([0-9-]+)",
                      text, re.S)
        if m:
            dump_dates[ed] = f"dump {m.group(2)}, trích {m.group(1)} (kaikki.org)"
    log(f"ngày dump: {dump_dates}")

    CC_SA = ("CC BY-SA 4.0 (Wiktionary)",
             "https://creativecommons.org/licenses/by-sa/4.0/")
    # --- tải nguồn nhỏ/vừa, giữ nguyên trong cache ---
    vi_extract, m = fetcher.download(
        "viwiktionary", "Wiktionary tiếng Việt qua kaikki.org/wiktextract",
        "https://kaikki.org/dictionary/downloads/vi/vi-extract.jsonl.gz",
        "viwiktionary-extract.jsonl.gz", CC_SA[0], CC_SA[1],
        ["en-GB-vi", "en-US-vi", "ja-vi", "zh-vi", "ko-vi",
         "vi-en-GB", "vi-en-US", "vi-ja", "vi-zh", "vi-ko"],
        note="Mục Anh/Nhật/Trung/Hàn gloss tiếng Việt (phần lớn nhập từ "
             "FVDP của Hồ Ngọc Đức — dữ liệu FVDP gốc GPL v2+, bản nhập "
             "vào Wiktionary phát hành CC BY-SA) + bảng dịch của mục "
             "tiếng Việt.")
    m["version_or_date"] = dump_dates.get("viwiktionary", "")
    enwikt_vi, m = fetcher.download(
        "enwikt-vietnamese", "Wiktionary tiếng Anh, mục tiếng Việt (kaikki.org)",
        "https://kaikki.org/dictionary/Vietnamese/kaikki.org-dictionary-Vietnamese.jsonl.gz",
        "enwikt-vietnamese.jsonl.gz", CC_SA[0], CC_SA[1],
        ["vi-en-GB", "vi-en-US"], note="Headword tiếng Việt, gloss tiếng Anh.")
    m["version_or_date"] = dump_dates.get("enwiktionary", "")
    vnedict_zip, m = fetcher.download(
        "vnedict", "VNEDICT (Paul Denisowski)",
        "http://www.denisowski.org/Vietnamese/vnedict.zip",
        "vnedict.zip", "CC BY 3.0",
        "https://creativecommons.org/licenses/by/3.0/",
        ["vi-en-GB", "vi-en-US"],
        note="Việt-Anh, tiếng Anh Mỹ; bản GB chuyển chính tả theo cặp "
             "biến thể Wiktionary.")
    m["version_or_date"] = "15 February 2019, 55,483 entries (trang chủ dự án)"
    cvdict_path, m = fetcher.download(
        "cvdict", "CVDICT (Phong Phan) — bản dịch Việt của CC-CEDICT",
        "https://raw.githubusercontent.com/ph0ngp/CVDICT/main/CVDICT.u8",
        "CVDICT.u8.gz", "CC BY-SA 4.0",
        "https://creativecommons.org/licenses/by-sa/4.0/",
        ["zh-vi", "vi-zh"],
        note="README của dự án: phần lớn nghĩa dịch bằng ChatGPT-4o "
             "fine-tune rồi rà soát/sửa tay; có thể còn lỗi dịch. "
             "Cache nén gzip từ file gốc CVDICT.u8.",
        gzip_cache=True)
    cedict_path, m = fetcher.download(
        "cc-cedict", "CC-CEDICT (MDBG)",
        "https://www.mdbg.net/chinese/export/cedict/cedict_1_0_ts_utf-8_mdbg.txt.gz",
        "cedict_1_0_ts_utf-8_mdbg.txt.gz", "CC BY-SA 4.0",
        "https://creativecommons.org/licenses/by-sa/4.0/",
        ["zh-vi"], note="Chỉ bổ sung phồn thể/pinyin còn thiếu; gloss "
                        "tiếng Anh không dùng làm nghĩa Việt.")
    jmdict_path, m = fetcher.download(
        "jmdict", "JMdict (EDRDG)",
        "https://www.edrdg.org/pub/Nihongo/JMdict_e.gz",
        "JMdict_e.gz", "CC BY-SA 4.0 (EDRDG licence)",
        "https://www.edrdg.org/edrdg/licence.html",
        ["ja-vi", "vi-ja"],
        note="Chỉ bổ sung kana/kanji/từ loại; gloss tiếng Anh không dùng "
             "làm nghĩa Việt.")
    kanjidic_path, m = fetcher.download(
        "kanjidic2", "KANJIDIC2 (EDRDG)",
        "https://www.edrdg.org/pub/Nihongo/kanjidic2.xml.gz",
        "kanjidic2.xml.gz", "CC BY-SA 4.0 (EDRDG licence)",
        "https://www.edrdg.org/edrdg/licence.html",
        ["ja-vi"], note="Chỉ bổ sung cách đọc on/kun cho mục một kanji.")
    krdict_extract = extract_krdict(fetcher)

    # --- dựng store cơ sở ---
    en_vi = Store("en-vi")          # tách GB/US ở bước sau
    ja_vi, zh_vi, ko_vi = Store("ja-vi"), Store("zh-vi"), Store("ko-vi")
    vi_en = Store("vi-en")
    vi_ja, vi_zh, vi_ko = Store("vi-ja"), Store("vi-zh"), Store("vi-ko")
    direct = {"en": vi_en, "ja": vi_ja, "zh": vi_zh, "cmn": vi_zh, "ko": vi_ko}
    counts = Counter()
    for o in iter_jsonl_gz(vi_extract):
        lc, word, pos = o.get("lang_code"), o.get("word", ""), o.get("pos", "")
        gloss = glosses_of(o)
        syns = relations_of(o, "synonyms")
        ants = relations_of(o, "antonyms")
        if lc == "en" and gloss:
            en_vi.add(word, pos, gloss, examples_of(o),
                      aliases=forms_of(o), phonetic=ipa_of(o),
                      phonetic_priority=1, synonyms=syns, antonyms=ants)
            counts["viwikt_en"] += 1
        elif lc == "ja" and gloss:
            ja_vi.add(word, pos, gloss, examples_of(o),
                      aliases=forms_of(o), phonetic=ipa_of(o),
                      phonetic_priority=1, synonyms=syns, antonyms=ants)
            counts["viwikt_ja"] += 1
        elif lc in ("zh", "cmn") and gloss:
            zh_vi.add(word, pos, gloss, examples_of(o),
                      aliases=forms_of(o), phonetic=ipa_of(o),
                      phonetic_priority=1, synonyms=syns, antonyms=ants)
            counts["viwikt_zh"] += 1
        elif lc == "ko" and gloss:
            ko_vi.add(word, pos, gloss, examples_of(o),
                      aliases=forms_of(o), phonetic=ipa_of(o),
                      phonetic_priority=1, synonyms=syns, antonyms=ants)
            counts["viwikt_ko"] += 1
        elif lc == "vi":
            for tr in o.get("translations", []) or []:
                store = direct.get(tr.get("lang_code"))
                tw = clean((tr.get("word") or "").split(" /")[0], 60)
                if store is None or not tw:
                    continue
                roman = clean(tr.get("roman", ""), 60)
                meaning = f"{tw} ({roman})" if roman and roman not in tw \
                    and tr.get("lang_code") in ("ja", "ko", "zh", "cmn") else tw
                if store.add(word, pos, [meaning], synonyms=syns, antonyms=ants):
                    counts[f"viwikt_vi_trans_{tr.get('lang_code')}"] += 1
    log(f"viwiktionary: {dict(counts)} | en-vi={len(en_vi)} ja-vi={len(ja_vi)} "
        f"zh-vi={len(zh_vi)} ko-vi={len(ko_vi)} vi-en={len(vi_en)} "
        f"vi-ja={len(vi_ja)} vi-zh={len(vi_zh)} vi-ko={len(vi_ko)}")

    n = 0
    for o in iter_jsonl_gz(enwikt_vi):
        if o.get("pos") in ("character", "romanization", "combining_form"):
            continue
        meanings = []
        for g in glosses_of(o):
            meanings += [clean(x) for x in g.split(";") if clean(x)]
        if meanings and vi_en.add(o.get("word", ""), o.get("pos", ""),
                                  meanings, examples_of(o),
                                  synonyms=relations_of(o, "synonyms"),
                                  antonyms=relations_of(o, "antonyms")):
            n += 1
    counts["enwikt_vi_gloss"] = n
    counts["vnedict"] = parse_vnedict(vnedict_zip, vi_en)
    log(f"vi-en trực tiếp: enwikt={n}, VNEDICT={counts['vnedict']}, "
        f"tổng store={len(vi_en)}")

    parse_cedict_like(cvdict_path, zh_vi)
    cedict_index = parse_cedict_like(cedict_path)
    log(f"zh-vi sau CVDICT: {len(zh_vi)}")

    n = 0
    for o in iter_jsonl_gz(krdict_extract):
        meanings, examples = [], []
        for i, s in enumerate(o["senses"]):
            meanings += [clean(x) for x in s["vi_lemma"].split(",") if clean(x)]
            if s["vi_def"] and (i == 0 or not s["vi_lemma"]):
                meanings.append(s["vi_def"].rstrip("."))
            if s["example"]:
                examples.append(s["example"])
        aliases = list(o.get("forms", []))
        rr = hangul_to_rr(o["word"])
        if rr:
            aliases.append(rr)
        if ko_vi.add(o["word"], POS_KO.get(o["pos_ko"], ""), meanings,
                     examples, aliases=aliases,
                     phonetic=f"[{o['pron']}]" if o["pron"] else "",
                     phonetic_priority=2):
            n += 1
    counts["krdict"] = n
    log(f"ko-vi sau KRDICT: {len(ko_vi)} (KRDICT đóng góp {n} lần add)")

    # --- stream-lọc file kaikki lớn theo headword + bản dịch Việt ---
    en_path, m = stream_filter_kaikki(
        fetcher, "enwikt-english",
        "Wiktionary tiếng Anh, mục tiếng Anh (kaikki.org)",
        "https://kaikki.org/dictionary/English/kaikki.org-dictionary-English.jsonl.gz",
        "enwikt-english-filtered", CC_SA[0], CC_SA[1],
        ["en-GB-vi", "en-US-vi"],
        word_set=en_vi.headwords(), trans_codes=("vi",),
        note="Lấy IPA RP/GA, dạng chính tả GB/US, dạng biến hình (alias) "
             "và bản dịch tiếng Việt.")
    m["version_or_date"] = dump_dates.get("enwiktionary", "")
    ja_path, m = stream_filter_kaikki(
        fetcher, "enwikt-japanese",
        "Wiktionary tiếng Anh, mục tiếng Nhật (kaikki.org)",
        "https://kaikki.org/dictionary/Japanese/kaikki.org-dictionary-Japanese.jsonl.gz",
        "enwikt-japanese-filtered", CC_SA[0], CC_SA[1], ["ja-vi", "vi-ja"],
        word_set=ja_vi.headwords(), trans_codes=("vi",), keep_senses="none",
        note="Bổ sung kana/romaji/dạng chữ cho mục Nhật đã có nghĩa Việt.")
    m["version_or_date"] = dump_dates.get("enwiktionary", "")
    ko_path, m = stream_filter_kaikki(
        fetcher, "enwikt-korean",
        "Wiktionary tiếng Anh, mục tiếng Hàn (kaikki.org)",
        "https://kaikki.org/dictionary/Korean/kaikki.org-dictionary-Korean.jsonl.gz",
        "enwikt-korean-filtered", CC_SA[0], CC_SA[1], ["ko-vi", "vi-ko"],
        word_set=ko_vi.headwords(), trans_codes=("vi",), keep_senses="none",
        note="Bổ sung romanization nguồn cho mục Hàn.")
    m["version_or_date"] = dump_dates.get("enwiktionary", "")
    zh_path, m = stream_filter_kaikki(
        fetcher, "enwikt-chinese",
        "Wiktionary tiếng Anh, mục tiếng Trung (kaikki.org)",
        "https://kaikki.org/dictionary/Chinese/kaikki.org-dictionary-Chinese.jsonl.gz",
        "enwikt-chinese-filtered", CC_SA[0], CC_SA[1], ["zh-vi", "vi-zh"],
        word_set=zh_vi.headwords(), trans_codes=("vi",), keep_senses="none",
        note="Bổ sung dạng giản/phồn cho mục Trung.")
    m["version_or_date"] = dump_dates.get("enwiktionary", "")
    edition_paths = {}
    for ed, lc, store, packs in [
            ("jawiktionary", "ja", ja_vi, ["ja-vi", "vi-ja"]),
            ("kowiktionary", "ko", ko_vi, ["ko-vi", "vi-ko"]),
            ("zhwiktionary", "zh", zh_vi, ["zh-vi", "vi-zh"])]:
        p, m = stream_filter_kaikki(
            fetcher, ed, f"Wiktionary {ed} qua kaikki.org",
            f"https://kaikki.org/dictionary/downloads/{lc}/{lc}-extract.jsonl.gz",
            f"{ed}-vi-translations", CC_SA[0], CC_SA[1], packs,
            trans_codes=("vi",), keep_senses="examples",
            lang_codes=(lc, "cmn") if lc == "zh" else (lc,),
            note="Chỉ lấy mục có bản dịch tiếng Việt.")
        m["version_or_date"] = dump_dates.get(ed, "")
        edition_paths[ed] = (p, store)

    # --- làm giàu tiếng Anh: IPA GB/US, biến thể chính tả, dịch Việt ---
    gb_ipa, us_ipa = {}, {}
    gb_to_us, us_to_gb = {}, {}
    en_forms = defaultdict(list)
    n_trans = 0
    for o in iter_jsonl_gz(en_path):
        word, pos = o.get("word", ""), o.get("pos", "")
        if not word:
            continue
        key = (word.lower(), POS_VI.get(pos, pos))
        sounds = [s for s in o.get("sounds", []) or [] if s.get("ipa")]
        for s in sounds:
            tags = " ".join(s.get("tags", [])).lower()
            if ("received" in tags or tags.strip() == "uk"
                    or "british" in tags) and key not in gb_ipa:
                gb_ipa[key] = s["ipa"]
            if ("general-american" in tags or "general american" in tags
                    or tags.strip() == "us") and key not in us_ipa:
                us_ipa[key] = s["ipa"]
        if key not in gb_ipa and key not in us_ipa:
            untagged = [s["ipa"] for s in sounds if not s.get("tags")]
            if untagged:
                gb_ipa.setdefault(key, untagged[0])
                us_ipa.setdefault(key, untagged[0])
        for f in o.get("forms", []) or []:
            form, tags = f.get("form", ""), [t.lower() for t in f.get("tags", [])]
            if not form:
                continue
            if "alternative" in tags and "us" in tags:
                gb_to_us[word.lower()] = form.lower()
                us_to_gb[form.lower()] = word.lower()
            elif "alternative" in tags and ("uk" in tags or "british" in tags):
                us_to_gb[word.lower()] = form.lower()
                gb_to_us[form.lower()] = word.lower()
            elif form.lower() != "usage notes" and not any(
                    t in tags for t in ("obsolete", "archaic",
                                        "romanization")):
                en_forms[key].append(form)
        for g in glosses_of(o):
            m = re.match(r"(?:Commonwealth|British|UK)(?: and Ireland)?"
                         r"(?: standard)? spelling of ([A-Za-z' -]+)", g)
            if m:
                gb_to_us[word.lower()] = m.group(1).strip().lower()
                us_to_gb[m.group(1).strip().lower()] = word.lower()
            m = re.match(r"(?:American|US|U\.S\.)(?: standard)? spelling of"
                         r" ([A-Za-z' -]+)", g)
            if m:
                us_to_gb[word.lower()] = m.group(1).strip().lower()
                gb_to_us[m.group(1).strip().lower()] = word.lower()
        vi_trans = [clean(t.get("word", ""), 60)
                    for t in o.get("translations", []) or []
                    if (t.get("code") or t.get("lang_code")) == "vi"
                    and clean(t.get("word", ""), 60)]
        if vi_trans:
            if en_vi.add(word, pos, vi_trans, examples_of(o)):
                n_trans += 1
    counts["enwikt_en_vi_translations"] = n_trans
    counts["gb_us_variant_pairs"] = len(gb_to_us)
    log(f"enwikt English: dịch Việt {n_trans} lần add, "
        f"cặp chính tả GB/US {len(gb_to_us)}, IPA GB {len(gb_ipa)}, "
        f"US {len(us_ipa)}, en-vi={len(en_vi)}")

    # --- làm giàu Nhật/Hàn/Trung từ enwikt + bản dịch Việt của edition ---
    for o in iter_jsonl_gz(ja_path):
        e = ja_vi.get(o.get("word", ""), o.get("pos", "")) or \
            ja_vi.get(o.get("word", ""))
        if e is None:
            continue
        aliases = []
        for f in o.get("forms", []) or []:
            tags = [t.lower() for t in f.get("tags", [])]
            if f.get("form") and ("romanization" in tags
                                  or re.search(r"[ぁ-ヶ]", f["form"])):
                aliases.append(f["form"])
                if "romanization" in tags:
                    aliases.append(plain_latin(f["form"]))
        e["aliases"] = dedup(e["aliases"] + aliases, MAX_ALIASES)
        if not e["phonetic"]:
            e["phonetic"] = ipa_of(o)
    for o in iter_jsonl_gz(ko_path):
        e = ko_vi.get(o.get("word", ""), o.get("pos", "")) or \
            ko_vi.get(o.get("word", ""))
        if e is None:
            continue
        aliases = [f["form"] for f in o.get("forms", []) or []
                   if f.get("form") and "romanization" in
                   [t.lower() for t in f.get("tags", [])]]
        # romanization nguồn đứng trước bản chuyển tự RR tự sinh
        e["aliases"] = dedup(aliases + e["aliases"], MAX_ALIASES)
    for o in iter_jsonl_gz(zh_path):
        e = zh_vi.get(o.get("word", ""))
        if e is None:
            continue
        aliases = [f["form"] for f in o.get("forms", []) or []
                   if f.get("form") and re.search(r"[一-鿿]", f["form"])]
        e["aliases"] = dedup(e["aliases"] + aliases, MAX_ALIASES)
    for ed, (p, store) in edition_paths.items():
        n = 0
        for o in iter_jsonl_gz(p):
            vi = [clean(t.get("word", ""), 60)
                  for t in o.get("translations", []) or []
                  if (t.get("lang_code") or t.get("code")) == "vi"
                  and clean(t.get("word", ""), 60)]
            if vi and store.add(o.get("word", ""), o.get("pos", ""), vi,
                                examples_of(o), aliases=forms_of(o),
                                phonetic=ipa_of(o), phonetic_priority=1):
                n += 1
        counts[f"{ed}_vi_translations"] = n
        log(f"{ed}: {n} lần add bản dịch Việt -> store={len(store)}")

    # JMdict/KANJIDIC: kana/kanji/romaji alias cho ja-vi
    jmdict = parse_jmdict(jmdict_path)
    kanjidic = parse_kanjidic(kanjidic_path)
    n = 0
    for e in ja_vi.entries.values():
        aliases = list(e["aliases"])
        slot = jmdict.get(e["headword"])
        if slot:
            aliases += slot["readings"] + slot["kanji"]
            for reading in slot["readings"]:
                romaji = kana_to_romaji(reading)
                if romaji:
                    aliases += [romaji, plain_latin(romaji)]
            if not e["pos"] and slot["pos"]:
                e["pos"] = POS_VI.get(slot["pos"][0].split()[0], "")
            n += 1
        if len(e["headword"]) == 1 and e["headword"] in kanjidic:
            for reading in kanjidic[e["headword"]]:
                aliases.append(reading)
                romaji = kana_to_romaji(reading)
                if romaji:
                    aliases += [romaji, plain_latin(romaji)]
        if re.search(r"[ぁ-ヶ]", e["headword"]):
            romaji = kana_to_romaji(e["headword"])
            if romaji:
                aliases += [romaji, plain_latin(romaji)]
        e["aliases"] = dedup([a for a in aliases
                              if a.lower() != e["headword"].lower()],
                             MAX_ALIASES)
    counts["jmdict_enriched_ja"] = n
    log(f"JMdict làm giàu {n} mục ja-vi; ja-vi={len(ja_vi)} ko-vi={len(ko_vi)} "
        f"zh-vi={len(zh_vi)}")

    # --- tách en-GB-vi / en-US-vi ---
    def build_en_pack(variant):
        store = Store(f"en-{variant}-vi")
        to_other = gb_to_us if variant == "GB" else us_to_gb
        from_other = us_to_gb if variant == "GB" else gb_to_us
        ipa_map = gb_ipa if variant == "GB" else us_ipa
        for e in en_vi.entries.values():
            head = e["headword"]
            # headword thuộc biến thể kia + có dạng biến thể này:
            # gộp vào headword biến thể này, dạng kia làm alias
            target = from_other.get(head.lower(), head)
            if target != head.lower():
                target = target.capitalize() if head[:1].isupper() else target
            key = (head.lower(), e["pos"])
            phonetic = ipa_map.get(key) or ipa_map.get((target.lower(), e["pos"])) \
                or e["phonetic"]
            aliases = []
            if to_other.get(target.lower()):
                aliases.append(to_other[target.lower()])
            if head.lower() != target.lower():
                aliases.append(head)
            aliases += list(e["aliases"]) + en_forms.get(key, [])
            store.add(target, e["pos"], e["meanings"], e["examples"],
                      aliases=aliases, phonetic=phonetic, phonetic_priority=3)
        return store

    en_gb, en_us = build_en_pack("GB"), build_en_pack("US")
    log(f"en-GB-vi={len(en_gb)} en-US-vi={len(en_us)}")

    # --- vi-en-GB / vi-en-US: trực tiếp (chuyển chính tả) + đảo cặp ---
    def convert_spelling(text, mapping):
        def repl(m):
            w = m.group(0)
            conv = mapping.get(w.lower())
            if not conv:
                return w
            return conv.capitalize() if w[:1].isupper() else conv
        return re.sub(r"[A-Za-z']+", repl, text)

    def build_vi_en(variant, en_store):
        store = Store(f"vi-en-{variant}")
        mapping = us_to_gb if variant == "GB" else gb_to_us
        for e in vi_en.entries.values():
            store.add(e["headword"], e["pos"],
                      [convert_spelling(m, mapping) for m in e["meanings"]],
                      e["examples"], aliases=e["aliases"],
                      phonetic=e["phonetic"])
        invert(en_store, store)
        return store

    vi_en_gb = build_vi_en("GB", en_gb)
    vi_en_us = build_vi_en("US", en_us)

    # --- chiều ngược zh/ja/ko: trực tiếp + đảo cặp nghĩa ngắn ---
    def zh_meaning(e):
        trad = next((a for a in e["aliases"]
                     if re.fullmatch(r"[一-鿿]+", a) and a != e["headword"]), "")
        return f"{e['headword']} ({trad})" if trad else e["headword"]

    invert(zh_vi, vi_zh, meaning_of=zh_meaning)
    invert(ja_vi, vi_ja)
    invert(ko_vi, vi_ko)

    stores = {"en-GB-vi": en_gb, "vi-en-GB": vi_en_gb, "en-US-vi": en_us,
              "vi-en-US": vi_en_us, "zh-vi": zh_vi, "vi-zh": vi_zh,
              "ja-vi": ja_vi, "vi-ja": vi_ja, "ko-vi": ko_vi, "vi-ko": vi_ko}
    pack_sources = {
        "en-GB-vi": ["viwiktionary", "enwikt-english"],
        "en-US-vi": ["viwiktionary", "enwikt-english"],
        "vi-en-GB": ["vnedict", "enwikt-vietnamese", "viwiktionary",
                     "enwikt-english"],
        "vi-en-US": ["vnedict", "enwikt-vietnamese", "viwiktionary",
                     "enwikt-english"],
        "zh-vi": ["cvdict", "cc-cedict", "viwiktionary", "enwikt-chinese",
                  "zhwiktionary"],
        "vi-zh": ["cvdict", "viwiktionary", "zhwiktionary"],
        "ja-vi": ["viwiktionary", "jawiktionary", "enwikt-japanese",
                  "jmdict", "kanjidic2"],
        "vi-ja": ["viwiktionary", "jawiktionary", "jmdict"],
        "ko-vi": ["krdict", "viwiktionary", "kowiktionary", "enwikt-korean"],
        "vi-ko": ["krdict", "viwiktionary", "kowiktionary"],
    }
    # SOURCES.json: object key theo lang_pair, mỗi gói có "source" +
    # "license" (chuỗi) để bên đóng gói đọc thẳng; chi tiết từng nguồn
    # nằm trong "sourceDetails" của gói và "_meta.sources".
    by_id = {s["id"]: s for s in fetcher.sources}
    pack_meta = {}
    for pair in PACKS:
        path = out_dir / f"{pair}.jsonl"
        count, size = stores[pair].write(path)
        details = [by_id[sid] for sid in pack_sources[pair] if sid in by_id]
        pack_meta[pair] = {
            "source": "; ".join(s["name"] for s in details),
            "license": "; ".join(sorted({s["license"] for s in details})),
            "version": "; ".join(
                f"{s['id']}: {s['version_or_date']}" for s in details
                if s.get("version_or_date")),
            "url": details[0]["url"] if details else "",
            "urls": [s["url"] for s in details],
            "entryCount": count,
            "file": path.name, "bytes": size,
            "sha256": sha256_of(path),
            "sourceIds": pack_sources[pair],
            "sourceDetails": [
                {k: s.get(k) for k in
                 ("id", "name", "url", "license", "license_url",
                  "version_or_date", "note") if s.get(k)}
                for s in details],
        }
        log(f"{pair}: {count} mục, {size/1e6:.2f} MB")

    sources_doc = dict(pack_meta)
    sources_doc["_meta"] = {
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "generator": "scripts/build_full_data.py",
        "format": "object key theo lang_pair; mỗi gói có source/license/"
                  "version/url/entryCount + sourceDetails; _meta chứa "
                  "kiểm chứng giấy phép, ghi chú phương pháp và chi tiết "
                  "tải từng nguồn (cache file, sha256, số dòng quét/giữ).",
        "licence_checks": licence_checks,
        "method_notes": [
            "Nghĩa tiếng Việt luôn từ nguồn thật; không bịa nghĩa. "
            "Gloss tiếng Anh của JMdict/CC-CEDICT không dùng làm nghĩa Việt.",
            "Chiều ngược vi->zh/ja/ko và một phần vi->en dựng bằng đảo "
            "cặp nghĩa ngắn (<=4 từ, <=40 ký tự) của chiều xuôi, cộng "
            "bảng dịch trực tiếp của Wiktionary tiếng Việt nếu có.",
            "en-GB/en-US: cùng lớp nghĩa Anh-Việt (viwiktionary/FVDP + "
            "bản dịch Việt của enwiktionary); tách bằng IPA Received "
            "Pronunciation vs General American và cặp chính tả GB/US "
            "attested trong enwiktionary (colour/color...). Dạng biến "
            "thể kia giữ làm alias. vi-en-GB chuyển chính tả nghĩa "
            "tiếng Anh theo cùng bảng cặp.",
            "Alias chuyển tự sinh bằng thuật toán (pinyin không dấu, "
            "romaji Hepburn từ kana, Revised Romanization cơ bản từ "
            "Hangul) chỉ là alias tra cứu, không phải nghĩa; romanization "
            "có sẵn trong nguồn được ưu tiên đứng trước.",
            "CVDICT: nghĩa Việt phần lớn dịch máy (ChatGPT-4o fine-tune) "
            "rồi rà soát tay theo README dự án — có thể còn lỗi.",
            "KRDICT: không lấy audio/hình ảnh (giấy phép riêng).",
            "File kaikki lớn được stream-lọc; cache chỉ giữ bản trích "
            "khớp headword/bản dịch Việt (xem scanned_lines/kept_lines).",
        ],
        "contribution_counts": dict(counts),
        "sources": fetcher.sources,
    }
    (out_dir / "SOURCES.json").write_text(
        json.dumps(sources_doc, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8")
    log(f"SOURCES.json đã ghi vào {out_dir}")

    # --- tự kiểm tra truy vấn ---
    tests = [("en-GB-vi", "congratulations"), ("en-US-vi", "congratulations"),
             ("en-GB-vi", "ugly"), ("en-US-vi", "hello"),
             ("en-GB-vi", "colour"), ("en-US-vi", "color"),
             ("vi-en-GB", "xấu xí"), ("vi-en-US", "xấu xí"),
             ("vi-en-US", "cảm ơn"), ("vi-en-GB", "màu sắc"),
             ("zh-vi", "谢谢"), ("vi-zh", "cảm ơn"),
             ("ja-vi", "ありがとう"), ("vi-ja", "cảm ơn"),
             ("ko-vi", "감사합니다"), ("vi-ko", "cảm ơn")]
    print("\n=== SELFTEST ===")
    ok = True
    for pair, word in tests:
        store = stores[pair]
        hits = [e for e in store.entries.values()
                if e["headword"].lower() == word.lower()
                or word.lower() in [a.lower() for a in e["aliases"]]]
        print(f"{pair} '{word}': {len(hits)} hit")
        for e in hits[:3]:
            print(f"  {e['headword']} {e['phonetic']} [{e['pos']}] "
                  f"{e['meanings'][:4]} aliases={e['aliases'][:5]}")
        ok = ok and bool(hits)
    print("SELFTEST", "PASS" if ok else "FAIL (có từ không thấy)")
    log(f"tổng thời gian chạy: {time.time() - t_start:.0f}s")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
