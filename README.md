# Từ Điển Offline

Ứng dụng tra cứu từ điển cho **PC (Windows/Linux/macOS) + mobile (Android, sẵn sàng iOS)**,
viết bằng **Rust + Tauri v2 + React/TypeScript/Tailwind**. Dữ liệu từ điển nằm **offline trên máy**
theo từng **gói dữ liệu (data pack)** tải về hoặc import từ file — tra cứu không cần mạng.
Dự án riêng, không đụng CCTV-Manager / HVAC-NOTE.

**Kiến trúc lai offline-first (không phải offline-only):** tra từ và dịch cơ bản dùng
gói dữ liệu (và mô hình dịch) trên máy; tính năng vốn cần online như AI giải thích ngữ
cảnh, dịch trang/trực tiếp, TTS/STT cloud, lồng tiếng thì gọi dịch vụ online khi người
dùng bật, và giao diện ghi rõ kết quả đến từ nguồn offline hay online.

**Ngôn ngữ:** Anh-Anh, Anh-Mỹ (tách riêng chính tả/phát âm), Trung, Nhật, Hàn —
mỗi ngôn ngữ tra **hai chiều với tiếng Việt**, chọn nhanh bằng hàng nút ngôn ngữ trên màn hình
tra cứu (app nhớ lựa chọn). Tổng cộng 10 gói dữ liệu tải riêng, không cần tải hết.

> ⚠️ **Trạng thái MVP:** app **không đóng gói sẵn dữ liệu** để nhẹ máy. Dữ liệu mẫu
> 127 mục tự viết (`data/sample-multilingual.jsonl`) được tách thành **10 pack mẫu**
> đăng trên release `data` của GitHub — cần ngôn ngữ nào thì tải pack đó về máy.
> Pack mẫu chỉ để thử luồng tải/cài/tra offline, **không phải từ điển đầy đủ**.
> Nguồn dữ liệu thật cho từng gói xem `DATA_SOURCES.md`.
## Tải về / dùng thử (preview)

Build tự động từ nhánh `main` trên GitHub Actions, đăng công khai tại
release [preview](https://github.com/duyhien94k/R-Trans/releases/tag/preview):

| Nền tảng | Link tải cố định |
|---|---|
| Android (APK) | https://github.com/duyhien94k/R-Trans/releases/download/preview/RTrans-preview.apk |
| Windows (cài đặt) | https://github.com/duyhien94k/R-Trans/releases/download/preview/RTrans-windows-x64-setup.exe |
| Windows (MSI) | https://github.com/duyhien94k/R-Trans/releases/download/preview/RTrans-windows-x64.msi |
| macOS (Intel + Apple Silicon) | https://github.com/duyhien94k/R-Trans/releases/download/preview/RTrans-macos-universal.dmg |
| Linux (AppImage) | https://github.com/duyhien94k/R-Trans/releases/download/preview/RTrans-linux-x86_64.AppImage |
| Linux (Debian/Ubuntu .deb) | https://github.com/duyhien94k/R-Trans/releases/download/preview/RTrans-linux-x86_64.deb |
| **PWA (dùng ngay trên trình duyệt)** | **https://duyhien94k.github.io/R-Trans/** |

- **PWA:** mở link trên, vào **Gói dữ liệu** tải gói ngôn ngữ cần dùng (lưu
  trong trình duyệt, tra offline được), bấm "Cài đặt ứng dụng" của trình
  duyệt để thêm vào màn hình chính như app. Tab Dịch dùng Google/MyMemory,
  phát âm bằng giọng của trình duyệt/hệ thống.
- Bản preview **chưa ký số thương mại**: Windows SmartScreen có thể cảnh
  báo (chọn *More info → Run anyway*), macOS Gatekeeper chặn lần đầu
  (chuột phải vào app → *Open*, hoặc `xattr -dr com.apple.quarantine
  "/Applications/Từ Điển Offline.app"`), Linux AppImage cần quyền chạy
  (`chmod +x RTrans-linux-x86_64.AppImage`). Android ký debug: máy báo
  khác chữ ký thì gỡ bản cũ trước khi cài.
- App không đóng gói sẵn dữ liệu: cài xong vào **Gói dữ liệu** tải gói
  ngôn ngữ (hiện là pack mẫu ít mục để thử luồng tải).

## Tính năng

- Tra cứu offline: khớp chính xác → tiền tố → chứa trong từ → tìm trong nghĩa/ví dụ (FTS5),
  lọc theo ngôn ngữ đang chọn (cả hai chiều với tiếng Việt) hoặc tra tất cả.
- **Tìm không dấu:** `tu dien` → `từ điển`, `may lanh` → `máy lạnh`.
- **Tra theo cách đọc (alias):** pinyin `ni hao` → 你好, romaji/kana `jisho`/`じしょ` → 辞書,
  romanization `sajeon` → 사전, giản/phồn thể, chính tả `color` ↔ `colour`.
- Gợi ý khi gõ, chi tiết mục từ (phiên âm/cách đọc, từ loại, nghĩa, ví dụ, dạng khác),
  nút đọc phát âm đúng giọng theo ngôn ngữ (en-GB/en-US/zh-CN/ja-JP/ko-KR/vi-VN,
  TTS hệ thống — máy cần có giọng tương ứng).
- Lịch sử tra, từ yêu thích, giao diện sáng/tối, `Ctrl/Cmd+K` nhảy vào ô tìm (desktop).
- **PC dịch nhanh mọi nơi (P2):** khay hệ thống (Windows/macOS), phím tắt toàn cục
  Dịch để đọc/Dịch thay thế (đổi được), popup dịch vùng đang chọn, đóng xuống
  khay, tự khởi động tùy chọn.
- **Tab Dịch (P1, v0.4.0):** dán/nhập văn bản, tự nhận diện nguồn theo script
  (chọn tay được), đích Anh-Anh/Anh-Mỹ/Trung/Nhật/Hàn/Việt; từ/cụm khớp từ điển
  dịch **offline**, còn lại dịch **online** qua Google (endpoint web không chính
  thức, chia đoạn; Google 429/lỗi mạng thì tự dự phòng MyMemory miễn phí không
  cần khóa, nhãn kết quả ghi rõ nhà cung cấp thật) hoặc OpenAI-compatible (preset
  OpenAI/Gemini/DeepSeek/OpenRouter/Groq/Ollama/LM Studio/tùy chỉnh, chỉ HTTPS
  trừ localhost, giữ xuống dòng/liên kết/mã nguồn). Kết quả ghi nhãn
  Offline/Online + nhà cung cấp; sao chép, đọc phát âm, lưu sổ từ. Khóa API lưu
  file riêng quyền 0600, không nằm trong cài đặt thường, không hiển thị lại
  (chưa dùng kho khóa hệ điều hành).
- **Quản lý gói dữ liệu:** danh mục 10 gói theo ngôn ngữ + trạng thái đã cài/mẫu/chưa cài,
  xem gói đã cài (phiên bản/số mục/dung lượng), xoá gói,
  **tải gói từ manifest URL** (kiểm SHA-256 trước khi cài), **import file pack `.zip`/`.db`** từ máy.
- Giao diện tiếng Việt, gọn, mobile-first; desktop hiển thị 2 cột (danh sách + chi tiết).

## Kiến trúc

```
┌────────────────────────────┐
│ React + TS + Tailwind (UI) │  src/
└────────────┬───────────────┘
             │ Tauri commands (typed)
┌────────────▼───────────────┐
│ Rust core                  │  src-tauri/src/
│  search.rs  tra cứu/FTS5   │
│  packs.rs   tải/import pack│
│  user.rs    lịch sử/...    │
│  normalize.rs bỏ dấu TV    │
└────────────┬───────────────┘
   ┌─────────┴──────────────────────────────┐
   │ <app-data>/dictionaries/<pack-id>/     │  mỗi pack: pack.db (SQLite, chỉ đọc)
   │ <app-data>/user.db                     │  lịch sử/yêu thích/cài đặt (riêng,
   └────────────────────────────────────────┘  cập nhật pack không mất dữ liệu)
```

- SQLite nhúng qua `rusqlite` (bundled) — không cần cài thêm gì trên máy người dùng.
- Bảo mật: CSP chặt (không `null`), tắt asset protocol, capability tối thiểu
  (`core:default` + `dialog:allow-open`), URL tải pack bắt buộc HTTPS (trừ localhost khi dev),
  kiểm SHA-256 trước khi cài, cài atomic (thư mục tạm → đổi tên), zip import từ chối
  path traversal và file lạ, validate schema/phiên bản pack trước khi chấp nhận.

## Gói dữ liệu (data pack) hoạt động thế nào

Một pack là file SQLite `pack.db` với bảng `meta` (pack_id, tên, cặp ngôn ngữ, version,
schema_version…) + bảng `entries` (headword, headword_norm đã bỏ dấu, phiên âm, từ loại,
nghĩa, ví dụ, aliases, lang_pair từng mục) + bảng `entry_aliases` (cách đọc/dạng khác
tra được như từ chính) + chỉ mục FTS5 `entries_fts`. Schema hiện tại **v2**; app vẫn đọc
pack v1 cũ. Cặp ngôn ngữ dùng mã `en-GB-vi`, `vi-en-US`, `zh-vi`, `ja-vi`, `ko-vi`…
Định dạng đóng gói để tải/import:

- **`.zip`** chứa đúng `pack.db` + `manifest.json` ở gốc, hoặc
- **`.db`** trực tiếp.

### Tải pack từ manifest

App đọc một file JSON manifest (host ở GitHub Releases hoặc server bất kỳ), ví dụ
`data/manifest.example.json` (khung sẵn 10 gói của 5 ngôn ngữ):

```json
{
  "packs": [
    {
      "id": "zh-vi",
      "name": "Trung → Việt",
      "langPair": "zh-vi",
      "version": "1.0.0",
      "entryCount": 120000,
      "sizeBytes": 25000000,
      "url": "https://github.com/<user>/<repo>/releases/download/data-v1.0.0/zh-vi-1.0.0.zip",
      "sha256": "<sha256 của file .zip tải về>"
    }
  ]
}
```

URL manifest mặc định trong app là release dữ liệu cố định
`https://github.com/duyhien94k/R-Trans/releases/download/data/manifest.json`
(đổi được trong màn **Gói dữ liệu**). `sha256` trong manifest là của
**file tải về** (.zip hoặc .db); app kiểm khớp mới cài.
CI (job `data` trong `.github/workflows/build.yml`) tự đóng 10 pack mẫu bằng
`scripts/build_data_release.py` và đăng manifest + pack lên release `data` mỗi lần
push `main` — sau này chỉ cần push dữ liệu/code.

### Tự đóng gói dữ liệu

`scripts/build_pack.py` (chỉ dùng Python stdlib) chuyển JSONL thành pack:

```bash
python3 scripts/build_pack.py data/sample-multilingual.jsonl \
    --id sample-multilingual --name "Mẫu đa ngôn ngữ (seed)" \
    --lang-pair multi --version 0.3.0 --out data/out
# -> data/out/pack.db, data/out/manifest.json, data/out/sample-multilingual-0.3.0.zip
```

Mỗi dòng JSONL: `{"headword", "phonetic", "pos", "meanings": [], "examples": [],
"aliases": [], "lang_pair"}`. `aliases` là dạng viết khác/cách đọc tra được
(pinyin, kana, romaji, romanization, giản/phồn thể, colour/color…).
Đây là đường để chuyển dữ liệu thật (FVDP, CVDICT, JMdict, KRDICT, Wiktionary…)
thành pack sau này — xem `DATA_SOURCES.md`.

> ⚠️ **Bản quyền dữ liệu:** phải kiểm tra giấy phép của nguồn dữ liệu trước khi đóng gói/
> phân phối bất kỳ pack nào (kế hoạch nguồn + giấy phép từng ngôn ngữ ở `DATA_SOURCES.md`).
> Repo này **không** kèm dữ liệu từ điển thương mại/lớn nào — chỉ có 127 mục mẫu tự viết.

## Chạy dev / build

Yêu cầu từ máy sạch: Node 20+, Rust stable (rustup), và toolchain của Tauri cho từng
nền tảng (Windows: WebView2 + MSVC; Linux: webkit2gtk; macOS: Xcode CLT).
Xem https://tauri.app/start/prerequisites/
Lockfile (`package-lock.json`, `src-tauri/Cargo.lock`) được commit để build tái lập.

```bash
npm ci                   # cài dependency đúng lockfile
npm run build            # build frontend (tsc + vite) -> dist/
cargo test --manifest-path src-tauri/Cargo.toml   # test lõi Rust
npm run tauri dev        # chạy app desktop (dev)
npm run tauri build      # đóng gói desktop (.msi/.dmg/.deb/.AppImage tuỳ máy)
```

Preview giao diện trên trình duyệt (dữ liệu mẫu trong bộ nhớ, không tải/import pack được):

```bash
npm run dev              # http://localhost:1421
```

### Android

Cần JDK 17, Android SDK (platform + build-tools) và NDK (bản 27.x), đặt
`JAVA_HOME`, `ANDROID_HOME`, `NDK_HOME`, và các target Rust Android.
`src-tauri/gen/android` đã có trong repo (mã nguồn), không cần init lại trừ khi xoá.

```bash
rustup target add aarch64-linux-android armv7-linux-androideabi i686-linux-android x86_64-linux-android
npm run tauri android dev                          # chạy trên máy/emulator đã kết nối
npm run tauri android build -- --debug --apk --target aarch64   # APK debug ARM64 cài thử
npm run tauri android build                        # build APK/AAB (release cần keystore riêng, không commit)
```

**Page-size 16K (quan trọng, sửa ở v0.5.1):** máy Android mới dùng page-size
16K; native lib link với segment LOAD align 4K sẽ không nạp được
(`UnsatisfiedLinkError`, app văng ngay khi mở — đã gặp trên OPPO/ColorOS).
Khi build `.so` Android phải thêm cờ link:

```bash
export RUSTFLAGS='-C link-arg=-Wl,-z,max-page-size=16384 -C link-arg=-Wl,-z,common-page-size=16384'
```

Kiểm tra bằng `llvm-readelf -lW libtu_dien_offline_lib.so | grep LOAD` —
cột Align phải là `0x4000`. Trong môi trường không chạy được Gradle,
`scripts/assemble_apk_manual.py` đóng APK debug thủ công (aapt2/kotlinc/d8/
zipalign/apksigner, compileSdk/targetSdk 37 cho Android 17, minSdk 24) và tự assert align 16K trước khi đóng.

### iOS (khi có máy Mac)

```bash
npm run tauri ios init
npm run tauri ios build
```

### CI

`.github/workflows/build.yml` build desktop (Windows/macOS/Linux) + Android APK trên GitHub Actions.
File workflow chỉ nằm local trong repo này; khi push lên GitHub, lưu ý Muse GitHub App
không có quyền workflow — có thể cần push file này bằng Termux như các dự án trước.

## Cấu trúc thư mục

```
src/                  UI React (App.tsx, api.ts, languages.ts — danh mục ngôn ngữ)
src-tauri/            Rust core + cấu hình Tauri (capabilities, CSP, icon)
data/                 sample-multilingual.jsonl (mẫu 127 mục), manifest.example.json (10 gói)
DATA_SOURCES.md       nguồn dữ liệu + giấy phép dự kiến cho từng gói
scripts/build_pack.py đóng gói JSONL -> pack .db/.zip + manifest
.github/workflows/    CI desktop + Android
```

## Lộ trình tính năng dịch (Foxtran-inspired, tự viết — không sao chép code)

Phân tích tham khảo: `~/workspace/research/foxtran-feature-analysis.md`
(zip Foxtran không có LICENSE, chỉ học ý tưởng).

- **P1 — Tab Dịch trong app** (PC + Android) — **đã làm ở v0.4.0**: dán/nhập văn bản, nhận diện nguồn,
  dịch offline bằng dữ liệu từ điển khi khớp, dịch online qua Google hoặc
  OpenAI-compatible (khóa API của người dùng, không đóng gói khóa sẵn),
  nhãn Offline/Online + nhà cung cấp, sao chép/phát âm/lưu sổ từ.
- **P2 — PC tray + phím tắt toàn cục** — **đã làm**: khay hệ thống Windows/macOS
  (Linux chưa có khay vì cần libappindicator hệ thống), phím tắt đổi được
  (mặc định `Ctrl+Alt+R` Dịch để đọc / `Ctrl+Alt+T` Dịch thay thế), popup dịch
  nhanh lấy vùng chọn — Windows qua UI Automation, fallback sao chép clipboard
  có sao lưu/khôi phục; Linux/macOS dịch nội dung clipboard hiện tại. Đóng
  xuống khay + tự khởi động cùng hệ thống là tùy chọn trong tab Dịch.
  Chưa kiểm chứng trên Windows thật (máy ảo là Linux).
- **P3 — PC dịch thay thế an toàn** — **đã làm (Windows)**: nút nổi Đọc/Thay thế
  hiện cạnh vùng chọn sau khi bôi đen/nhấp đúp (hook chuột toàn cục, tắt được
  trong cài đặt), phân biệt ô sửa được/chỉ-đọc qua UI Automation (chỉ-đọc hoặc
  không xác định thì không bao giờ dán), kiểm tra lại cửa sổ tiền cảnh + nội
  dung chọn + trạng thái sửa được ngay trước khi thay, sao lưu/khôi phục
  clipboard theo sequence number, không tự Enter. Đã cross-check biên dịch
  `x86_64-pc-windows-gnu` trong máy ảo Linux; **chưa kiểm chứng trên Windows
  thật** (cần test Notepad/trình duyệt/Zalo/Office). Linux/macOS chưa thay thế
  trực tiếp, chỉ dịch để đọc/sao chép.
- **P4 — Android** — **đã làm ở v0.5.0**: menu chọn chữ ở app khác
  (PROCESS_TEXT) và chia sẻ văn bản (ACTION_SEND text/plain) mở thẳng tab
  Dịch với văn bản đã nhận; bong bóng nổi "Dịch" tùy chọn, mặc định tắt,
  bật trong tab Dịch → Cài đặt, xin quyền hiển thị trên app khác rõ ràng,
  chạm mở app/kéo di chuyển/nhấn giữ tắt. Không dùng Accessibility để thay
  chữ (không cần thiết, tránh rủi ro chính sách Play) — thay thế trực tiếp
  chỉ có trên Windows. Chưa kiểm chứng trên máy Android thật.

## Giấy phép

Chưa chốt giấy phép mã nguồn (chưa có file `LICENSE`). Dữ liệu từ điển từng gói
theo giấy phép của nguồn tương ứng — xem `DATA_SOURCES.md`.

## Kiến trúc nhẹ: tách dữ liệu, tải theo nhu cầu

- APK/bản cài **không đóng gói dữ liệu từ điển**. Cần ngôn ngữ nào thì vào
  tab **Gói dữ liệu** tải pack của ngôn ngữ đó về máy (mỗi cặp ngôn ngữ một
  pack SQLite riêng, kiểm tra SHA-256 trước khi cài, xoá được khi không dùng).
- Nguồn pack: **GitHub Releases của repo R-Trans** — app đọc `manifest.json`
  tại `https://github.com/duyhien94k/R-Trans/releases/latest/download/manifest.json`
  (đổi được trong tab Gói dữ liệu). Khung manifest mẫu ở
  `data/manifest.example.json`; pack thật phát hành kèm SHA-256 thật, không
  dùng số giả.
- Chưa tải pack nào app vẫn mở bình thường: tab Tra từ hiện hướng dẫn tải
  gói; tab Dịch vẫn dùng được ngay.
- **Mặc định dịch bằng Google Dịch (online)** khi mở app. Muốn dịch offline
  thì tải pack rồi chọn chế độ Tự động/Chỉ offline trong cài đặt tab Dịch;
  kết quả luôn ghi nhãn Offline/Online + nhà cung cấp.
