#!/usr/bin/env python3
"""Kiểm tra chất lượng dữ liệu từ điển trước khi đóng gói/phát hành.

Chỉ dùng Python stdlib. Đầu vào hỗ trợ:
  - File JSONL (mỗi dòng một mục: headword, phonetic, pos, meanings,
    examples, aliases, lang_pair) như data/sample-multilingual.jsonl.
  - File pack.db (SQLite schema pack của R-Trans).
  - File .zip chứa pack.db ở gốc (định dạng pack tải/import trong app).

Báo cáo: tổng số mục, số mục theo cặp ngôn ngữ, mục thiếu nghĩa/phiên âm/
từ loại/ví dụ, mục trùng (cùng cặp ngôn ngữ + headword chuẩn hoá), ký tự
hỏng (U+FFFD) và ký tự điều khiển.

Ví dụ:
  python3 scripts/check_data_quality.py data/sample-multilingual.jsonl
  python3 scripts/check_data_quality.py pack.zip --json report.json
  python3 scripts/check_data_quality.py data/*.jsonl --strict

Mã thoát: 0 nếu đạt; 1 nếu --strict và có mục thiếu headword/nghĩa hoặc
tỷ lệ trùng vượt --max-duplicate-rate (mặc định 0.05); 2 nếu lỗi đầu vào.
"""
import argparse
import json
import sqlite3
import sys
import unicodedata
import zipfile
from collections import Counter
from pathlib import Path


def normalize(text: str) -> str:
    """Bỏ dấu + lowercase để phát hiện trùng như cách app tìm kiếm."""
    text = text.replace("đ", "d").replace("Đ", "D")
    stripped = "".join(
        c for c in unicodedata.normalize("NFD", text) if not unicodedata.combining(c)
    )
    return " ".join(unicodedata.normalize("NFC", stripped).lower().split())


def _as_list(value) -> list:
    if isinstance(value, list):
        return value
    if isinstance(value, str):
        try:
            parsed = json.loads(value)
            return parsed if isinstance(parsed, list) else []
        except json.JSONDecodeError:
            return []
    return []


def entries_from_jsonl(path: Path) -> list[dict]:
    entries = []
    for lineno, line in enumerate(path.read_text(encoding="utf-8").splitlines(), 1):
        line = line.strip()
        if not line:
            continue
        try:
            row = json.loads(line)
        except json.JSONDecodeError as exc:
            raise ValueError(f"{path}:{lineno}: JSON hỏng: {exc}") from exc
        entries.append(
            {
                "headword": row.get("headword", ""),
                "phonetic": row.get("phonetic", ""),
                "pos": row.get("pos", ""),
                "meanings": _as_list(row.get("meanings")),
                "examples": _as_list(row.get("examples")),
                "lang_pair": row.get("lang_pair", ""),
            }
        )
    return entries


def entries_from_db(db_path: Path) -> list[dict]:
    conn = sqlite3.connect(f"file:{db_path}?mode=ro", uri=True)
    try:
        rows = conn.execute(
            "SELECT headword, phonetic, pos, meanings_json, examples_json, lang_pair "
            "FROM entries"
        ).fetchall()
    except sqlite3.Error as exc:
        raise ValueError(f"{db_path}: không đọc được bảng entries: {exc}") from exc
    finally:
        conn.close()
    return [
        {
            "headword": r[0] or "",
            "phonetic": r[1] or "",
            "pos": r[2] or "",
            "meanings": _as_list(r[3]),
            "examples": _as_list(r[4]),
            "lang_pair": r[5] or "",
        }
        for r in rows
    ]


def entries_from_zip(path: Path) -> list[dict]:
    import tempfile

    with zipfile.ZipFile(path) as archive:
        names = [n for n in archive.namelist() if not n.endswith("/")]
        if "pack.db" not in names:
            raise ValueError(f"{path}: zip không chứa pack.db ở gốc")
        data = archive.read("pack.db")
    with tempfile.NamedTemporaryFile(suffix=".db", delete=True) as tmp:
        tmp.write(data)
        tmp.flush()
        return entries_from_db(Path(tmp.name))


def load_entries(path: Path) -> list[dict]:
    suffix = path.suffix.lower()
    if suffix == ".jsonl":
        return entries_from_jsonl(path)
    if suffix in (".db", ".sqlite", ".sqlite3"):
        return entries_from_db(path)
    if suffix == ".zip":
        return entries_from_zip(path)
    raise ValueError(f"{path}: định dạng không hỗ trợ (chỉ .jsonl/.db/.zip)")


def analyze(entries: list[dict]) -> dict:
    total = len(entries)
    by_pair = Counter(e["lang_pair"] or "(thiếu lang_pair)" for e in entries)
    seen: Counter = Counter()
    empty_headword = empty_meanings = missing_phonetic = 0
    missing_pos = missing_examples = broken_chars = 0
    examples_of_issues: dict[str, list[str]] = {
        "empty_meanings": [],
        "duplicates": [],
        "broken_chars": [],
    }
    for e in entries:
        headword = str(e["headword"] or "").strip()
        meanings = [str(m).strip() for m in e["meanings"] if str(m).strip()]
        if not headword:
            empty_headword += 1
        if not meanings:
            empty_meanings += 1
            if len(examples_of_issues["empty_meanings"]) < 10:
                examples_of_issues["empty_meanings"].append(headword or "(trống)")
        if not str(e["phonetic"] or "").strip():
            missing_phonetic += 1
        if not str(e["pos"] or "").strip():
            missing_pos += 1
        if not [x for x in e["examples"] if str(x).strip()]:
            missing_examples += 1
        text = headword + " ".join(meanings)
        if "\ufffd" in text or any(ord(c) < 32 and c not in "\n\t" for c in text):
            broken_chars += 1
            if len(examples_of_issues["broken_chars"]) < 10:
                examples_of_issues["broken_chars"].append(headword)
        key = (e["lang_pair"], normalize(headword))
        seen[key] += 1
        if seen[key] == 2 and len(examples_of_issues["duplicates"]) < 10:
            examples_of_issues["duplicates"].append(f"{e['lang_pair']}: {headword}")

    duplicate_entries = sum(count - 1 for count in seen.values() if count > 1)
    duplicate_keys = sum(1 for count in seen.values() if count > 1)

    def rate(n: int) -> float:
        return round(n / total, 4) if total else 0.0

    return {
        "total": total,
        "by_lang_pair": dict(sorted(by_pair.items())),
        "empty_headword": empty_headword,
        "empty_meanings": empty_meanings,
        "empty_meanings_rate": rate(empty_meanings),
        "missing_phonetic": missing_phonetic,
        "missing_phonetic_rate": rate(missing_phonetic),
        "missing_pos": missing_pos,
        "missing_examples": missing_examples,
        "missing_examples_rate": rate(missing_examples),
        "broken_chars": broken_chars,
        "duplicate_keys": duplicate_keys,
        "duplicate_entries": duplicate_entries,
        "duplicate_rate": rate(duplicate_entries),
        "examples": examples_of_issues,
    }


def print_report(source: str, report: dict) -> None:
    print(f"== {source} ==")
    print(f"Tổng số mục: {report['total']}")
    for pair, count in report["by_lang_pair"].items():
        print(f"  {pair}: {count}")
    print(f"Thiếu headword: {report['empty_headword']}")
    print(
        f"Thiếu nghĩa: {report['empty_meanings']} "
        f"({report['empty_meanings_rate']:.1%}) {report['examples']['empty_meanings']}"
    )
    print(
        f"Thiếu phiên âm: {report['missing_phonetic']} "
        f"({report['missing_phonetic_rate']:.1%})"
    )
    print(f"Thiếu từ loại: {report['missing_pos']}")
    print(
        f"Thiếu ví dụ: {report['missing_examples']} "
        f"({report['missing_examples_rate']:.1%})"
    )
    print(
        f"Ký tự hỏng/điều khiển: {report['broken_chars']} "
        f"{report['examples']['broken_chars']}"
    )
    print(
        f"Trùng (cặp ngôn ngữ + headword chuẩn hoá): {report['duplicate_entries']} mục "
        f"trên {report['duplicate_keys']} khóa ({report['duplicate_rate']:.1%}) "
        f"{report['examples']['duplicates']}"
    )


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("inputs", nargs="+", help="File .jsonl/.db/.zip cần kiểm tra")
    parser.add_argument("--json", metavar="FILE", help="Ghi báo cáo JSON ra file")
    parser.add_argument(
        "--strict",
        action="store_true",
        help="Thoát mã 1 nếu thiếu headword/nghĩa hoặc trùng vượt ngưỡng",
    )
    parser.add_argument(
        "--max-duplicate-rate",
        type=float,
        default=0.05,
        help="Ngưỡng tỷ lệ trùng tối đa khi --strict (mặc định 0.05)",
    )
    args = parser.parse_args(argv)

    reports: dict[str, dict] = {}
    failed = False
    for raw in args.inputs:
        path = Path(raw)
        if not path.is_file():
            print(f"Lỗi: không thấy file {path}", file=sys.stderr)
            return 2
        try:
            entries = load_entries(path)
        except (ValueError, zipfile.BadZipFile) as exc:
            print(f"Lỗi: {exc}", file=sys.stderr)
            return 2
        report = analyze(entries)
        reports[str(path)] = report
        print_report(str(path), report)
        if args.strict and (
            report["empty_headword"] > 0
            or report["empty_meanings"] > 0
            or report["duplicate_rate"] > args.max_duplicate_rate
        ):
            failed = True

    if args.json:
        Path(args.json).write_text(
            json.dumps(reports, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
        )
        print(f"Đã ghi báo cáo JSON: {args.json}")

    if failed:
        print("KHÔNG ĐẠT ngưỡng chất lượng (--strict).", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
