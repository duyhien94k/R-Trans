"""Test cho scripts/release_checksums.py và scripts/bump_version.py."""

import hashlib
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
