"""Chống tái phát lỗi encoding Windows (run 52661687921).

Bước publish của windows.yml đọc version bằng
``json.load(open('package.json'))`` không chỉ định encoding; trên
Windows Python mặc định cp1252 trong khi package.json chứa tiếng
Việt UTF-8 nên văng UnicodeDecodeError. Mọi lần đọc file text trong
workflow phải ép encoding='utf-8'.
"""

import json
import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
WORKFLOWS = ROOT / ".github" / "workflows"

# open(...) ở chế độ text: không có mode nhị phân ('rb'/'wb'/...) và
# không có encoding= trong cùng lời gọi.
OPEN_CALL = re.compile(r"open\(([^)]*)\)")


def text_opens_without_encoding(source: str) -> list[str]:
    bad = []
    for match in OPEN_CALL.finditer(source):
        args = match.group(1)
        if "encoding" in args:
            continue
        if re.search(r"""['"][rwxa+]*b[rwxa+]*['"]""", args):
            continue  # chế độ nhị phân, encoding không áp dụng
        bad.append(match.group(0))
    return bad


class WorkflowEncodingTest(unittest.TestCase):
    def test_workflows_read_text_with_utf8(self):
        offenders = {}
        for workflow in sorted(WORKFLOWS.glob("*.yml")):
            bad = text_opens_without_encoding(
                workflow.read_text(encoding="utf-8")
            )
            if bad:
                offenders[workflow.name] = bad
        self.assertEqual(offenders, {})

    def test_package_json_readable_as_utf8(self):
        # package.json chứa tiếng Việt; đọc UTF-8 phải lấy được version
        # kể cả khi encoding mặc định của hệ thống là cp1252 (Windows).
        with open(ROOT / "package.json", encoding="utf-8") as handle:
            data = json.load(handle)
        self.assertIn("version", data)


if __name__ == "__main__":
    unittest.main()
