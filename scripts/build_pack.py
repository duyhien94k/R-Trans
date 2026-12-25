#!/usr/bin/env python3
"""Đóng gói dữ liệu từ điển thành data pack (.db SQLite + manifest.json).

Chỉ dùng Python stdlib. Đầu vào JSONL, mỗi dòng một mục từ:
  {"headword": "...", "phonetic": "...", "pos": "...",
   "meanings": ["..."], "examples": ["..."], "aliases": ["..."],
   "synonyms": ["..."], "antonyms": ["..."], "word_family": ["..."],
   "phrases": ["..."], "lang_pair": "en-US-vi"}

`aliases` = dạng viết khác / cách đọc tra được như từ chính:
pinyin (ni hao), kana + romaji (じしょ, jisho), romanization (sajeon),
giản thể/phồn thể, chính tả Anh-Anh/Anh-Mỹ (colour/color)...

Ví dụ:
  python3 scripts/build_pack.py data/sample-multilingual.jsonl \
      --id sample-multilingual --name "Mẫu đa ngôn ngữ (seed)" \
      --lang-pair multi --version 0.3.0 --out data/out

Kết quả trong --out: pack.db, manifest.json (kèm SHA-256 của pack.db),
và <id>-<version>.zip (chứa pack.db + manifest.json) để tải/import.

LƯU Ý BẢN QUYỀN: chỉ đóng gói/phân phối dữ liệu bạn có quyền sử dụng.
Kiểm tra giấy phép của nguồn dữ liệu (vd FVDP, VNEDICT...) trước khi phát hành pack.
"""
import argparse
import hashlib
import json
import sqlite3
import sys
import unicodedata
import zipfile
from datetime import datetime, timezone
from pathlib import Path

SCHEMA_VERSION = 3


def normalize(text: str) -> str:
    """Bỏ dấu + lowercase để tìm không dấu: 'từ điển' -> 'tu dien'."""
    for src, dst in [("đ", "d"), ("Đ", "D"), ("ß", "ss"), ("ẞ", "SS"),
                     ("æ", "ae"), ("Æ", "AE"), ("œ", "oe"), ("Œ", "OE"),
                     ("ø", "o"), ("Ø", "O"), ("ł", "l"), ("Ł", "L")]:
        text = text.replace(src, dst)
    decomposed = unicodedata.normalize("NFD", text)
    stripped = "".join(c for c in decomposed if not unicodedata.combining(c))
    # NFC ghép lại âm tiết Hangul bị NFD tách thành jamo (khớp lõi Rust).
    stripped = unicodedata.normalize("NFC", stripped)
    return " ".join(stripped.lower().split())


SCHEMA = """
CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE entries (
    id INTEGER PRIMARY KEY,
    headword TEXT NOT NULL,
    headword_norm TEXT NOT NULL,
    phonetic TEXT NOT NULL DEFAULT '',
    pos TEXT NOT NULL DEFAULT '',
    meanings_json TEXT NOT NULL DEFAULT '[]',
    examples_json TEXT NOT NULL DEFAULT '[]',
    aliases_json TEXT NOT NULL DEFAULT '[]',
    related_json TEXT NOT NULL DEFAULT '{}',
    lang_pair TEXT NOT NULL DEFAULT ''
);
CREATE INDEX idx_entries_norm ON entries(headword_norm);
CREATE INDEX idx_entries_lang_pair ON entries(lang_pair);
CREATE TABLE entry_aliases (
    entry_id INTEGER NOT NULL,
    alias TEXT NOT NULL,
    alias_norm TEXT NOT NULL
);
CREATE INDEX idx_entry_aliases_norm ON entry_aliases(alias_norm);
CREATE VIRTUAL TABLE entries_fts USING fts5(entry_id UNINDEXED, headword, body);
"""


def load_entries(path: Path):
    entries = []
    with path.open(encoding="utf-8") as f:
        for lineno, line in enumerate(f, 1):
            line = line.strip()
            if not line:
                continue
            try:
                obj = json.loads(line)
            except json.JSONDecodeError as e:
                sys.exit(f"Lỗi JSON dòng {lineno}: {e}")
            headword = str(obj.get("headword", "")).strip()
            if not headword:
                sys.exit(f"Dòng {lineno}: thiếu 'headword'")
            meanings = [str(m) for m in obj.get("meanings", [])]
            examples = [str(m) for m in obj.get("examples", [])]
            aliases = [str(a).strip() for a in obj.get("aliases", []) if str(a).strip()]
            related = {
                key: [str(x).strip() for x in obj.get(key, []) if str(x).strip()]
                for key in ("synonyms", "antonyms", "word_family", "phrases")
            }
            entries.append(
                {
                    "headword": headword,
                    "phonetic": str(obj.get("phonetic", "")),
                    "pos": str(obj.get("pos", "")),
                    "meanings": meanings,
                    "examples": examples,
                    "aliases": aliases,
                    "related": related,
                    "lang_pair": str(obj.get("lang_pair", "")),
                }
            )
    if not entries:
        sys.exit("Không có mục từ nào trong file đầu vào.")
    return entries


def build_db(entries, meta: dict, db_path: Path) -> None:
    if db_path.exists():
        db_path.unlink()
    conn = sqlite3.connect(db_path)
    try:
        conn.executescript(SCHEMA)
        conn.executemany(
            "INSERT INTO meta(key, value) VALUES (?, ?)",
            [(k, str(v)) for k, v in meta.items()],
        )
        for e in entries:
            cur = conn.execute(
                "INSERT INTO entries(headword, headword_norm, phonetic, pos,"
                " meanings_json, examples_json, aliases_json, related_json, lang_pair)"
                " VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
                (
                    e["headword"],
                    normalize(e["headword"]),
                    e["phonetic"],
                    e["pos"],
                    json.dumps(e["meanings"], ensure_ascii=False),
                    json.dumps(e["examples"], ensure_ascii=False),
                    json.dumps(e["aliases"], ensure_ascii=False),
                    json.dumps(e["related"], ensure_ascii=False),
                    e["lang_pair"] or meta["lang_pair"],
                ),
            )
            for alias in e["aliases"]:
                conn.execute(
                    "INSERT INTO entry_aliases(entry_id, alias, alias_norm)"
                    " VALUES (?, ?, ?)",
                    (cur.lastrowid, alias, normalize(alias)),
                )
            body = normalize(
                " ".join([e["headword"], e["phonetic"], *e["aliases"],
                          *e["meanings"], *e["examples"]])
            )
            conn.execute(
                "INSERT INTO entries_fts(entry_id, headword, body) VALUES (?, ?, ?)",
                (cur.lastrowid, normalize(e["headword"]), body),
            )
        conn.commit()
        conn.execute("VACUUM")
    finally:
        conn.close()


def sha256_of(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("input", help="File JSONL mục từ")
    ap.add_argument("--id", required=True, help="Mã pack, vd zh-vi (chữ thường, số, - _)")
    ap.add_argument("--name", required=True, help="Tên hiển thị của pack")
    ap.add_argument("--lang-pair", required=True, help="Cặp ngôn ngữ, vd zh-vi / en-GB-vi / multi")
    ap.add_argument("--version", default="1.0.0")
    ap.add_argument("--out", default="data/out", help="Thư mục xuất")
    args = ap.parse_args()

    if not all(c.islower() or c.isdigit() or c in "-_" for c in args.id) or not args.id:
        sys.exit("--id chỉ gồm chữ thường, số, '-' và '_'")

    entries = load_entries(Path(args.input))
    out_dir = Path(args.out)
    out_dir.mkdir(parents=True, exist_ok=True)
    db_path = out_dir / "pack.db"

    meta = {
        "schema_version": SCHEMA_VERSION,
        "pack_id": args.id,
        "name": args.name,
        "lang_pair": args.lang_pair,
        "version": args.version,
        "entry_count": len(entries),
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    build_db(entries, meta, db_path)

    digest = sha256_of(db_path)
    # manifest.json dùng camelCase cho khớp manifest từ xa mà app đọc;
    # sha256 ở đây là của pack.db (app kiểm khi import zip).
    manifest = {
        "schemaVersion": SCHEMA_VERSION,
        "id": args.id,
        "name": args.name,
        "langPair": args.lang_pair,
        "version": args.version,
        "entryCount": len(entries),
        "createdAt": meta["created_at"],
        "sizeBytes": db_path.stat().st_size,
        "sha256": digest,
        "fileName": "pack.db",
    }
    manifest_path = out_dir / "manifest.json"
    manifest_path.write_text(
        json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )

    zip_path = out_dir / f"{args.id}-{args.version}.zip"
    with zipfile.ZipFile(zip_path, "w", zipfile.ZIP_DEFLATED) as z:
        z.write(db_path, "pack.db")
        z.write(manifest_path, "manifest.json")

    print(f"OK: {len(entries)} mục từ")
    print(f"  {db_path} ({manifest['sizeBytes']} bytes)")
    print(f"  sha256: {digest}")
    print(f"  {manifest_path}")
    print(f"  {zip_path} (để import/tải)")


if __name__ == "__main__":
    main()
