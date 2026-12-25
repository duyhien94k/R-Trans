<p align="center"><img src="public/logo-light.png" alt="R-Trans — Dictionary & Translation" width="420"></p>

# R-Trans — Từ Điển Offline

Ứng dụng tra cứu từ điển và dịch thuật cho **Android, Windows, Linux, macOS và
trình duyệt (PWA)**, viết bằng **Rust + Tauri v2 + React/TypeScript**.
Ngôn ngữ: **Anh-Anh, Anh-Mỹ, Trung, Nhật, Hàn** — mỗi ngôn ngữ tra hai chiều
với tiếng Việt (10 gói dữ liệu).

App **không đóng gói sẵn dữ liệu** để nhẹ máy: cần ngôn ngữ nào thì vào
**Gói dữ liệu** tải gói đó về (kiểm SHA-256 trước khi cài, xoá được khi không
dùng). Chưa tải gói nào app vẫn mở bình thường và tab Dịch dùng được ngay.

## Tải về / dùng ngay

Build tự động từ nhánh `main` trên GitHub Actions, đăng công khai tại release
[preview](https://github.com/duyhien94k/R-Trans/releases/tag/preview):

| Nền tảng | Link |
|---|---|
| **PWA (dùng ngay trên trình duyệt)** | **https://duyhien94k.github.io/R-Trans/** |
| Android (APK) | https://github.com/duyhien94k/R-Trans/releases/download/preview/RTrans-preview.apk |
| Windows (cài đặt) | https://github.com/duyhien94k/R-Trans/releases/download/preview/RTrans-windows-x64-setup.exe |
| Windows (MSI) | https://github.com/duyhien94k/R-Trans/releases/download/preview/RTrans-windows-x64.msi |
| macOS (Intel + Apple Silicon) | https://github.com/duyhien94k/R-Trans/releases/download/preview/RTrans-macos-universal.dmg |
| Linux (AppImage) | https://github.com/duyhien94k/R-Trans/releases/download/preview/RTrans-linux-x86_64.AppImage |
| Linux (Debian/Ubuntu .deb) | https://github.com/duyhien94k/R-Trans/releases/download/preview/RTrans-linux-x86_64.deb |

**Mở lần đầu (bản preview chưa ký số thương mại):**

- Windows: SmartScreen cảnh báo → *More info → Run anyway*.
- macOS: chuột phải vào app → *Open*, hoặc chạy
  `xattr -dr com.apple.quarantine "/Applications/R-Trans.app"`.
- Linux AppImage: `chmod +x RTrans-linux-x86_64.AppImage` rồi chạy.
- Android: APK ký debug; máy báo khác chữ ký thì gỡ bản cũ trước khi cài.
- PWA: mở link, vào **Gói dữ liệu** tải gói cần dùng (lưu trong trình duyệt,
  tra offline được), dùng nút cài đặt ứng dụng của trình duyệt để thêm vào
  màn hình chính.

## Tính năng

- **Tra cứu offline** theo gói đã tải: khớp chính xác → tiền tố → chứa trong
  từ → tìm trong nghĩa/ví dụ; lọc theo ngôn ngữ đang chọn hoặc tra tất cả.
- **Tìm không dấu** (`tu dien` → `từ điển`) và **tra theo cách đọc**: pinyin
  `ni hao` → 你好, romaji/kana, romanization, giản/phồn thể, `color` ↔ `colour`.
- Giao diện sáng/tối (logo/icon tự đổi theo theme): điện thoại/PWA thanh dưới
  **Từ điển · Dịch thuật · Flashcard · Cá nhân**; PC sidebar trái, màn rộng
  hiện hai cột Dịch văn bản | Chi tiết từ điển. Không tài khoản, không bản Pro.
- Màn Từ điển: chọn cặp ngôn ngữ có cờ + đảo chiều, **Từ của ngày** từ gói đã
  cài, tra cứu gần đây, lối tắt giọng nói (máy hỗ trợ nhận diện)/hội thoại/
  flashcard/gói dữ liệu.
- Chi tiết mục từ: phiên âm/cách đọc, từ loại, nghĩa đánh số, tab
  Định nghĩa/Ví dụ/Đồng nghĩa/Liên quan (đồng nghĩa, trái nghĩa, họ từ, cụm
  thành ngữ khi gói dữ liệu có — schema pack v3, vẫn đọc pack v1/v2); nút đọc
  phát âm đúng giọng theo ngôn ngữ (en-GB/en-US/zh-CN/ja-JP/ko-KR/vi-VN):
  ưu tiên gói giọng offline tải riêng trong Cá nhân/Cài đặt (Piper cho
  Việt/Anh/Trung, Supertonic 3 cho Nhật+Hàn, kiểm SHA-256), thiếu gói thì
  giọng hệ thống đúng locale, máy thiếu giọng thì đọc online dự phòng. Lịch sử, yêu thích.
- **Gói giọng tải thủ công như gói từ điển:** mỗi ngôn ngữ một file zip ở
  release [`voices`](https://github.com/duyhien94k/R-Trans/releases/tag/voices)
  (Việt `r-trans-voice-vi.zip`, Anh-Anh `r-trans-voice-en-gb.zip`, Anh-Mỹ
  `r-trans-voice-en-us.zip`, Trung `r-trans-voice-zh.zip`, Nhật+Hàn
  `r-trans-voice-ja-ko.zip`), danh mục dung lượng/SHA-256/nguồn/giấy phép ở
  [`voices-manifest.json`](https://github.com/duyhien94k/R-Trans/releases/download/voices/voices-manifest.json).
  Tải zip bằng trình duyệt, trong app vào **Cá nhân/Cài đặt → Gói giọng nói
  offline → Nhập gói giọng từ file zip**, app kiểm SHA-256 rồi cài; tắt mạng
  vẫn nghe được. Cũng tải tự động ngay trong app như trước.
- **Flashcard ôn lặp lại:** thêm từ chi tiết từ/sổ từ/yêu thích hoặc tự tạo,
  lật thẻ, Đã nhớ/Chưa nhớ theo lịch 1·3·7·14·30·60 ngày, lưu trên máy cả
  app lẫn PWA, xuất CSV/Anki TSV.
- **Dịch thuật:** nhập/dán văn bản (đếm ký tự), mic giọng nói khi máy hỗ trợ,
  tự nhận diện ngôn ngữ nguồn; từ/cụm khớp từ điển dịch **offline**, còn lại
  dịch **online** — mặc định **Google Dịch**, Google bị giới hạn tần suất/lỗi
  mạng thì tự dự phòng **MyMemory** miễn phí, hoặc dùng nhà cung cấp
  OpenAI-compatible của riêng bạn (mục **Cài đặt**). Kết quả luôn ghi nhãn
  Offline/Online + nhà cung cấp; nghe, sao chép, lưu sổ từ, chia sẻ.
  **Sổ tay đàm thoại** Giao tiếp/Du lịch/Công việc/Học tập với câu mẫu song
  ngữ bấm là dịch/nghe, kèm lịch sử dịch.
- **PC:** khay hệ thống (Windows/macOS), phím tắt toàn cục Dịch để đọc/Dịch
  thay thế, popup dịch vùng đang chọn; Windows có nút nổi Đọc/Thay thế cạnh
  vùng chọn và thay thế trực tiếp trong ô sửa được (kiểm tra lại cửa sổ/nội
  dung trước khi thay, không tự Enter).
- **Android:** chọn chữ ở app khác → menu dịch mở thẳng tab Dịch; chia sẻ văn
  bản sang app; bong bóng nổi "Dịch" tùy chọn (mặc định tắt, bật trong
  mục Cài đặt).

## Gói dữ liệu

Một pack là SQLite `pack.db` (bảng `meta`, `entries`, `entry_aliases`, chỉ mục
FTS5), đóng gói `.zip` chứa `pack.db` + `manifest.json`, hoặc `.db` trực tiếp.
App đọc manifest tại
`https://github.com/duyhien94k/R-Trans/releases/download/data/manifest.json`
(đổi được trong màn Gói dữ liệu), kiểm SHA-256 của file tải về rồi mới cài;
cũng import được file pack từ máy.

> ⚠️ Gói hiện tại là **dữ liệu mẫu ít mục** (132 mục tự viết tách thành 10
> pack) để thử luồng tải/cài/tra offline, chưa phải từ điển đầy đủ. Nguồn dữ
> liệu thật và giấy phép từng ngôn ngữ: xem `DATA_SOURCES.md`. Tự đóng pack từ
> JSONL bằng `scripts/build_pack.py`.

## Chạy dev / build

Yêu cầu: Node 22, Rust stable, toolchain Tauri cho từng nền tảng
(https://tauri.app/start/prerequisites/).

```bash
npm ci
npm run build                                  # frontend -> dist/
cargo test --manifest-path src-tauri/Cargo.toml
npm run tauri dev                              # app desktop (dev)
npm run tauri build                            # đóng gói desktop
npm run tauri android build -- --apk --target aarch64   # APK Android
```

CI (`.github/workflows/build.yml`) build Android + Windows/Linux/macOS, đóng
gói dữ liệu lên release `data` và deploy PWA lên GitHub Pages mỗi lần push
`main`.

## Giấy phép

Mã nguồn theo file `LICENSE` trong repo. Dữ liệu từng gói theo giấy phép của
nguồn tương ứng — xem `DATA_SOURCES.md`.
