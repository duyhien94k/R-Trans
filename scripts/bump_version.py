#!/usr/bin/env python3
"""Nâng phiên bản build tự động trong CI (không commit ngược vào repo).

Dùng: python3 scripts/bump_version.py <run_number>
Phiên bản build = "<major>.<minor>.<run_number>" với major/minor lấy từ
package.json hiện tại (vd repo 0.9.0 + run 42 -> 0.9.42; repo 0.10.0 +
run 7 -> 0.10.7), không còn ghim cứng 0.9.

Cập nhật:
- package.json, src-tauri/tauri.conf.json, src-tauri/Cargo.toml
- src-tauri/gen/android/app/tauri.properties (versionCode + versionName)
- GITHUB_ENV (nếu có): VITE_APP_VERSION + VITE_GIT_SHA để giao diện hiển
  thị đúng version/commit của bản build trong mục Về R-Trans.
"""
import json
import os
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def ensure_utf8_stdio() -> None:
    """Ép stdout/stderr sang UTF-8, tránh UnicodeEncodeError trên Windows
    (console mặc định cp1252) khi log chứa tiếng Việt."""
    for stream in (sys.stdout, sys.stderr):
        reconfigure = getattr(stream, "reconfigure", None)
        if reconfigure is None:
            continue
        try:
            reconfigure(encoding="utf-8", errors="replace")
        except (ValueError, OSError):
            pass


def build_version(base_version: str, run_number: int) -> str:
    parts = base_version.lstrip("v").split(".")
    major = parts[0] if parts and parts[0].isdigit() else "0"
    minor = parts[1] if len(parts) > 1 and parts[1].isdigit() else "0"
    return f"{major}.{minor}.{run_number}"


def main() -> None:
    ensure_utf8_stdio()
    run_number = int(sys.argv[1])
    package = json.loads((ROOT / "package.json").read_text(encoding="utf-8"))
    version = build_version(str(package.get("version", "0.9.0")), run_number)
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

    github_env = os.environ.get("GITHUB_ENV")
    if github_env:
        with open(github_env, "a", encoding="utf-8") as handle:
            handle.write(f"VITE_APP_VERSION={version}\n")
            sha = os.environ.get("GITHUB_SHA", "")
            if sha:
                handle.write(f"VITE_GIT_SHA={sha}\n")

    print(f"Bumped build version -> {version} (Android versionCode={version_code})")


if __name__ == "__main__":
    main()
