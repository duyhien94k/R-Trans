# Changelog

Mọi thay đổi đáng chú ý của R-Trans được ghi tại đây. Bản build preview tự
động có phiên bản dạng `0.9.<run_number>`; xem `BUILD-INFO-<platform>.txt`
trong release để biết version/commit chính xác của từng file tải về.

## [Chưa phát hành]

### Bảo mật & quyền riêng tư

- Thêm khóa **Chỉ offline** (Cài đặt → Quyền riêng tư & offline): chặn dịch
  online, đọc TTS online và nhận diện giọng nói của trình duyệt ở cả giao
  diện lẫn lõi Rust, bất kể nhà cung cấp dịch đang chọn.
- Hiển thị thông báo trước khi dịch cho biết văn bản có rời khỏi máy không
  và gửi tới nhà cung cấp nào (Google/MyMemory/API tự cấu hình).
- Thêm tùy chọn tắt lưu lịch sử dịch và nút xoá toàn bộ lịch sử dịch.
- API key dịch trên Windows/macOS/Linux chuyển vào kho khóa hệ điều hành
  (Credential Manager/Keychain/Secret Service), tự chuyển khóa cũ từ file
  rồi xoá file; Android vẫn lưu file quyền 0600 trong sandbox của app.
- Giới hạn chống zip bomb khi import/tải pack và gói giọng: số entry,
  tổng dung lượng giải nén, manifest hợp lệ, SHA-256 đúng định dạng,
  chặn symlink/hardlink trong archive giọng, cap dung lượng tải theo
  kích thước kỳ vọng.
- Giao diện chỉ được ghi một danh sách khóa settings cho phép.

### Phát hành & truy vết

- Release kèm `SHA256SUMS-<platform>.txt` và `BUILD-INFO-<platform>.txt`
  (version, commit, ngày build) cho từng nền tảng.
- Release notes ghi version + commit; đẩy tag `v*` sẽ đăng bản build vào
  release riêng theo tag thay vì chỉ ghi đè `preview`.
- Mục **Về R-Trans** trong Cài đặt hiển thị version + commit của bản build.
- `scripts/bump_version.py` lấy major.minor từ `package.json` thay vì
  ghim cứng 0.9.

### Kiểm thử & chất lượng dữ liệu

- Thêm CI (`.github/workflows/ci.yml`): lint/typecheck/test/build frontend,
  test script Python, `cargo test` trên Linux, biên dịch test trên
  Windows/macOS.
- Thêm script `lint` (oxlint), `typecheck`, `test`, `check` cho frontend
  và unit test cho logic quyền riêng tư/phiên bản/ngôn ngữ.
- Thêm unit test Rust cho an toàn pack (traversal, file lạ, SHA sai,
  manifest hỏng, schema không hỗ trợ, cài lỗi giữ nguyên pack cũ).
- Thêm `scripts/check_data_quality.py`: báo cáo số mục theo cặp ngôn ngữ,
  thiếu nghĩa/phiên âm/ví dụ, trùng mục, ký tự hỏng cho JSONL/pack.db/zip.

## [0.9.0] — preview

- Từ điển offline đa ngôn ngữ (Anh-Anh, Anh-Mỹ, Trung, Nhật, Hàn ↔ Việt)
  theo gói dữ liệu tải riêng, tra hai chiều, tìm không dấu và theo alias.
- Dịch thuật lai offline-first (Google/MyMemory/OpenAI-compatible dự phòng
  online), flashcard, sổ tay đàm thoại, TTS offline theo gói giọng.
- Android, Windows, Linux, macOS và PWA; phím tắt/bong bóng dịch nhanh.
- Bản preview chưa ký số thương mại, APK ký debug.
