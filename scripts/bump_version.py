#!/usr/bin/env python3
"""Nâng phiên bản build tự động trong CI (không commit ngược vào repo).

Dùng: python3 scripts/bump_version.py <run_number>
Cập nhật:
- package.json ("version": "0.9.<run_number>")
- src-tauri/tauri.conf.json ("version": "0.9.<run_number>")
- src-tauri/Cargo.toml (version = "0.9.<run_number>")
- src-tauri/gen/android/app/tauri.properties (versionCode + versionName)
"""
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def main() -> None:
    run_number = int(sys.argv[1])
    version = f"0.9.{run_number}"
    version_code = 1000 + run_number

    for rel in ("package.json", "src-tauri/tauri.conf.json"):
        p = ROOT / rel
        data = json.loads(p.read_text(encoding="utf-8"))
        data["version"] = version
        p.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    cargo = ROOT / "src-tauri/Cargo.toml"
    text = cargo.read_text(encoding="utf-8")
    text = re.sub(r'^version = "[^"]+"', f'version = "{version}"', text, count=1, flags=re.M)
    cargo.write_text(text, encoding="utf-8")

    props = ROOT / "src-tauri/gen/android/app/tauri.properties"
    if props.parent.is_dir():
        props.write_text(
            f"tauri.android.versionCode={version_code}\ntauri.android.versionName={version}\n",
            encoding="utf-8",
        )

    print(f"Bumped build version -> {version} (Android versionCode={version_code})")


if __name__ == "__main__":
    main()
