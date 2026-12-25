#!/usr/bin/env python3
"""Đóng gói giọng offline thành zip tải thủ công như gói từ điển.

Mỗi gói một file `r-trans-<id>.zip` chứa `voice-pack.json` + archive model
(+ lexicon phụ), kèm `voices-manifest.json` (tên, ngôn ngữ, dung lượng,
SHA-256 của zip, nguồn, giấy phép, link tải trực tiếp). Đăng lên release
cố định `voices` của duyhien94k/R-Trans; app nhập zip qua nút
"Nhập gói giọng từ file zip" và kiểm SHA-256 từng file bên trong theo
danh mục ghim sẵn trong src-tauri/src/voice.rs (giữ hai nơi khớp nhau).

Model gốc tải từ release `tts-models` của sherpa-onnx (k2-fsa), kiểm
SHA-256 trước khi đóng zip. Dùng: python3 scripts/build_voice_release.py
[--out voices/release] [--cache voices/cache]
"""

import argparse
import hashlib
import json
import os
import sys
import tarfile
import time
import urllib.request
import zipfile

BASE = "https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models"
RELEASE_BASE = "https://github.com/duyhien94k/R-Trans/releases/download/voices"

# Khớp PACKS trong src-tauri/src/voice.rs.
PACKS = [
    {
        "id": "voice-vi",
        "name": "Giọng tiếng Việt (Piper vais1000)",
        "locales": ["vi-VN"],
        "archive": "vits-piper-vi_VN-vais1000-medium-int8.tar.bz2",
        "sha256": "60e8b82a27cfb9bfa527f5789f0879d02ec73a7397659973b937c823c326d5dd",
        "extra": ("lexicon-vi.txt", "c9ba2697952d3bc68d3edb4faa83e6ba93d1d7ec799ee18db1c7b89d4163cddb"),
        "license": "Dataset VAIS-1000 CC BY 4.0 (xem DATA_SOURCES.md về chuỗi fine-tune)",
        "source": "Piper voices / sherpa-onnx tts-models",
    },
    {
        "id": "voice-en-gb",
        "name": "Giọng Anh-Anh (Piper cori)",
        "locales": ["en-GB"],
        "archive": "vits-piper-en_GB-cori-medium-int8.tar.bz2",
        "sha256": "169ca8aff3adb271f009a4924c99928a811dbf2b52eaca2dbb460e8c34478c93",
        "extra": ("lexicon-en-us.txt", "8b67ae549a465eee78f92ecb74644ad90c3c58ce65f19c68baf85878a10ef73a"),
        "license": "LibriVox public domain, trained from scratch",
        "source": "Piper voices / sherpa-onnx tts-models",
    },
    {
        "id": "voice-en-us",
        "name": "Giọng Anh-Mỹ (Piper kristin)",
        "locales": ["en-US"],
        "archive": "vits-piper-en_US-kristin-medium-int8.tar.bz2",
        "sha256": "16289d7ee8e6b2311a0a0af6531a55f498f82499644a1bb6fddb991fe6fa950c",
        "extra": ("lexicon-en-us.txt", "8b67ae549a465eee78f92ecb74644ad90c3c58ce65f19c68baf85878a10ef73a"),
        "license": "LibriVox public domain, trained from scratch",
        "source": "Piper voices / sherpa-onnx tts-models",
    },
    {
        "id": "voice-zh",
        "name": "Giọng tiếng Trung (Piper chaowen)",
        "locales": ["zh-CN"],
        "archive": "vits-piper-zh_CN-chaowen-medium-int8.tar.bz2",
        "sha256": "f5f7c8628427fbb259ea4b7ec1a9a822a0c04e3f267071f0abfa0610371d9e0c",
        "extra": None,
        "license": "OHF-Voice CC0 (xem DATA_SOURCES.md về chuỗi fine-tune)",
        "source": "Piper voices / sherpa-onnx tts-models",
    },
    {
        "id": "voice-ja-ko",
        "name": "Giọng Nhật + Hàn (Supertonic 3)",
        "locales": ["ja-JP", "ko-KR"],
        "archive": "sherpa-onnx-supertonic-3-tts-int8-2026-05-11.tar.bz2",
        "sha256": "82fa96f91c4ef8abaae3a14a3f4153facf88bed821d1f7331cec2700f432c427",
        "extra": None,
        "license": "Supertonic 3 © 2026 Supertone Inc. — BigScience OpenRAIL-M (kèm giới hạn sử dụng, xem DATA_SOURCES.md)",
        "source": "Supertone / sherpa-onnx tts-models",
    },
]


# Gói bộ máy đọc giọng Android (tách khỏi APK cho nhẹ): chỉ 2 thư viện
# cần thiết từ archive Android chính thức của sherpa-onnx v2.0.4.
# Khớp ENGINE_FILES trong src-tauri/src/voice.rs.
ENGINE = {
    "id": "voice-engine-android-arm64",
    "name": "Bộ máy đọc giọng offline (Android)",
    "version": "2.0.4",
    "archive": "sherpa-onnx-v2.0.4-android.tar.bz2",
    "archiveUrl": "https://github.com/k2-fsa/sherpa-onnx/releases/download/v2.0.4/sherpa-onnx-v2.0.4-android.tar.bz2",
    "archiveSha256": "f173fd0253aba5a2258816a72dc2789e34f9a7ac27d29994e347adb9bdfe7305",
    "files": [
        ("libonnxruntime.so", "33847ad43bffe204699fd4a27f7f3603452a8cdaf2f9a44983a0bc31ffcf2da1"),
        ("libsherpa-onnx-c-api.so", "bec2eeb657c96ed3bc50c309f7b3b7056d388d3cdc657f9404905f9069553751"),
    ],
    "license": "sherpa-onnx Apache-2.0, ONNX Runtime MIT",
    "source": "k2-fsa/sherpa-onnx v2.0.4 (archive Android chính thức)",
}


def sha256_file(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def download_verified(name, expected_sha, cache_dir, url=None):
    dest = os.path.join(cache_dir, name)
    if os.path.isfile(dest) and sha256_file(dest) == expected_sha:
        print(f"cache OK {name}")
        return dest
    url = url or f"{BASE}/{name}"
    last_err = None
    for attempt in range(1, 6):
        try:
            print(f"tải {url} (lần {attempt})")
            req = urllib.request.Request(url, headers={"User-Agent": "R-Trans"})
            with urllib.request.urlopen(req, timeout=120) as resp, open(dest, "wb") as out:
                while True:
                    chunk = resp.read(1 << 20)
                    if not chunk:
                        break
                    out.write(chunk)
            if sha256_file(dest) != expected_sha:
                raise ValueError(f"SHA-256 không khớp cho {name}")
            return dest
        except Exception as e:  # mạng chập chờn: thử lại
            last_err = e
            print(f"  lỗi: {e}", file=sys.stderr)
            time.sleep(5 * attempt)
    raise SystemExit(f"Không tải được {name}: {last_err}")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default="voices/release")
    ap.add_argument("--cache", default="voices/cache")
    args = ap.parse_args()
    os.makedirs(args.out, exist_ok=True)
    os.makedirs(args.cache, exist_ok=True)

    manifest_packs = []
    for pack in PACKS:
        files = [(pack["archive"], pack["sha256"])]
        if pack["extra"]:
            files.append(pack["extra"])
        paths = [download_verified(name, sha, args.cache) for name, sha in files]

        meta = {
            "id": pack["id"],
            "name": pack["name"],
            "locales": pack["locales"],
            "archive": pack["archive"],
            "sha256": pack["sha256"],
            "extraFile": pack["extra"][0] if pack["extra"] else None,
            "extraSha256": pack["extra"][1] if pack["extra"] else None,
            "license": pack["license"],
            "source": pack["source"],
        }
        zip_name = f"r-trans-{pack['id']}.zip"
        zip_path = os.path.join(args.out, zip_name)
        # Archive đã nén sẵn (tar.bz2): zip stored cho nhanh, không nén lại.
        with zipfile.ZipFile(zip_path, "w", zipfile.ZIP_STORED) as z:
            z.writestr("voice-pack.json", json.dumps(meta, ensure_ascii=False, indent=2))
            for (name, _sha), path in zip(files, paths):
                z.write(path, name)
        size = os.path.getsize(zip_path)
        manifest_packs.append(
            {
                **meta,
                "file": zip_name,
                "url": f"{RELEASE_BASE}/{zip_name}",
                "sizeBytes": size,
                "zipSha256": sha256_file(zip_path),
            }
        )
        print(f"xong {zip_name} {size} byte")

    # Đóng zip bộ máy giọng Android.
    archive_path = download_verified(
        ENGINE["archive"], ENGINE["archiveSha256"], args.cache, url=ENGINE["archiveUrl"]
    )
    engine_meta = {
        "id": ENGINE["id"],
        "name": ENGINE["name"],
        "version": ENGINE["version"],
        "files": [{"name": n, "sha256": h} for n, h in ENGINE["files"]],
        "license": ENGINE["license"],
        "source": ENGINE["source"],
    }
    engine_zip_name = "r-trans-voice-engine-android-arm64.zip"
    engine_zip_path = os.path.join(args.out, engine_zip_name)
    with tarfile.open(archive_path, "r:bz2") as tar, zipfile.ZipFile(
        engine_zip_path, "w", zipfile.ZIP_DEFLATED, compresslevel=9
    ) as z:
        z.writestr("engine.json", json.dumps(engine_meta, ensure_ascii=False, indent=2))
        for name, expected_sha in ENGINE["files"]:
            member = tar.extractfile(f"./jniLibs/arm64-v8a/{name}")
            if member is None:
                raise SystemExit(f"Archive bộ máy thiếu {name}")
            data = member.read()
            if hashlib.sha256(data).hexdigest() != expected_sha:
                raise SystemExit(f"SHA-256 không khớp cho {name} trong archive bộ máy")
            z.writestr(name, data)
    engine_size = os.path.getsize(engine_zip_path)
    print(f"xong {engine_zip_name} {engine_size} byte")

    manifest = {
        "version": 2,
        "engine": {
            **engine_meta,
            "file": engine_zip_name,
            "url": f"{RELEASE_BASE}/{engine_zip_name}",
            "sizeBytes": engine_size,
            "zipSha256": sha256_file(engine_zip_path),
        },
        "generatedBy": "scripts/build_voice_release.py",
        "packs": manifest_packs,
    }
    with open(os.path.join(args.out, "voices-manifest.json"), "w", encoding="utf-8") as f:
        json.dump(manifest, f, ensure_ascii=False, indent=2)
    print(f"manifest {len(manifest_packs)} gói -> {args.out}/voices-manifest.json")


if __name__ == "__main__":
    main()
