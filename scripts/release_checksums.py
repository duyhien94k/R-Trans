#!/usr/bin/env python3
"""Tạo SHA256SUMS-<platform>.txt và BUILD-INFO-<platform>.txt cho release.

Dùng trong CI khi đăng bản build lên GitHub Release để người dùng kiểm tra
file tải về đúng bản build nào (version + commit + ngày build) và checksum
có khớp không, kể cả khi release preview được cập nhật asset theo từng nền
tảng độc lập.

Ví dụ:
  python3 scripts/release_checksums.py --platform windows \
      --version 0.9.42 --commit <sha> --out-dir out-pc \
      out-pc/RTrans-windows-x64-setup.exe out-pc/RTrans-windows-x64.msi
"""
import argparse
import hashlib
import sys
from datetime import datetime, timezone
from pathlib import Path


def ensure_utf8_stdio() -> None:
    """Ép stdout/stderr sang UTF-8 để print tiếng Việt không vỡ trên Windows.

    Console Windows mặc định cp1252: print() chứa ký tự ngoài cp1252
    (vd "Đã ghi ... và ...") văng UnicodeEncodeError ở bước publish.
    errors="replace" để không bao giờ crash chỉ vì log.
    """
    for stream in (sys.stdout, sys.stderr):
        reconfigure = getattr(stream, "reconfigure", None)
        if reconfigure is None:
            continue
        try:
            reconfigure(encoding="utf-8", errors="replace")
        except (ValueError, OSError):
            pass


def sha256_of(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def main(argv: list[str] | None = None) -> int:
    ensure_utf8_stdio()
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--platform", required=True, help="android/windows/linux/macos")
    parser.add_argument("--version", required=True)
    parser.add_argument("--commit", required=True, help="Commit SHA đầy đủ của bản build")
    parser.add_argument("--out-dir", default=".", help="Thư mục ghi hai file kết quả")
    parser.add_argument("files", nargs="+", help="File asset cần tính checksum")
    args = parser.parse_args(argv)

    out_dir = Path(args.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    lines = []
    for raw in args.files:
        path = Path(raw)
        if not path.is_file():
            print(f"Lỗi: không thấy file {path}", file=sys.stderr)
            return 2
        lines.append(f"{sha256_of(path)}  {path.name}")

    sums_path = out_dir / f"SHA256SUMS-{args.platform}.txt"
    sums_path.write_text("\n".join(lines) + "\n", encoding="utf-8")

    built_at = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    info_path = out_dir / f"BUILD-INFO-{args.platform}.txt"
    info_path.write_text(
        "\n".join(
            [
                f"platform: {args.platform}",
                f"version: {args.version}",
                f"commit: {args.commit}",
                f"built_at_utc: {built_at}",
                "signing: preview builds are not commercially code-signed; "
                "verify SHA256SUMS before installing",
                "files:",
                *[f"  - {line.split('  ', 1)[1]}" for line in lines],
                "",
            ]
        ),
        encoding="utf-8",
    )
    print(f"Đã ghi {sums_path} và {info_path}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
