<p align="center"><img src="public/logo-light.png" alt="R-Trans — Dictionary & Translation" width="380"></p>

# R-Trans — Từ Điển & Dịch Thuật Offline

Ứng dụng tra cứu từ điển và dịch thuật cho **Android, Windows, Linux, macOS và trình duyệt (PWA)**, xây dựng bằng **Rust + Tauri v2 + React/TypeScript**. Hỗ trợ **Anh-Anh, Anh-Mỹ, Trung, Nhật, Hàn** — mỗi ngôn ngữ tra hai chiều với tiếng Việt (10 gói dữ liệu thật từ nguồn mở, hơn **1 triệu mục từ**).

App **không đóng gói sẵn dữ liệu từ điển hay bộ máy giọng** để nhẹ máy (~10 MB APK). Cần gói nào thì tải gói đó trong app hoặc nhập file `.zip` tải thủ công (kiểm SHA-256 trước khi cài, xoá được bất cứ lúc nào).

## Tải về / Dùng ngay

Build tự động từ nhánh `main` và đăng công khai tại release [`preview`](https://github.com/duyhien94k/R-Trans/releases/tag/preview):

| Nền tảng | Link tải |
|---|---|
| **PWA (dùng ngay trên trình duyệt)** | **https://duyhien94k.github.io/R-Trans/** |
| Android (APK) | https://github.com/duyhien94k/R-Trans/releases/download/preview/RTrans-preview.apk |
| Windows (setup `.exe`) | https://github.com/duyhien94k/R-Trans/releases/download/preview/RTrans-windows-x64-setup.exe |
| Windows (`.msi`) | https://github.com/duyhien94k/R-Trans/releases/download/preview/RTrans-windows-x64.msi |
| macOS (Universal Intel + Apple Silicon) | https://github.com/duyhien94k/R-Trans/releases/download/preview/RTrans-macos-universal.dmg |
| Linux (AppImage) | https://github.com/duyhien94k/R-Trans/releases/download/preview/RTrans-linux-x86_64.AppImage |
| Linux (Debian/Ubuntu `.deb`) | https://github.com/duyhien94k/R-Trans/releases/download/preview/RTrans-linux-x86_64.deb |

**Lưu ý khi mở lần đầu (bản preview chưa ký số thương mại):**
- **Windows:** SmartScreen cảnh báo → chọn *More info → Run anyway*.
- **macOS:** chuột phải vào app → *Open*, hoặc chạy `xattr -dr com.apple.quarantine "/Applications/R-Trans.app"`.
- **Linux AppImage:** `chmod +x RTrans-linux-x86_64.AppImage` rồi chạy.
- **Android:** APK ký debug; nếu máy báo khác chữ ký hãy gỡ bản cũ trước khi cài.
- **PWA:** mở link trên trình duyệt, tải gói dữ liệu cần dùng (lưu trong IndexedDB để tra offline) và cài ra màn hình chính.

## Tính năng chính

- **Tra cứu offline đa chiều:** khớp chính xác → tiền tố → chứa trong từ → FTS5 trong nghĩa/ví dụ; hỗ trợ tìm không dấu (`tu dien` → `từ điển`) và cách đọc/alias (`ni hao` → 你好, kana/romaji, romanization, giản/phồn thể, `color` ↔ `colour`).
- **Chi tiết từ & Từ của ngày:** phiên âm, từ loại, nghĩa đánh số, tab Định nghĩa / Ví dụ / Đồng nghĩa / Liên quan (pack schema v3, tương thích ngược v1/v2), lịch sử, yêu thích.
- **Phát âm đúng ngôn ngữ (TTS):** ưu tiên **gói giọng offline** đã cài → giọng hệ thống đúng locale → đọc online dự phòng.
  - Gói giọng & bộ máy tải tại release [`voices`](https://github.com/duyhien94k/R-Trans/releases/tag/voices) (`voices-manifest.json`), hỗ trợ tải trực tiếp trong app hoặc nhập file `.zip` thủ công: Việt (Piper `vais1000`), Anh-Anh (`cori`), Anh-Mỹ (`kristin`), Trung (`chaowen`), Nhật+Hàn (Supertonic 3).
  - Android tách riêng bộ máy giọng `r-trans-voice-engine-android-arm64.zip` (~10,6 MB) để giữ APK gọn nhẹ. Bản PC tích hợp sẵn bộ máy tĩnh.
- **Dịch thuật lai (Offline-first):** từ/cụm khớp từ điển dịch offline; câu/đoạn dài dịch online qua **Google Dịch** (tự dự phòng **MyMemory** miễn phí khi lỗi/429) hoặc API **OpenAI-compatible** tự cấu hình. Luôn hiển thị nhãn `Offline`/`Online` và nhà cung cấp.
- **Flashcard & Sổ tay đàm thoại:** ôn lặp lại ngắt quãng theo lịch 1·3·7·14·30·60 ngày, thêm từ chi tiết từ/sổ từ/yêu thích/tự tạo, xuất CSV và Anki TSV. Sổ tay đàm thoại mẫu theo chủ đề (Giao tiếp, Du lịch, Công việc, Học tập).
- **Giao diện sáng/tối:** logo và icon tự đổi theo theme; mobile/PWA có thanh điều hướng dưới (**Từ điển · Dịch thuật · Flashcard · Cá nhân**); desktop có sidebar và chế độ hai cột rộng.
- **Tiện ích nền tảng:**
  - **PC:** khay hệ thống (Windows/macOS), phím tắt toàn cục Dịch để đọc / Dịch thay thế, popup dịch nhanh; Windows hỗ trợ nút nổi và thay thế an toàn trong ô sửa được.
  - **Android:** menu chọn chữ (`PROCESS_TEXT`), chia sẻ văn bản (`SEND`), bong bóng nổi tùy chọn (mặc định tắt, nhấn giữ để tắt).

## Gói dữ liệu

Mỗi gói là một file SQLite `pack.db` (`meta`, `entries`, `entry_aliases`, FTS5) đóng trong `.zip` kèm `manifest.json`. Manifest mặc định:
`https://github.com/duyhien94k/R-Trans/releases/download/data/manifest.json`

Dữ liệu dựng từ nguồn mở (Wiktionary/kaikki.org, VNEDICT, CVDICT/CC-CEDICT, KRDICT, JMdict/KANJIDIC) qua `scripts/build_full_data.py` và `scripts/build_data_release.py`. Chi tiết nguồn và giấy phép từng gói xem [DATA_SOURCES.md](DATA_SOURCES.md).

## Phát triển & Build

Yêu cầu: **Node.js 22**, **Rust stable**, và toolchain [Tauri v2](https://tauri.app/start/prerequisites/).

```bash
npm ci
npm run build                                        # Build frontend -> dist/
cargo test --manifest-path src-tauri/Cargo.toml      # Chạy test Rust
npm run tauri dev                                    # Chạy app desktop (dev)
npm run tauri build                                  # Đóng gói desktop
npm run tauri android build -- --apk --target aarch64 # Build APK Android
```

## GitHub Actions (CI/CD tách riêng từng hệ)

Mỗi nền tảng và thành phần dữ liệu có một workflow độc lập trong `.github/workflows/` — có thể chạy tay từng cái (`workflow_dispatch`) hoặc tự kích hoạt khi có thay đổi đúng thư mục (`paths:`), kèm `concurrency` để tự hủy run cũ khi push liên tiếp:

| Workflow | File | Mục đích |
|---|---|---|
| Build Android APK | `.github/workflows/android.yml` | Build APK `aarch64` và đăng lên release `preview` |
| Build Windows | `.github/workflows/windows.yml` | Build `.exe` / `.msi` và đăng lên release `preview` |
| Build Linux | `.github/workflows/linux.yml` | Build `.AppImage` / `.deb` và đăng lên release `preview` |
| Build macOS | `.github/workflows/macos.yml` | Build `.dmg` universal và đăng lên release `preview` |
| Deploy PWA (GitHub Pages) | `.github/workflows/pages.yml` | Build PWA kèm gói dữ liệu và deploy GitHub Pages |
| Build Data Packs | `.github/workflows/data.yml` | Dựng 10 gói từ điển thật và đăng lên release `data` |
| Build Voice Packs | `.github/workflows/voices.yml` | Đóng gói `.zip` giọng offline + bộ máy Android lên release `voices` |

## Giấy phép

Mã nguồn theo file [LICENSE](LICENSE). Dữ liệu từ điển và mô hình giọng nói tuân theo giấy phép của từng nguồn gốc — xem [DATA_SOURCES.md](DATA_SOURCES.md).
