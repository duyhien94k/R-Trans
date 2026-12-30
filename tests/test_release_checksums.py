"""Test cho scripts/release_checksums.py và scripts/bump_version.py."""

import hashlib
import io
import json
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))

import release_checksums  # noqa: E402


class ReleaseChecksumsTest(unittest.TestCase):
    def test_writes_sums_and_build_info(self):
        with tempfile.TemporaryDirectory() as tmp:
            asset = Path(tmp) / "RTrans-test.bin"
            asset.write_bytes(b"hello r-trans")
            out = Path(tmp) / "out"
            rc = release_checksums.main(
                [
                    "--platform", "windows",
                    "--version", "0.9.42",
                    "--commit", "a" * 40,
                    "--out-dir", str(out),
                    str(asset),
                ]
            )
            self.assertEqual(rc, 0)
            sums = (out / "SHA256SUMS-windows.txt").read_text(encoding="utf-8")
            expected = hashlib.sha256(b"hello r-trans").hexdigest()
            self.assertIn(f"{expected}  RTrans-test.bin", sums)
            info = (out / "BUILD-INFO-windows.txt").read_text(encoding="utf-8")
            self.assertIn("version: 0.9.42", info)
            self.assertIn("commit: " + "a" * 40, info)

    def test_prints_vietnamese_under_cp1252_stdout(self):
        """Mô phỏng console Windows cp1252: print tiếng Việt không được vỡ.

        Regression: Build Windows publish fail ở print("Đã ghi ... và ...")
        với UnicodeEncodeError vì stdout cp1252.
        """
        with tempfile.TemporaryDirectory() as tmp:
            asset = Path(tmp) / "RTrans-windows-x64-setup.exe"
            asset.write_bytes(b"fake installer")
            out = Path(tmp) / "out-pc"
            raw_out, raw_err = io.BytesIO(), io.BytesIO()
            fake_out = io.TextIOWrapper(raw_out, encoding="cp1252")
            fake_err = io.TextIOWrapper(raw_err, encoding="cp1252")
            old_out, old_err = sys.stdout, sys.stderr
            sys.stdout, sys.stderr = fake_out, fake_err
            try:
                rc = release_checksums.main(
                    [
                        "--platform", "windows",
                        "--version", "0.9.11",
                        "--commit", "c" * 40,
                        "--out-dir", str(out),
                        str(asset),
                    ]
                )
                # Đường lỗi cũng in tiếng Việt ra stderr.
                rc_missing = release_checksums.main(
                    [
                        "--platform", "windows",
                        "--version", "0.9.11",
                        "--commit", "c" * 40,
                        "--out-dir", str(out),
                        str(Path(tmp) / "khong-co.exe"),
                    ]
                )
                fake_out.flush()
                fake_err.flush()
            finally:
                sys.stdout, sys.stderr = old_out, old_err
            self.assertEqual(rc, 0)
            self.assertEqual(rc_missing, 2)
            self.assertIn("Đã ghi", raw_out.getvalue().decode("utf-8"))
            self.assertIn("Lỗi", raw_err.getvalue().decode("utf-8"))
            self.assertTrue((out / "SHA256SUMS-windows.txt").is_file())
            self.assertTrue((out / "BUILD-INFO-windows.txt").is_file())

    def test_missing_file_fails(self):
        with tempfile.TemporaryDirectory() as tmp:
            rc = release_checksums.main(
                [
                    "--platform", "linux",
                    "--version", "0.9.1",
                    "--commit", "b" * 40,
                    "--out-dir", tmp,
                    str(Path(tmp) / "nope.bin"),
                ]
            )
            self.assertEqual(rc, 2)


if __name__ == "__main__":
    unittest.main()
