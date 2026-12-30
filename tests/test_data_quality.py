"""Test cho scripts/check_data_quality.py (chỉ stdlib)."""

import json
import sqlite3
import sys
import tempfile
import unittest
import zipfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))

import check_data_quality as dq  # noqa: E402


class AnalyzeTest(unittest.TestCase):
    def test_counts_issues(self):
        entries = [
            {"headword": "hello", "phonetic": "/həˈloʊ/", "pos": "thán từ",
             "meanings": ["xin chào"], "examples": ["Hello!"], "lang_pair": "en-US-vi"},
            {"headword": "Hello", "phonetic": "", "pos": "",
             "meanings": [], "examples": [], "lang_pair": "en-US-vi"},
            {"headword": "từ điển", "phonetic": "", "pos": "danh từ",
             "meanings": ["dictionary"], "examples": [], "lang_pair": "vi-en-US"},
            {"headword": "tu dien", "phonetic": "", "pos": "danh từ",
             "meanings": ["dictionary"], "examples": [], "lang_pair": "vi-en-US"},
            {"headword": "hỏng\ufffd", "phonetic": "", "pos": "",
             "meanings": ["x"], "examples": [], "lang_pair": "vi-en-US"},
        ]
        report = dq.analyze(entries)
        self.assertEqual(report["total"], 5)
        self.assertEqual(report["by_lang_pair"], {"en-US-vi": 2, "vi-en-US": 3})
        self.assertEqual(report["empty_meanings"], 1)
        self.assertEqual(report["broken_chars"], 1)
        # hello/Hello và từ điển/tu dien trùng sau chuẩn hoá
        self.assertEqual(report["duplicate_entries"], 2)
        self.assertEqual(report["duplicate_keys"], 2)

    def test_normalize(self):
        self.assertEqual(dq.normalize("Từ Điển"), "tu dien")
        self.assertEqual(dq.normalize("  Café  "), "cafe")


class LoadersTest(unittest.TestCase):
    def test_jsonl_and_strict_exit_codes(self):
        with tempfile.TemporaryDirectory() as tmp:
            good = Path(tmp) / "good.jsonl"
            good.write_text(
                json.dumps({"headword": "hello", "meanings": ["xin chào"],
                            "lang_pair": "en-US-vi"}, ensure_ascii=False) + "\n",
                encoding="utf-8",
            )
            self.assertEqual(dq.main([str(good), "--strict"]), 0)

            bad = Path(tmp) / "bad.jsonl"
            bad.write_text(
                json.dumps({"headword": "hello", "meanings": [],
                            "lang_pair": "en-US-vi"}) + "\n",
                encoding="utf-8",
            )
            self.assertEqual(dq.main([str(bad), "--strict"]), 1)
            self.assertEqual(dq.main([str(bad)]), 0)
            self.assertEqual(dq.main([str(Path(tmp) / "missing.jsonl")]), 2)

    def test_pack_db_and_zip(self):
        with tempfile.TemporaryDirectory() as tmp:
            db = Path(tmp) / "pack.db"
            conn = sqlite3.connect(db)
            conn.execute(
                "CREATE TABLE entries (headword TEXT, phonetic TEXT, pos TEXT, "
                "meanings_json TEXT, examples_json TEXT, lang_pair TEXT)"
            )
            conn.execute(
                "INSERT INTO entries VALUES ('hello', '', '', '[\"xin chào\"]', '[]', 'en-US-vi')"
            )
            conn.commit()
            conn.close()

            entries = dq.load_entries(db)
            self.assertEqual(len(entries), 1)
            self.assertEqual(entries[0]["meanings"], ["xin chào"])

            zip_path = Path(tmp) / "pack.zip"
            with zipfile.ZipFile(zip_path, "w") as archive:
                archive.write(db, "pack.db")
                archive.writestr("manifest.json", "{}")
            self.assertEqual(len(dq.load_entries(zip_path)), 1)


if __name__ == "__main__":
    unittest.main()
