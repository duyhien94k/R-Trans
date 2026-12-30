# Roadmap cải thiện R-Trans

Trạng thái xuất phát: 0.9.0 preview. Mục tiêu: đưa R-Trans từ prototype
nhiều tính năng thành ứng dụng ổn định, phát hành rộng được và bảo trì lâu
dài. Nguyên tắc: tạm dừng tính năng lớn tới hết 0.10; mọi dữ liệu gửi ra
ngoài máy phải được người dùng biết trước; ưu tiên lỗi mất dữ liệu/lộ khóa/
cài sai pack hơn lỗi giao diện nhỏ.

Chú thích: ✅ đã làm trong code · 🟡 làm một phần · ⛔ bị chặn/cần việc
ngoài code (chứng thư, thiết bị thật, nguồn dữ liệu, pháp lý) · ⬜ chưa làm.

## v0.9.1 — Release đáng tin cậy

- ✅ Tag `v*` đăng bản build vào release riêng theo tag; `preview` vẫn là
  kênh build tự động từ `main`.
- ✅ Release notes ghi version + commit; kèm `SHA256SUMS-<platform>.txt` và
  `BUILD-INFO-<platform>.txt` cho từng nền tảng.
- ✅ Hiển thị version + commit trong Cài đặt → Về R-Trans.
- ✅ `CHANGELOG.md` và mẫu báo lỗi (`.github/ISSUE_TEMPLATE/bug_report.md`).
- ⛔ Ký APK bằng keystore phát hành: cần tạo/lưu keystore và mật khẩu
  ngoài repo, cấu hình secrets CI. Chưa làm — APK preview vẫn ký debug.
- ⛔ Ký số Windows/macOS: cần chứng thư thương mại. Chưa làm — bản preview
  vẫn chưa ký, README/release notes ghi rõ và có checksum để đối chiếu.

## v0.9.2 — Bảo mật và quyền riêng tư

- ✅ API key vào kho khóa hệ điều hành trên Windows/macOS/Linux
  (Credential Manager/Keychain/Secret Service), chuyển khóa cũ từ file
  rồi xoá file; Linux thiếu Secret Service thì dự phòng file 0600.
- 🟡 Android Keystore: chưa tích hợp (crate keyring chưa hỗ trợ Android);
  khóa nằm trong sandbox app, file quyền 0600.
- ✅ Khóa **Chỉ offline** chặn dịch online/TTS online/nhận diện giọng nói
  của trình duyệt ở giao diện và lõi Rust.
- ✅ Thông báo nhà cung cấp trước khi dịch; tùy chọn tắt lưu lịch sử dịch;
  nút xoá toàn bộ lịch sử dịch; mục quyền riêng tư trong app và README.
- ✅ Giới hạn zip bomb/entry/manifest/SHA cho pack và gói giọng; test pack
  độc hại; cài lỗi giữ nguyên pack cũ.
- ⬜ Xoá toàn bộ dữ liệu cá nhân (lịch sử tra từ/yêu thích/flashcard) bằng
  một nút; hiện xoá được từng phần trong giao diện.
- ⬜ Kiểm tra ACL thư mục dữ liệu trên Windows thật (cần thiết bị Windows).

## v0.9.3 — Kiểm thử tự động

- ✅ CI cho PR/push: lint (oxlint), typecheck, test + build frontend,
  test Python, kiểm tra dữ liệu mẫu, `cargo test` Linux, biên dịch test
  Windows/macOS.
- ✅ Unit test frontend cho logic quyền riêng tư/phiên bản/ngôn ngữ.
- ✅ Unit test Rust cho an toàn pack, normalize, tìm kiếm, dịch, giọng,
  flashcard/lịch sử/yêu thích/cài đặt.
- ⬜ Test component giao diện (tìm kiếm, chi tiết từ, cài pack, flashcard).
- ⬜ Test nâng cấp dữ liệu từ bản cũ.

## v0.10.0 — Ổn định tính năng hệ thống

- ⛔ Kiểm thử trên thiết bị thật: phím tắt/clipboard/thay thế văn bản trên
  Windows (Word, trình duyệt, PDF, IDE), overlay/`PROCESS_TEXT` trên nhiều
  hãng Android, PWA trên iOS/Android. Cần phần cứng và thời gian dùng thật.
- ⬜ Bảng kết quả kiểm thử theo nền tảng/thiết bị sau khi có thiết bị.
- 🟡 Tính năng hệ thống tắt được trong Cài đặt (bong bóng, khay, autostart).

## v0.11.0 — Chất lượng dữ liệu

- ✅ `scripts/check_data_quality.py`: đo số mục theo cặp ngôn ngữ, thiếu
  nghĩa/phiên âm/từ loại/ví dụ, trùng mục, ký tự hỏng; chạy được trên
  JSONL, pack.db và zip pack; có `--strict` cho CI.
- ⛔ Bổ sung dữ liệu Nhật-Việt/Việt-Nhật và rà soát Trung-Việt dịch máy:
  cần nguồn dữ liệu mở đủ tốt và rà soát thủ công, không tự sinh dữ liệu.
- ⬜ Bộ kiểm thử chuẩn 200–500 từ/cặp ngôn ngữ và báo cáo chất lượng từng
  pack phát hành kèm manifest.
- ⬜ Gắn nguồn/độ tin cậy cho từng nghĩa trong schema pack.

## v0.12.0 — Bảo trì và trải nghiệm

- ⬜ Tách `App.tsx`/`api.ts` thành module nhỏ (cố ý không refactor lớn
  trong đợt cứng hóa để tránh hồi quy).
- ⬜ Sao lưu/khôi phục lịch sử, yêu thích, flashcard, cài đặt.
- ⬜ Tạm dừng/tiếp tục tải pack lớn; đo hiệu năng trên máy yếu.
- ⬜ Log chẩn đoán xuất được khi báo lỗi (không chứa khóa/văn bản riêng tư).

## v1.0.0 — Phát hành ổn định

Chỉ phát hành 1.0 khi: release có version/commit/checksum/changelog đầy
đủ; APK ký bằng keystore phát hành ổn định; API key trong kho khóa hệ
điều hành (kể cả Android) hoặc giải pháp tương đương đã kiểm chứng; chế độ
chỉ offline không gửi dữ liệu ra ngoài; CI xanh các nền tảng; không còn
lỗi nghiêm trọng đã biết về mất dữ liệu/thay thế nhầm văn bản/cài pack;
dữ liệu từng pack có báo cáo chất lượng và giấy phép rõ; đã thử nâng cấp
từ bản cũ không mất dữ liệu người dùng.

## Hoãn sau 1.0

Thêm ngôn ngữ mới, dịch tài liệu/PDF/ảnh, đồng bộ đám mây, tính năng cộng
đồng, mô hình dịch offline lớn, thương mại hóa trước khi rà soát xong giấy
phép dữ liệu/giọng đọc (xem DATA_SOURCES.md).
