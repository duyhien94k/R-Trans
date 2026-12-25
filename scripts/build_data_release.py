#!/usr/bin/env python3
"""Đóng 10 pack + manifest.json cho release dữ liệu cố định `data`.

Chế độ đầy đủ (--full-dir <thư mục>): đọc <lang_pair>.jsonl do
scripts/build_full_data.py sinh (dữ liệu thật từ nguồn mở) + SOURCES.json
(nguồn/giấy phép từng gói) trong cùng thư mục. Không có --full-dir thì
đóng pack mẫu như cũ.

Đọc data/sample-multilingual.jsonl (mục tự viết), tách theo lang_pair
thành 10 pack (en-GB↔vi, en-US↔vi, zh↔vi, ja↔vi, ko↔vi), đóng từng pack
bằng scripts/build_pack.py, rồi tạo manifest.json mà app đọc để tải pack
theo nhu cầu (sha256 là của file .zip tải về).

Kết quả trong --out (mặc định data/release):
  manifest.json + <pack-id>-<version>.zip (10 file)
để đăng lên GitHub Release tag `data`:
  https://github.com/duyhien94k/R-Trans/releases/download/data/manifest.json

LƯU Ý: đây là pack MẪU chỉ để thử luồng tải/cài/tra offline. Dữ liệu đầy đủ
(FVDP/CVDICT/JMdict/KRDICT) đóng gói sau theo DATA_SOURCES.md, kiểm tra
giấy phép trước khi phân phối.
"""
import argparse
import gzip
import hashlib
import json
import subprocess
import sys
import tempfile
from collections import OrderedDict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
RELEASE_TAG = "data"
BASE_URL = f"https://github.com/duyhien94k/R-Trans/releases/download/{RELEASE_TAG}"

# lang_pair -> (pack id, tên hiển thị)
PACKS = OrderedDict(
    [
        ("en-GB-vi", ("en-gb-vi", "Anh-Anh → Việt (mẫu)")),
        ("vi-en-GB", ("vi-en-gb", "Việt → Anh-Anh (mẫu)")),
        ("en-US-vi", ("en-us-vi", "Anh-Mỹ → Việt (mẫu)")),
        ("vi-en-US", ("vi-en-us", "Việt → Anh-Mỹ (mẫu)")),
        ("zh-vi", ("zh-vi", "Trung → Việt (mẫu)")),
        ("vi-zh", ("vi-zh", "Việt → Trung (mẫu)")),
        ("ja-vi", ("ja-vi", "Nhật → Việt (mẫu)")),
        ("vi-ja", ("vi-ja", "Việt → Nhật (mẫu)")),
        ("ko-vi", ("ko-vi", "Hàn → Việt (mẫu)")),
        ("vi-ko", ("vi-ko", "Việt → Hàn (mẫu)")),
    ]
)


def sha256_of(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--input", default=str(ROOT / "data" / "sample-multilingual.jsonl"))
    ap.add_argument("--full-dir", default=None,
                    help="Thư mục JSONL dữ liệu đầy đủ (<lang_pair>.jsonl + SOURCES.json)")
    ap.add_argument("--version", default=None, help="Phiên bản pack (mặc định: đầy đủ 1.0.0, mẫu 0.2.0)")
    ap.add_argument("--out", default=str(ROOT / "data" / "release"))
    ap.add_argument(
        "--base-url",
        default=BASE_URL,
        help="Tiền tố URL trong manifest (mặc định release data; PWA dùng 'data' tương đối cùng trang)",
    )
    args = ap.parse_args()

    if args.version is None:
        args.version = "1.0.0" if args.full_dir else "0.2.0"
    sources = {}
    grouped: dict[str, list[str]] = {pair: [] for pair in PACKS}
    if args.full_dir:
        full_dir = Path(args.full_dir)
        sources_path = full_dir / "SOURCES.json"
        if sources_path.is_file():
            sources = json.loads(sources_path.read_text(encoding="utf-8"))
        for pair in PACKS:
            path = full_dir / f"{pair}.jsonl"
            if not path.is_file():
                sys.exit(f"Thiếu file dữ liệu đầy đủ {path}")
            with path.open(encoding="utf-8") as f:
                grouped[pair] = [line.strip() for line in f if line.strip()]
    else:
        with Path(args.input).open(encoding="utf-8") as f:
            for line in f:
                line = line.strip()
                if not line:
                    continue
                pair = json.loads(line).get("lang_pair", "")
                if pair not in grouped:
                    sys.exit(f"lang_pair lạ trong dữ liệu mẫu: {pair!r}")
                grouped[pair].append(line)

    out_dir = Path(args.out)
    out_dir.mkdir(parents=True, exist_ok=True)
    manifest_packs = []
    total = 0
    with tempfile.TemporaryDirectory() as tmp:
        tmp_dir = Path(tmp)
        for pair, (pack_id, name) in PACKS.items():
            if args.full_dir:
                name = name.replace(" (mẫu)", "")
            lines = grouped[pair]
            if not lines:
                sys.exit(f"Không có mục nào cho {pair}")
            total += len(lines)
            jsonl = tmp_dir / f"{pack_id}.jsonl"
            jsonl.write_text("\n".join(lines) + "\n", encoding="utf-8")
            pack_out = tmp_dir / pack_id
            subprocess.run(
                [
                    sys.executable,
                    str(ROOT / "scripts" / "build_pack.py"),
                    str(jsonl),
                    "--id", pack_id,
                    "--name", name,
                    "--lang-pair", pair,
                    "--version", args.version,
                    "--out", str(pack_out),
                ],
                check=True,
                capture_output=True,
                text=True,
            )
            zip_name = f"{pack_id}-{args.version}.zip"
            zip_src = pack_out / zip_name
            zip_dst = out_dir / zip_name
            zip_dst.write_bytes(zip_src.read_bytes())
            # Bản entries JSON cho PWA (trình duyệt không đọc SQLite pack):
            # cùng nội dung mục từ, PWA tải về lưu IndexedDB tra offline.
            # Entries JSON nén gzip: gói đầy đủ hàng trăm nghìn mục,
            # JSON thô quá nặng cho PWA/GitHub Pages.
            entries_name = f"{pack_id}-{args.version}.entries.json.gz"
            entries = [json.loads(line) for line in lines]
            entries_dst = out_dir / entries_name
            payload = json.dumps(
                {"id": pack_id, "name": name, "langPair": pair,
                 "version": args.version, "entries": entries},
                ensure_ascii=False,
            ).encode("utf-8")
            entries_dst.write_bytes(gzip.compress(payload, compresslevel=9, mtime=0))
            manifest_packs.append(
                {
                    "id": pack_id,
                    "name": name,
                    "langPair": pair,
                    "version": args.version,
                    "entryCount": len(lines),
                    "sizeBytes": zip_dst.stat().st_size,
                    "url": f"{args.base_url}/{zip_name}",
                    "sha256": sha256_of(zip_dst),
                    "entriesUrl": f"{args.base_url}/{entries_name}",
                    "entriesSha256": sha256_of(entries_dst),
                    **(
                        {
                            "source": sources.get(pair, {}).get("source", ""),
                            "license": sources.get(pair, {}).get("license", ""),
                        }
                        if args.full_dir
                        else {}
                    ),
                }
            )
            print(f"OK {pack_id}: {len(lines)} mục, {zip_dst.stat().st_size} bytes")

    manifest = {"packs": manifest_packs}
    manifest_path = out_dir / "manifest.json"
    manifest_path.write_text(
        json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    print(f"OK manifest: {len(manifest_packs)} pack, tổng {total} mục -> {manifest_path}")
    print(f"URL sau khi đăng release '{RELEASE_TAG}': {BASE_URL}/manifest.json")


if __name__ == "__main__":
    main()
