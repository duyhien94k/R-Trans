# Nguồn dữ liệu từ điển — kế hoạch gói offline

Mỗi ngôn ngữ là **một gói dữ liệu (data pack) tải riêng về máy**, tra **hai chiều
với tiếng Việt**. Tổng cộng 10 gói:

| Gói | Cặp | Nguồn dữ liệu đầy đủ dự kiến | Giấy phép | Ghi chú |
|---|---|---|---|---|
| `en-gb-vi`, `vi-en-gb` | Anh-Anh ↔ Việt | FVDP / VNEDICT + lớp biến thể Anh-Anh từ Wiktionary (chính tả colour/organise, IPA Anh-Anh, từ vựng flat/lorry/holiday) | GPL v2 (FVDP), CC BY 3.0 (VNEDICT), CC BY-SA 4.0 (Wiktionary) | Không tách máy móc từ gói Anh-Mỹ: cần bảng biến thể + IPA riêng |
| `en-us-vi`, `vi-en-us` | Anh-Mỹ ↔ Việt | FVDP (Hồ Ngọc Đức) / VNEDICT (Paul Denisowski) + IPA Anh-Mỹ | GPL v2 / CC BY 3.0 | Nguồn Anh–Việt mở tốt nhất hiện có |
| `zh-vi`, `vi-zh` | Trung ↔ Việt | CVDICT (Phong Phan, bản dịch Việt của CC-CEDICT) + CC-CEDICT | CC BY-SA 4.0 | Có sẵn giản thể/phồn thể + pinyin; alias tra theo pinyin không dấu |
| `ja-vi`, `vi-ja` | Nhật ↔ Việt | JMdict + KANJIDIC (EDRDG) cho kanji/kana/từ loại; nghĩa tiếng Việt cần lớp dịch riêng (Wiktionary tiếng Việt / dịch gloss Anh rồi duyệt) | CC BY-SA 4.0 (EDRDG) | JMdict gốc gloss tiếng Anh, không có sẵn nghĩa Việt đầy đủ |
| `ko-vi`, `vi-ko` | Hàn ↔ Việt | Basic Korean Dictionary / KRDICT (Viện Ngôn ngữ Quốc gia Hàn Quốc), có bản dịch tiếng Việt | CC BY-SA 2.0 KR | Không phân phối lại audio/hình ảnh của KRDICT (giấy phép riêng) |

## Nguyên tắc

- **Không đóng gói dữ liệu thương mại / không rõ giấy phép** (StarDict lậu,
  từ điển hãng...). Mỗi pack phát hành phải kèm ghi nguồn + giấy phép trong
  `manifest.json` và màn hình Gói dữ liệu.
- Dữ liệu CC BY-SA/GPL giữ nguyên giấy phép của nguồn khi phân phối lại pack.
- App hiện kèm **gói mẫu 127 mục tự viết** (`data/sample-multilingual.jsonl`)
  để test đủ 5 nhóm ngôn ngữ — đây không phải từ điển đầy đủ.
- Khi có pack thật: đóng gói bằng `scripts/build_pack.py`, host file `.zip`
  (GitHub Releases), điền URL + SHA-256 vào manifest
  (`data/manifest.example.json` là khung 10 gói), app tải về kiểm SHA-256
  rồi cài offline. Cập nhật pack không mất lịch sử/yêu thích.
- Alias tra cứu: pinyin không dấu (Trung), kana + romaji (Nhật),
  romanization (Hàn), giản/phồn thể, chính tả Anh-Anh/Anh-Mỹ.
- Kiến trúc lai offline-first: gói dữ liệu local phục vụ tra cứu/dịch cơ bản; tính năng online (AI ngữ cảnh, dịch trang/trực tiếp, TTS/STT cloud, lồng tiếng) dùng dịch vụ online khi người dùng bật, ghi rõ nguồn offline/online.

## Phát hành pack (tách khỏi app)

Dữ liệu không đóng gói trong APK. Mỗi pack đóng bằng `scripts/build_pack.py`
thành file zip (SQLite + manifest con) rồi đính kèm một GitHub Release của
repo **R-Trans** cùng file `manifest.json` tổng (danh sách pack + URL tải +
SHA-256 thật của từng file). App mặc định đọc manifest từ Release mới nhất;
người dùng chỉ tải pack ngôn ngữ mình cần. File `data/sample-multilingual.jsonl`
chỉ còn là dữ liệu mẫu trong repo để test pipeline đóng pack, không nằm
trong bản cài.

## Gói giọng nói offline (TTS)

Mỗi ngôn ngữ một gói giọng tải riêng trong Cá nhân/Cài đặt (app Android/PC),
kiểm SHA-256, xoá/cập nhật như gói từ điển. Model tải trực tiếp từ release
`tts-models` của sherpa-onnx (k2-fsa, Apache-2.0), app không đóng gói lại
model. Thứ tự đọc: gói giọng offline đã cài → giọng hệ thống đúng locale →
đọc online dự phòng. Bản PWA chưa chạy gói giọng offline (chưa tích hợp
sherpa-onnx WebAssembly).

| Gói | Giọng | Dung lượng tải | Nguồn | Giấy phép |
|---|---|---:|---|---|
| `voice-vi` | Piper `vi_VN-vais1000-medium` int8 + lexicon-vi | ~22 MB | Piper voices (rhasspy) qua sherpa-onnx | Dataset VAIS-1000 CC BY 4.0; lưu ý bản sherpa fine-tune từ giọng lessac (Blizzard 2013 giới hạn nghiên cứu) — chuỗi giấy phép chưa sạch hoàn toàn |
| `voice-en-gb` | Piper `en_GB-cori-medium` int8 + lexicon-en-us | ~27 MB | Piper voices qua sherpa-onnx | LibriVox public domain, trained from scratch |
| `voice-en-us` | Piper `en_US-kristin-medium` int8 + lexicon-en-us | ~27 MB | Piper voices qua sherpa-onnx | LibriVox public domain, trained from scratch |
| `voice-zh` | Piper `zh_CN-chaowen-medium` int8 (lexicon+FST trong gói) | ~14 MB | Piper voices (OHF-Voice) qua sherpa-onnx | OHF-Voice CC0; lưu ý fine-tune từ Xiao Ya (BZNSYP/DataBaker non-commercial) — chuỗi giấy phép chưa sạch hoàn toàn |
| `voice-ja-ko` | Supertonic 3 int8 (một model chung Nhật + Hàn, 31 ngôn ngữ, không có Trung) | ~129 MB | Supertone qua sherpa-onnx | Weights BigScience OpenRAIL-M © 2026 Supertone Inc.: dùng/phân phối được trong giới hạn use-based restrictions (cấm mạo danh không đồng ý, nội dung gây hại/bất hợp pháp; phải tiết lộ giọng máy tạo), code MIT |

Piper không cấp giấy phép riêng cho voice weights; giấy phép trên là của
dataset/model như MODEL_CARD trong từng gói. Không dùng giọng thương mại
hoặc không rõ quyền (vd huayan License Unknown, alan/amy chuỗi lessac).
