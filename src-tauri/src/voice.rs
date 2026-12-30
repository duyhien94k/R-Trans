//! Gói giọng nói offline (TTS) tải riêng như gói từ điển.
//!
//! Model tải trực tiếp từ release `tts-models` của sherpa-onnx (k2-fsa),
//! kiểm SHA-256 theo danh mục ghim sẵn dưới đây, giải nén vào
//! `<app_data>/voices/<pack-id>/`. Đọc bằng sherpa-onnx (Apache-2.0):
//! Piper VITS cho Việt/Anh-Anh/Anh-Mỹ/Trung, Supertonic 3 cho Nhật+Hàn.
//! Nguồn + giấy phép từng giọng ghi trong DATA_SOURCES.md và hiện ở UI.

use serde::Serialize;
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};

const BASE: &str = "https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models";

/// Giới hạn chống file độc hại/zip bomb khi tải hoặc nhập gói giọng.
/// Gói lớn nhất hiện tại (Supertonic ja+ko) ~129 MB nén; giới hạn giải nén
/// đặt rộng rãi nhưng hữu hạn để file hỏng/độc không lấp đầy đĩa/RAM.
const MAX_VOICE_DOWNLOAD_BYTES: u64 = 400 * 1024 * 1024;
const MAX_VOICE_DECOMPRESSED_BYTES: u64 = 1024 * 1024 * 1024;
const MAX_VOICE_ARCHIVE_ENTRIES: usize = 10_000;

/// Đọc tối đa `limit + 1` byte để phát hiện vượt giới hạn.
fn read_limited<R: Read>(reader: &mut R, limit: u64) -> Result<Vec<u8>, String> {
    let mut buf = Vec::new();
    reader
        .take(limit + 1)
        .read_to_end(&mut buf)
        .map_err(|e| e.to_string())?;
    if buf.len() as u64 > limit {
        return Err(format!("Dữ liệu giải nén vượt giới hạn {limit} byte"));
    }
    Ok(buf)
}

#[derive(Clone, Copy, PartialEq)]
enum Engine {
    Vits,
    Supertonic,
}

struct VoicePackDef {
    id: &'static str,
    name: &'static str,
    /// Locale đọc được, vd ["vi-VN"] hoặc ["ja-JP", "ko-KR"].
    locales: &'static [&'static str],
    engine: Engine,
    archive: &'static str,
    size_bytes: u64,
    sha256: &'static str,
    /// File phụ (lexicon) tải kèm, kiểm SHA riêng.
    extra_file: Option<(&'static str, u64, &'static str)>,
    /// Thư mục model sau giải nén (tên thư mục trong tarball).
    model_dir: &'static str,
    /// File .onnx chính (VITS).
    model_file: &'static str,
    license: &'static str,
    source: &'static str,
}

const PACKS: &[VoicePackDef] = &[
    VoicePackDef {
        id: "voice-vi",
        name: "Giọng tiếng Việt (Piper vais1000)",
        locales: &["vi-VN"],
        engine: Engine::Vits,
        archive: "vits-piper-vi_VN-vais1000-medium-int8.tar.bz2",
        size_bytes: 21_574_925 + 403_469,
        sha256: "60e8b82a27cfb9bfa527f5789f0879d02ec73a7397659973b937c823c326d5dd",
        extra_file: Some((
            "lexicon-vi.txt",
            403_469,
            "c9ba2697952d3bc68d3edb4faa83e6ba93d1d7ec799ee18db1c7b89d4163cddb",
        )),
        model_dir: "vits-piper-vi_VN-vais1000-medium-int8",
        model_file: "vi_VN-vais1000-medium.onnx",
        license: "Dataset VAIS-1000 CC BY 4.0 (xem DATA_SOURCES.md về chuỗi fine-tune)",
        source: "Piper voices / sherpa-onnx tts-models",
    },
    VoicePackDef {
        id: "voice-en-gb",
        name: "Giọng Anh-Anh (Piper cori)",
        locales: &["en-GB"],
        engine: Engine::Vits,
        archive: "vits-piper-en_GB-cori-medium-int8.tar.bz2",
        size_bytes: 20_768_736 + 6_305_773,
        sha256: "169ca8aff3adb271f009a4924c99928a811dbf2b52eaca2dbb460e8c34478c93",
        extra_file: Some((
            "lexicon-en-us.txt",
            6_305_773,
            "8b67ae549a465eee78f92ecb74644ad90c3c58ce65f19c68baf85878a10ef73a",
        )),
        model_dir: "vits-piper-en_GB-cori-medium-int8",
        model_file: "en_GB-cori-medium.onnx",
        license: "LibriVox public domain, trained from scratch",
        source: "Piper voices / sherpa-onnx tts-models",
    },
    VoicePackDef {
        id: "voice-en-us",
        name: "Giọng Anh-Mỹ (Piper kristin)",
        locales: &["en-US"],
        engine: Engine::Vits,
        archive: "vits-piper-en_US-kristin-medium-int8.tar.bz2",
        size_bytes: 20_882_061 + 6_305_773,
        sha256: "16289d7ee8e6b2311a0a0af6531a55f498f82499644a1bb6fddb991fe6fa950c",
        extra_file: Some((
            "lexicon-en-us.txt",
            6_305_773,
            "8b67ae549a465eee78f92ecb74644ad90c3c58ce65f19c68baf85878a10ef73a",
        )),
        model_dir: "vits-piper-en_US-kristin-medium-int8",
        model_file: "en_US-kristin-medium.onnx",
        license: "LibriVox public domain, trained from scratch",
        source: "Piper voices / sherpa-onnx tts-models",
    },
    VoicePackDef {
        id: "voice-zh",
        name: "Giọng tiếng Trung (Piper chaowen)",
        locales: &["zh-CN"],
        engine: Engine::Vits,
        archive: "vits-piper-zh_CN-chaowen-medium-int8.tar.bz2",
        size_bytes: 14_011_298,
        sha256: "f5f7c8628427fbb259ea4b7ec1a9a822a0c04e3f267071f0abfa0610371d9e0c",
        extra_file: None,
        model_dir: "vits-piper-zh_CN-chaowen-medium-int8",
        model_file: "zh_CN-chaowen-medium.onnx",
        license: "OHF-Voice CC0 (xem DATA_SOURCES.md về chuỗi fine-tune)",
        source: "Piper voices / sherpa-onnx tts-models",
    },
    VoicePackDef {
        id: "voice-ja-ko",
        name: "Giọng Nhật + Hàn (Supertonic 3)",
        locales: &["ja-JP", "ko-KR"],
        engine: Engine::Supertonic,
        archive: "sherpa-onnx-supertonic-3-tts-int8-2026-05-11.tar.bz2",
        size_bytes: 128_774_318,
        sha256: "82fa96f91c4ef8abaae3a14a3f4153facf88bed821d1f7331cec2700f432c427",
        extra_file: None,
        model_dir: "sherpa-onnx-supertonic-3-tts-int8-2026-05-11",
        model_file: "",
        license: "Supertonic 3 © 2026 Supertone Inc. — BigScience OpenRAIL-M (kèm giới hạn sử dụng, xem DATA_SOURCES.md)",
        source: "Supertone / sherpa-onnx tts-models",
    },
];


// ---------- Bộ máy đọc giọng offline (chỉ Android cần tải riêng) ----------
//
// APK Android không đóng thư viện sherpa-onnx/ONNX Runtime (~38 MB) nữa.
// Bộ máy là một gói zip tải riêng như gói dữ liệu/giọng, đăng ở release
// `voices`, kiểm SHA-256 từng file .so theo danh mục ghim sẵn, cài vào
// `<app_data>/voice-engine/`, app nạp động (dlopen) lúc đọc. PC link tĩnh
// sẵn trong bản cài nên không cần gói này.

pub const ENGINE_ID: &str = "voice-engine-android-arm64";
pub const ENGINE_VERSION: &str = "2.0.4";
pub const ENGINE_ZIP_NAME: &str = "r-trans-voice-engine-android-arm64.zip";
const ENGINE_ZIP_URL: &str =
    "https://github.com/duyhien94k/R-Trans/releases/download/voices/r-trans-voice-engine-android-arm64.zip";
/// Dung lượng zip tải về (đo thật khi đóng gói, scripts/build_voice_release.py).
const ENGINE_ZIP_SIZE: u64 = 10_615_000;
/// (tên file, dung lượng, SHA-256) — từ archive sherpa-onnx-v2.0.4-android
/// chính thức (k2-fsa, Apache-2.0), thư mục jniLibs/arm64-v8a.
const ENGINE_FILES: &[(&str, u64, &str)] = &[
    (
        "libonnxruntime.so",
        22_249_560,
        "33847ad43bffe204699fd4a27f7f3603452a8cdaf2f9a44983a0bc31ffcf2da1",
    ),
    (
        "libsherpa-onnx-c-api.so",
        6_535_656,
        "bec2eeb657c96ed3bc50c309f7b3b7056d388d3cdc657f9404905f9069553751",
    ),
];

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct VoiceEngineInfo {
    pub id: String,
    pub name: String,
    pub version: String,
    /// Bản này có cần gói bộ máy tải riêng không (Android: có, PC: không).
    pub needed: bool,
    pub installed: bool,
    pub size_bytes: u64,
    pub installed_bytes: u64,
    pub license: String,
    pub source: String,
}

fn engine_dir(data_dir: &Path) -> PathBuf {
    // Ghi đè cho test nạp động trên desktop (thư viện Linux cùng tên file).
    if let Ok(dir) = std::env::var("RTRANS_VOICE_ENGINE_DIR") {
        return PathBuf::from(dir);
    }
    data_dir.join("voice-engine")
}

/// Android nạp động bộ máy tải riêng; desktop link tĩnh nên coi như có sẵn.
/// Feature `voice-engine-dlopen` bật đường nạp động trên desktop để test.
pub fn engine_needed() -> bool {
    cfg!(any(target_os = "android", feature = "voice-engine-dlopen"))
}

pub fn engine_installed(data_dir: &Path) -> bool {
    if !engine_needed() {
        return true;
    }
    let dir = engine_dir(data_dir);
    if std::env::var_os("RTRANS_VOICE_ENGINE_DIR").is_some() {
        return ENGINE_FILES.iter().all(|(name, _, _)| dir.join(name).is_file());
    }
    dir.join("installed.json").is_file()
        && ENGINE_FILES.iter().all(|(name, size, _)| {
            fs::metadata(dir.join(name)).map(|m| m.len() == *size).unwrap_or(false)
        })
}

pub fn voice_engine_info(data_dir: &Path) -> VoiceEngineInfo {
    let installed = engine_installed(data_dir);
    VoiceEngineInfo {
        id: ENGINE_ID.to_string(),
        name: "Bộ máy đọc giọng offline (Android)".to_string(),
        version: ENGINE_VERSION.to_string(),
        needed: engine_needed(),
        installed,
        size_bytes: ENGINE_ZIP_SIZE,
        installed_bytes: if installed && engine_needed() {
            dir_size(&engine_dir(data_dir))
        } else {
            0
        },
        license: "sherpa-onnx Apache-2.0, ONNX Runtime MIT".to_string(),
        source: "k2-fsa/sherpa-onnx v2.0.4 (archive Android chính thức)".to_string(),
    }
}

fn install_engine_from_zip_bytes(data_dir: &Path, zip_bytes: &[u8]) -> Result<(), String> {
    let cursor = std::io::Cursor::new(zip_bytes);
    let mut zip = zip::ZipArchive::new(cursor)
        .map_err(|e| format!("File không phải zip gói bộ máy giọng hợp lệ: {e}"))?;
    let root = engine_dir(data_dir);
    let tmp = data_dir.join(".tmp-voice-engine");
    let _ = fs::remove_dir_all(&tmp);
    fs::create_dir_all(&tmp).map_err(|e| e.to_string())?;
    let result = (|| {
        for (name, _size, expected_sha) in ENGINE_FILES {
            let mut entry = zip
                .by_name(name)
                .map_err(|_| format!("Zip gói bộ máy thiếu file {name}."))?;
            if entry.size() > MAX_VOICE_DOWNLOAD_BYTES {
                return Err(format!("File {name} trong gói bộ máy quá lớn, không cài."));
            }
            let bytes = read_limited(&mut entry, MAX_VOICE_DOWNLOAD_BYTES)?;
            let sha = hex::encode(Sha256::digest(&bytes));
            if sha != *expected_sha {
                return Err(format!(
                    "SHA-256 của {name} trong gói bộ máy không khớp, không cài. Hãy tải lại gói."
                ));
            }
            fs::write(tmp.join(name), &bytes).map_err(|e| e.to_string())?;
        }
        let meta = serde_json::json!({
            "id": ENGINE_ID,
            "version": ENGINE_VERSION,
            "files": ENGINE_FILES.iter().map(|(n, s, h)| serde_json::json!({"name": n, "sizeBytes": s, "sha256": h})).collect::<Vec<_>>(),
        });
        fs::write(tmp.join("installed.json"), meta.to_string()).map_err(|e| e.to_string())?;
        let _ = fs::remove_dir_all(&root);
        fs::rename(&tmp, &root).map_err(|e| e.to_string())?;
        Ok(())
    })();
    if result.is_err() {
        let _ = fs::remove_dir_all(&tmp);
    }
    result
}

pub async fn download_voice_engine<F>(
    data_dir: &Path,
    on_progress: F,
) -> Result<VoiceEngineInfo, String>
where
    F: Fn(u8),
{
    if !engine_needed() {
        return Ok(voice_engine_info(data_dir));
    }
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(120))
        .user_agent("R-Trans")
        .build()
        .map_err(|e| e.to_string())?;
    let mut resp = client
        .get(ENGINE_ZIP_URL)
        .send()
        .await
        .map_err(|e| format!("Không tải được gói bộ máy giọng: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("Tải gói bộ máy giọng lỗi HTTP {}", resp.status()));
    }
    let total = resp.content_length().unwrap_or(ENGINE_ZIP_SIZE);
    let mut bytes = Vec::new();
    let mut downloaded: u64 = 0;
    let mut last_pct: u8 = 0;
    on_progress(0);
    while let Some(chunk) = resp
        .chunk()
        .await
        .map_err(|e| format!("Đọc dữ liệu gói bộ máy giọng lỗi: {e}"))?
    {
        downloaded += chunk.len() as u64;
        if downloaded > MAX_VOICE_DOWNLOAD_BYTES {
            return Err("Gói bộ máy giọng tải về quá lớn, huỷ cài đặt.".to_string());
        }
        bytes.extend_from_slice(&chunk);
        if total > 0 {
            let pct = ((downloaded.saturating_mul(100)) / total).min(99) as u8;
            if pct != last_pct {
                last_pct = pct;
                on_progress(pct);
            }
        }
    }
    on_progress(99);
    install_engine_from_zip_bytes(data_dir, &bytes)?;
    on_progress(100);
    Ok(voice_engine_info(data_dir))
}

/// Tải kèm bộ máy lần đầu khi tải gói giọng (Android). Lỗi mạng thì để
/// giao diện nhắc tải bộ máy riêng, không làm hỏng việc cài gói giọng.
async fn ensure_engine(data_dir: &Path) {
    if engine_needed() && !engine_installed(data_dir) {
        let _ = download_voice_engine(data_dir, |_| {}).await;
    }
}

pub fn delete_voice_engine(data_dir: &Path) -> Result<(), String> {
    let dir = engine_dir(data_dir);
    if dir.is_dir() {
        fs::remove_dir_all(&dir).map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct VoicePackInfo {
    pub id: String,
    pub name: String,
    pub locales: Vec<String>,
    pub size_bytes: u64,
    pub license: String,
    pub source: String,
    pub installed: bool,
    pub installed_bytes: u64,
    /// Bộ máy đọc giọng đã sẵn sàng chưa (PC luôn true, Android cần gói tải riêng).
    pub engine_installed: bool,
}

fn voices_dir(data_dir: &Path) -> PathBuf {
    data_dir.join("voices")
}

fn pack_dir(data_dir: &Path, def: &VoicePackDef) -> PathBuf {
    voices_dir(data_dir).join(def.id)
}

fn dir_size(dir: &Path) -> u64 {
    let mut total = 0;
    if let Ok(entries) = fs::read_dir(dir) {
        for e in entries.flatten() {
            let p = e.path();
            if p.is_dir() {
                total += dir_size(&p);
            } else if let Ok(m) = e.metadata() {
                total += m.len();
            }
        }
    }
    total
}

fn is_installed(data_dir: &Path, def: &VoicePackDef) -> bool {
    pack_dir(data_dir, def).join("installed.json").is_file()
}

pub fn list_voice_packs(data_dir: &Path) -> Vec<VoicePackInfo> {
    PACKS
        .iter()
        .map(|def| {
            let installed = is_installed(data_dir, def);
            VoicePackInfo {
                id: def.id.to_string(),
                name: def.name.to_string(),
                locales: def.locales.iter().map(|s| s.to_string()).collect(),
                size_bytes: def.size_bytes,
                license: def.license.to_string(),
                source: def.source.to_string(),
                installed,
                installed_bytes: if installed {
                    dir_size(&pack_dir(data_dir, def))
                } else {
                    0
                },
                engine_installed: engine_installed(data_dir),
            }
        })
        .collect()
}

fn find_pack(id: &str) -> Result<&'static VoicePackDef, String> {
    PACKS
        .iter()
        .find(|p| p.id == id)
        .ok_or_else(|| format!("Không có gói giọng {id}"))
}

async fn download_verified<F>(
    client: &reqwest::Client,
    file_name: &str,
    expected_sha: &str,
    dest: &Path,
    expected_size: u64,
    on_progress: &F,
) -> Result<(), String>
where
    F: Fn(u8),
{
    let url = format!("{BASE}/{file_name}");
    let mut resp = client
        .get(&url)
        .send()
        .await
        .map_err(|e| format!("Không tải được {file_name}: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("Tải {file_name} lỗi HTTP {}", resp.status()));
    }
    let total = resp.content_length().unwrap_or(expected_size);
    // File đúng SHA ghim phải đúng kích thước kỳ vọng; cho dư một khoảng nhỏ
    // phòng metadata, vượt xa là nguồn đã đổi/hỏng -> dừng sớm, không ngốn RAM.
    let cap = expected_size
        .saturating_add(1024 * 1024)
        .min(MAX_VOICE_DOWNLOAD_BYTES);
    if total > cap {
        return Err(format!(
            "File {file_name} khai báo {total} byte, vượt kích thước kỳ vọng {expected_size}, không tải."
        ));
    }
    let mut bytes = Vec::new();
    let mut downloaded: u64 = 0;
    let mut last_pct: u8 = 0;
    on_progress(0);
    while let Some(chunk) = resp
        .chunk()
        .await
        .map_err(|e| format!("Đọc dữ liệu {file_name} lỗi: {e}"))?
    {
        downloaded += chunk.len() as u64;
        if downloaded > cap {
            return Err(format!(
                "File {file_name} tải về vượt kích thước kỳ vọng, huỷ cài đặt."
            ));
        }
        bytes.extend_from_slice(&chunk);
        if total > 0 {
            let pct = ((downloaded.saturating_mul(100)) / total).min(99) as u8;
            if pct != last_pct {
                last_pct = pct;
                on_progress(pct);
            }
        }
    }
    on_progress(99);
    let sha = hex::encode(Sha256::digest(&bytes));
    if sha != expected_sha {
        return Err(format!(
            "SHA-256 của {file_name} không khớp (tải hỏng hoặc nguồn đã đổi), không cài."
        ));
    }
    fs::write(dest, &bytes).map_err(|e| e.to_string())
}

/// Cài gói từ thư mục tạm đã có archive (+ lexicon phụ): giải nén, ghi
/// installed.json, chuyển vào voices/<id>/. Dùng chung cho tải tự động
/// trong app và nhập zip tải thủ công.
fn install_from_tmp(data_dir: &Path, def: &VoicePackDef, tmp: &Path) -> Result<(), String> {
    let archive_path = tmp.join(def.archive);
    // Giải nén tar.bz2, bỏ espeak-ng-data (~18 MB, sherpa v2 không đọc).
    let file = fs::File::open(&archive_path).map_err(|e| e.to_string())?;
    let decoder = bzip2::read::BzDecoder::new(file);
    let mut archive = tar::Archive::new(decoder);
    let mut entry_count: usize = 0;
    let mut total_decompressed: u64 = 0;
    for entry in archive.entries().map_err(|e| e.to_string())? {
        let mut entry = entry.map_err(|e| e.to_string())?;
        entry_count += 1;
        if entry_count > MAX_VOICE_ARCHIVE_ENTRIES {
            return Err("Archive gói giọng có quá nhiều file, không cài.".to_string());
        }
        total_decompressed = total_decompressed.saturating_add(entry.size());
        if total_decompressed > MAX_VOICE_DECOMPRESSED_BYTES {
            return Err("Archive gói giọng giải nén vượt giới hạn dung lượng, không cài.".into());
        }
        // Không giải nén symlink/hardlink: tránh ghi ra ngoài thư mục tạm
        // qua liên kết trỏ đi nơi khác.
        let kind = entry.header().entry_type();
        if kind.is_symlink() || kind.is_hard_link() {
            return Err("Archive gói giọng chứa symlink/hardlink, không cài.".to_string());
        }
        let path = entry.path().map_err(|e| e.to_string())?.into_owned();
        if path
            .components()
            .any(|c| c.as_os_str() == "espeak-ng-data")
        {
            continue;
        }
        // Chống path traversal trong tarball.
        if path
            .components()
            .any(|c| matches!(c, std::path::Component::ParentDir))
        {
            continue;
        }
        entry.unpack_in(tmp).map_err(|e| e.to_string())?;
    }
    let _ = fs::remove_file(&archive_path);
    if !tmp.join(def.model_dir).is_dir() {
        return Err(format!(
            "Gói giọng thiếu thư mục model {}, file có thể hỏng.",
            def.model_dir
        ));
    }
    let meta = serde_json::json!({
        "id": def.id,
        "archive": def.archive,
        "sha256": def.sha256,
        "license": def.license,
        "source": def.source,
    });
    fs::write(tmp.join("installed.json"), meta.to_string()).map_err(|e| e.to_string())?;
    let dest = pack_dir(data_dir, def);
    let _ = fs::remove_dir_all(&dest);
    fs::rename(tmp, &dest).map_err(|e| e.to_string())?;
    Ok(())
}

fn fresh_tmp(data_dir: &Path, def: &VoicePackDef) -> Result<PathBuf, String> {
    let root = voices_dir(data_dir);
    fs::create_dir_all(&root).map_err(|e| e.to_string())?;
    let tmp = root.join(format!(".tmp-{}", def.id));
    let _ = fs::remove_dir_all(&tmp);
    fs::create_dir_all(&tmp).map_err(|e| e.to_string())?;
    Ok(tmp)
}

fn pack_info(data_dir: &Path, def: &VoicePackDef) -> VoicePackInfo {
    list_voice_packs(data_dir)
        .into_iter()
        .find(|p| p.id == def.id)
        .unwrap()
}

pub async fn download_voice_pack<F>(
    data_dir: &Path,
    pack_id: &str,
    on_progress: F,
) -> Result<VoicePackInfo, String>
where
    F: Fn(u8),
{
    let def = find_pack(pack_id)?;
    let tmp = fresh_tmp(data_dir, def)?;

    let result = async {
        let client = reqwest::Client::builder()
            .timeout(std::time::Duration::from_secs(300))
            .user_agent("R-Trans")
            .build()
            .map_err(|e| e.to_string())?;
        let extra_size = def.extra_file.map(|(_, s, _)| s).unwrap_or(0);
        let archive_size = def.size_bytes.saturating_sub(extra_size);
        let on_archive = |p: u8| {
            let scaled = if extra_size > 0 {
                (p as u64 * archive_size / def.size_bytes.max(1)).min(95) as u8
            } else {
                p
            };
            on_progress(scaled);
        };
        download_verified(
            &client,
            def.archive,
            def.sha256,
            &tmp.join(def.archive),
            archive_size,
            &on_archive,
        )
        .await?;
        if let Some((name, size, sha)) = def.extra_file {
            let base_pct = (archive_size * 100 / def.size_bytes.max(1)).min(95) as u8;
            let on_extra = |p: u8| {
                let scaled = base_pct + ((p as u64 * (99 - base_pct as u64)) / 100) as u8;
                on_progress(scaled.min(99));
            };
            download_verified(&client, name, sha, &tmp.join(name), size, &on_extra).await?;
        }
        install_from_tmp(data_dir, def, &tmp)
    }
    .await;

    if result.is_err() {
        let _ = fs::remove_dir_all(&tmp);
    }
    result?;
    // Lần đầu tải gói giọng trên Android: tải kèm bộ máy đọc giọng.
    ensure_engine(data_dir).await;
    on_progress(100);
    Ok(pack_info(data_dir, def))
}

/// Nhập gói giọng từ file zip tải thủ công (như gói từ điển): zip chứa
/// `voice-pack.json` + archive model (+ lexicon phụ). Kiểm SHA-256 từng
/// file theo danh mục ghim sẵn trong app, sai là không cài.
pub fn import_voice_pack_zip(data_dir: &Path, zip_path: &Path) -> Result<VoicePackInfo, String> {
    let file = fs::File::open(zip_path)
        .map_err(|e| format!("Không mở được file zip gói giọng: {e}"))?;
    let mut zip = zip::ZipArchive::new(file)
        .map_err(|e| format!("File không phải zip gói giọng hợp lệ: {e}"))?;

    // Zip gói bộ máy đọc giọng (engine.json): cài bộ máy thay vì gói giọng.
    if zip.by_name("engine.json").is_ok() {
        let bytes = fs::read(zip_path).map_err(|e| e.to_string())?;
        install_engine_from_zip_bytes(data_dir, &bytes)?;
        let info = voice_engine_info(data_dir);
        return Ok(VoicePackInfo {
            id: info.id,
            name: info.name,
            locales: vec![],
            size_bytes: info.size_bytes,
            license: info.license,
            source: info.source,
            installed: info.installed,
            installed_bytes: info.installed_bytes,
            engine_installed: info.installed,
        });
    }

    // Nhận diện gói: ưu tiên voice-pack.json, thiếu thì theo tên archive.
    let mut def: Option<&'static VoicePackDef> = None;
    if let Ok(mut entry) = zip.by_name("voice-pack.json") {
        let bytes = read_limited(&mut entry, 1024 * 1024)?;
        let text = String::from_utf8(bytes)
            .map_err(|_| "voice-pack.json trong zip không phải UTF-8.".to_string())?;
        let meta: serde_json::Value =
            serde_json::from_str(&text).map_err(|_| "voice-pack.json trong zip bị hỏng.")?;
        if let Some(id) = meta.get("id").and_then(|v| v.as_str()) {
            def = Some(find_pack(id)?);
        }
    }
    if def.is_none() {
        for i in 0..zip.len() {
            let entry = zip.by_index(i).map_err(|e| e.to_string())?;
            if let Some(found) = PACKS.iter().find(|p| p.archive == entry.name()) {
                def = Some(found);
                break;
            }
        }
    }
    let def = def.ok_or(
        "Zip không chứa gói giọng R-Trans nào (thiếu voice-pack.json và archive model).",
    )?;

    let tmp = fresh_tmp(data_dir, def)?;
    let result = (|| {
        // Chỉ đọc đúng các file theo danh mục, kiểm SHA-256 trước khi cài.
        let mut wanted: Vec<(&str, &str)> = vec![(def.archive, def.sha256)];
        if let Some((name, _size, sha)) = def.extra_file {
            wanted.push((name, sha));
        }
        for (name, expected_sha) in wanted {
            let mut entry = zip
                .by_name(name)
                .map_err(|_| format!("Zip thiếu file {name} của gói {}.", def.name))?;
            if entry.size() > MAX_VOICE_DOWNLOAD_BYTES {
                return Err(format!("File {name} trong zip quá lớn, không cài."));
            }
            let bytes = read_limited(&mut entry, MAX_VOICE_DOWNLOAD_BYTES)?;
            let sha = hex::encode(Sha256::digest(&bytes));
            if sha != expected_sha {
                return Err(format!(
                    "SHA-256 của {name} trong zip không khớp, không cài. Hãy tải lại gói."
                ));
            }
            fs::write(tmp.join(name), &bytes).map_err(|e| e.to_string())?;
        }
        install_from_tmp(data_dir, def, &tmp)
    })();
    if result.is_err() {
        let _ = fs::remove_dir_all(&tmp);
    }
    result?;
    Ok(pack_info(data_dir, def))
}

pub fn delete_voice_pack(data_dir: &Path, pack_id: &str) -> Result<(), String> {
    let def = find_pack(pack_id)?;
    let dir = pack_dir(data_dir, def);
    if dir.is_dir() {
        fs::remove_dir_all(&dir).map_err(|e| e.to_string())?;
    }
    Ok(())
}

fn base64_encode(bytes: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(bytes.len().div_ceil(3) * 4);
    for chunk in bytes.chunks(3) {
        let b = [chunk[0], *chunk.get(1).unwrap_or(&0), *chunk.get(2).unwrap_or(&0)];
        out.push(TABLE[(b[0] >> 2) as usize] as char);
        out.push(TABLE[(((b[0] & 3) << 4) | (b[1] >> 4)) as usize] as char);
        out.push(if chunk.len() > 1 {
            TABLE[(((b[1] & 15) << 2) | (b[2] >> 6)) as usize] as char
        } else {
            '='
        });
        out.push(if chunk.len() > 2 {
            TABLE[(b[2] & 63) as usize] as char
        } else {
            '='
        });
    }
    out
}

fn wav_bytes(samples: &[f32], sample_rate: i32) -> Vec<u8> {
    let mut out = Vec::with_capacity(44 + samples.len() * 2);
    let data_len = (samples.len() * 2) as u32;
    out.extend_from_slice(b"RIFF");
    out.extend_from_slice(&(36 + data_len).to_le_bytes());
    out.extend_from_slice(b"WAVEfmt ");
    out.extend_from_slice(&16u32.to_le_bytes());
    out.extend_from_slice(&1u16.to_le_bytes());
    out.extend_from_slice(&1u16.to_le_bytes());
    out.extend_from_slice(&(sample_rate as u32).to_le_bytes());
    out.extend_from_slice(&((sample_rate as u32) * 2).to_le_bytes());
    out.extend_from_slice(&2u16.to_le_bytes());
    out.extend_from_slice(&16u16.to_le_bytes());
    out.extend_from_slice(b"data");
    out.extend_from_slice(&data_len.to_le_bytes());
    for s in samples {
        let v = (s.clamp(-1.0, 1.0) * 32767.0) as i16;
        out.extend_from_slice(&v.to_le_bytes());
    }
    out
}

/// Tham số đọc offline dùng chung cho hai backend: PC link tĩnh crate
/// sherpa-onnx, Android nạp động gói bộ máy tải riêng qua C API.
struct SynthParams {
    engine: Engine,
    model: String,
    tokens: String,
    lexicon: Option<String>,
    rule_fsts: Option<String>,
    supertonic_dir: String,
    locale: String,
}

fn synth_params(data_dir: &Path, def: &VoicePackDef, locale: &str) -> SynthParams {
    let dir = pack_dir(data_dir, def).join(def.model_dir);
    let path_str = |p: PathBuf| p.to_string_lossy().into_owned();
    let lexicon = match def.id {
        "voice-zh" => Some(path_str(dir.join("lexicon.txt"))),
        _ => def
            .extra_file
            .map(|(name, _, _)| path_str(pack_dir(data_dir, def).join(name))),
    };
    let rule_fsts = if def.id == "voice-zh" {
        Some(
            ["phone.fst", "date.fst", "number.fst"]
                .iter()
                .map(|f| path_str(dir.join(f)))
                .collect::<Vec<_>>()
                .join(","),
        )
    } else {
        None
    };
    SynthParams {
        engine: def.engine,
        model: path_str(dir.join(def.model_file)),
        tokens: path_str(dir.join("tokens.txt")),
        lexicon,
        rule_fsts,
        supertonic_dir: path_str(dir),
        locale: locale.to_string(),
    }
}

/// Đọc offline bằng gói giọng đã cài. Trả base64 WAV.
/// Lỗi "NO_VOICE_PACK" khi chưa cài gói cho locale này, "NO_VOICE_ENGINE"
/// khi có gói giọng nhưng chưa tải bộ máy (Android) — giao diện rơi xuống
/// giọng hệ thống/online và nhắc tải bộ máy.
pub fn synthesize(data_dir: &Path, text: &str, locale: &str) -> Result<String, String> {
    let def = PACKS
        .iter()
        .find(|p| p.locales.contains(&locale) && is_installed(data_dir, p))
        .ok_or_else(|| "NO_VOICE_PACK".to_string())?;
    if !engine_installed(data_dir) {
        return Err(
            "NO_VOICE_ENGINE: đã có gói giọng nhưng chưa tải bộ máy đọc giọng offline. Vào Cá nhân → Gói giọng nói offline để tải bộ máy (một lần)."
                .to_string(),
        );
    }
    let params = synth_params(data_dir, def, locale);
    let (samples, sample_rate) = synth_backend(data_dir, &params, text)?;
    if samples.is_empty() {
        return Err("Gói giọng offline trả âm thanh rỗng.".to_string());
    }
    Ok(base64_encode(&wav_bytes(&samples, sample_rate)))
}

#[cfg(not(any(target_os = "android", feature = "voice-engine-dlopen")))]
fn synth_backend(
    _data_dir: &Path,
    params: &SynthParams,
    text: &str,
) -> Result<(Vec<f32>, i32), String> {
    let dir = Path::new(&params.supertonic_dir);
    let path_str = |p: PathBuf| p.to_string_lossy().into_owned();
    let config = match params.engine {
        Engine::Vits => sherpa_onnx::OfflineTtsConfig {
            model: sherpa_onnx::OfflineTtsModelConfig {
                vits: sherpa_onnx::OfflineTtsVitsModelConfig {
                    model: Some(params.model.clone()),
                    tokens: Some(params.tokens.clone()),
                    lexicon: params.lexicon.clone(),
                    ..Default::default()
                },
                num_threads: 2,
                provider: Some("cpu".to_string()),
                ..Default::default()
            },
            rule_fsts: params.rule_fsts.clone(),
            ..Default::default()
        },
        Engine::Supertonic => sherpa_onnx::OfflineTtsConfig {
            model: sherpa_onnx::OfflineTtsModelConfig {
                supertonic: sherpa_onnx::OfflineTtsSupertonicModelConfig {
                    duration_predictor: Some(path_str(dir.join("duration_predictor.int8.onnx"))),
                    text_encoder: Some(path_str(dir.join("text_encoder.int8.onnx"))),
                    vector_estimator: Some(path_str(dir.join("vector_estimator.int8.onnx"))),
                    vocoder: Some(path_str(dir.join("vocoder.int8.onnx"))),
                    tts_json: Some(path_str(dir.join("tts.json"))),
                    unicode_indexer: Some(path_str(dir.join("unicode_indexer.bin"))),
                    voice_style: Some(path_str(dir.join("voice.bin"))),
                },
                num_threads: 2,
                provider: Some("cpu".to_string()),
                ..Default::default()
            },
            ..Default::default()
        },
    };
    let tts = sherpa_onnx::OfflineTts::create(&config)
        .ok_or_else(|| "Không khởi tạo được gói giọng offline.".to_string())?;
    let mut gen = sherpa_onnx::GenerationConfig {
        sid: 0,
        speed: 1.0,
        ..Default::default()
    };
    if params.engine == Engine::Supertonic {
        gen.num_steps = 8;
        let mut extra = HashMap::new();
        extra.insert(
            "lang".to_string(),
            serde_json::Value::String(params.locale[..2].to_string()),
        );
        gen.extra = Some(extra);
    }
    let audio = tts
        .generate_with_config::<fn(&[f32], f32) -> bool>(text, &gen, None)
        .ok_or_else(|| "Gói giọng offline không đọc được câu này.".to_string())?;
    Ok((audio.samples().to_vec(), audio.sample_rate()))
}

// ---- Backend nạp động (Android + test desktop): dlopen gói bộ máy ----
// Cấu trúc repr(C) khớp c-api.h của sherpa-onnx v2.0.4 (kiểm chứng khi
// đóng gói bộ máy: đổi phiên bản bộ máy phải đối chiếu lại header).

#[cfg(any(target_os = "android", feature = "voice-engine-dlopen"))]
mod ffi {
    use std::ffi::{c_char, c_float, c_int, c_void};

    #[repr(C)]
    #[derive(Clone, Copy)]
    pub struct VitsConfig {
        pub model: *const c_char,
        pub lexicon: *const c_char,
        pub tokens: *const c_char,
        pub data_dir: *const c_char,
        pub noise_scale: c_float,
        pub noise_scale_w: c_float,
        pub length_scale: c_float,
        pub dict_dir: *const c_char,
    }
    #[repr(C)]
    #[derive(Clone, Copy)]
    pub struct MatchaConfig {
        pub acoustic_model: *const c_char,
        pub vocoder: *const c_char,
        pub lexicon: *const c_char,
        pub tokens: *const c_char,
        pub data_dir: *const c_char,
        pub noise_scale: c_float,
        pub length_scale: c_float,
        pub dict_dir: *const c_char,
    }
    #[repr(C)]
    #[derive(Clone, Copy)]
    pub struct KokoroConfig {
        pub model: *const c_char,
        pub voices: *const c_char,
        pub tokens: *const c_char,
        pub data_dir: *const c_char,
        pub length_scale: c_float,
        pub dict_dir: *const c_char,
        pub lexicon: *const c_char,
        pub lang: *const c_char,
    }
    #[repr(C)]
    #[derive(Clone, Copy)]
    pub struct KittenConfig {
        pub model: *const c_char,
        pub voices: *const c_char,
        pub tokens: *const c_char,
        pub data_dir: *const c_char,
        pub length_scale: c_float,
        pub lexicon: *const c_char,
    }
    #[repr(C)]
    #[derive(Clone, Copy)]
    pub struct ZipvoiceConfig {
        pub tokens: *const c_char,
        pub encoder: *const c_char,
        pub decoder: *const c_char,
        pub vocoder: *const c_char,
        pub data_dir: *const c_char,
        pub lexicon: *const c_char,
        pub feat_scale: c_float,
        pub t_shift: c_float,
        pub target_rms: c_float,
        pub guidance_scale: c_float,
    }
    #[repr(C)]
    #[derive(Clone, Copy)]
    pub struct PocketConfig {
        pub lm_flow: *const c_char,
        pub lm_main: *const c_char,
        pub encoder: *const c_char,
        pub decoder: *const c_char,
        pub text_conditioner: *const c_char,
        pub vocab_json: *const c_char,
        pub token_scores_json: *const c_char,
        pub voice_embedding_cache_capacity: c_int,
    }
    #[repr(C)]
    #[derive(Clone, Copy)]
    pub struct SupertonicConfig {
        pub duration_predictor: *const c_char,
        pub text_encoder: *const c_char,
        pub vector_estimator: *const c_char,
        pub vocoder: *const c_char,
        pub tts_json: *const c_char,
        pub unicode_indexer: *const c_char,
        pub voice_style: *const c_char,
    }
    #[repr(C)]
    #[derive(Clone, Copy)]
    pub struct ModelConfig {
        pub vits: VitsConfig,
        pub num_threads: c_int,
        pub debug: c_int,
        pub provider: *const c_char,
        pub matcha: MatchaConfig,
        pub kokoro: KokoroConfig,
        pub kitten: KittenConfig,
        pub zipvoice: ZipvoiceConfig,
        pub pocket: PocketConfig,
        pub supertonic: SupertonicConfig,
    }
    #[repr(C)]
    #[derive(Clone, Copy)]
    pub struct TtsConfig {
        pub model: ModelConfig,
        pub rule_fsts: *const c_char,
        pub max_num_sentences: c_int,
        pub rule_fars: *const c_char,
        pub silence_scale: c_float,
    }
    #[repr(C)]
    pub struct GeneratedAudio {
        pub samples: *const c_float,
        pub n: c_int,
        pub sample_rate: c_int,
    }
    #[repr(C)]
    #[derive(Clone, Copy)]
    pub struct GenerationConfig {
        pub silence_scale: c_float,
        pub speed: c_float,
        pub sid: c_int,
        pub reference_audio: *const c_float,
        pub reference_audio_len: c_int,
        pub reference_sample_rate: c_int,
        pub reference_text: *const c_char,
        pub num_steps: c_int,
        pub extra: *const c_char,
        pub phoneme_codepoints: *const c_int,
        pub phoneme_codepoints_lens: *const c_int,
        pub phoneme_codepoints_num_sentences: c_int,
        pub tokens: *const *const c_char,
        pub tokens_lens: *const c_int,
        pub tokens_num_sentences: c_int,
    }

    pub type CreateTts = unsafe extern "C" fn(*const TtsConfig) -> *const c_void;
    pub type DestroyTts = unsafe extern "C" fn(*const c_void);
    pub type Generate = unsafe extern "C" fn(
        *const c_void,
        *const c_char,
        *const GenerationConfig,
        Option<unsafe extern "C" fn(*const c_float, c_int, c_float, *mut c_void) -> c_int>,
        *mut c_void,
    ) -> *const GeneratedAudio;
    pub type DestroyAudio = unsafe extern "C" fn(*const GeneratedAudio);
}

#[cfg(any(target_os = "android", feature = "voice-engine-dlopen"))]
fn synth_backend(
    data_dir: &Path,
    params: &SynthParams,
    text: &str,
) -> Result<(Vec<f32>, i32), String> {
    use std::ffi::CString;
    use std::ptr::null;

    let dir = engine_dir(data_dir);
    // Nạp ONNX Runtime trước (GLOBAL) để thư viện C API tìm thấy phụ thuộc
    // trong cùng thư mục gói bộ máy, không cần RUNPATH.
    let ort_path = dir.join("libonnxruntime.so");
    let api_path = dir.join("libsherpa-onnx-c-api.so");
    let load = |path: &Path, global: bool| -> Result<libloading::Library, String> {
        let flags = if global {
            libloading::os::unix::RTLD_NOW | libloading::os::unix::RTLD_GLOBAL
        } else {
            libloading::os::unix::RTLD_NOW
        };
        unsafe { libloading::os::unix::Library::open(Some(path), flags) }
            .map(|l| libloading::Library::from(l))
            .map_err(|e| format!("Không nạp được bộ máy giọng {}: {e}", path.display()))
    };
    let _ort = load(&ort_path, true)?;
    let api = load(&api_path, false)?;

    // Giữ CString sống tới khi đọc xong.
    let mut strings: Vec<CString> = Vec::new();
    let mut cstr = |s: &str, strings: &mut Vec<CString>| -> *const std::ffi::c_char {
        strings.push(CString::new(s).unwrap_or_default());
        strings.last().unwrap().as_ptr()
    };
    let model = cstr(&params.model, &mut strings);
    let tokens = cstr(&params.tokens, &mut strings);
    let lexicon = params
        .lexicon
        .as_deref()
        .map(|s| cstr(s, &mut strings))
        .unwrap_or(null());
    let rule_fsts = params
        .rule_fsts
        .as_deref()
        .map(|s| cstr(s, &mut strings))
        .unwrap_or(null());
    let provider = cstr("cpu", &mut strings);
    let sup_dir = Path::new(&params.supertonic_dir);
    let sup = |name: &str, strings: &mut Vec<CString>| {
        cstr(&sup_dir.join(name).to_string_lossy(), strings)
    };
    let (dp, te, ve, voc, tj, ui, vs) = if params.engine == Engine::Supertonic {
        (
            sup("duration_predictor.int8.onnx", &mut strings),
            sup("text_encoder.int8.onnx", &mut strings),
            sup("vector_estimator.int8.onnx", &mut strings),
            sup("vocoder.int8.onnx", &mut strings),
            sup("tts.json", &mut strings),
            sup("unicode_indexer.bin", &mut strings),
            sup("voice.bin", &mut strings),
        )
    } else {
        (null(), null(), null(), null(), null(), null(), null())
    };

    // SAFETY: cấu trúc zeroed khớp c-api.h v2.0.4; con trỏ chuỗi trỏ vào
    // `strings` còn sống; thư viện giữ trong `_ort`/`api` tới cuối hàm.
    unsafe {
        let mut config: ffi::TtsConfig = std::mem::zeroed();
        config.model.num_threads = 2;
        config.model.provider = provider;
        config.rule_fsts = rule_fsts;
        match params.engine {
            Engine::Vits => {
                config.model.vits.model = model;
                config.model.vits.tokens = tokens;
                config.model.vits.lexicon = lexicon;
                config.model.vits.noise_scale = 0.667;
                config.model.vits.noise_scale_w = 0.8;
                config.model.vits.length_scale = 1.0;
            }
            Engine::Supertonic => {
                config.model.supertonic.duration_predictor = dp;
                config.model.supertonic.text_encoder = te;
                config.model.supertonic.vector_estimator = ve;
                config.model.supertonic.vocoder = voc;
                config.model.supertonic.tts_json = tj;
                config.model.supertonic.unicode_indexer = ui;
                config.model.supertonic.voice_style = vs;
            }
        }
        let create: libloading::Symbol<ffi::CreateTts> = api
            .get(b"SherpaOnnxCreateOfflineTts\0")
            .map_err(|e| format!("Bộ máy giọng thiếu hàm tạo TTS: {e}"))?;
        let destroy: libloading::Symbol<ffi::DestroyTts> = api
            .get(b"SherpaOnnxDestroyOfflineTts\0")
            .map_err(|e| e.to_string())?;
        let generate: libloading::Symbol<ffi::Generate> = api
            .get(b"SherpaOnnxOfflineTtsGenerateWithConfig\0")
            .map_err(|e| e.to_string())?;
        let destroy_audio: libloading::Symbol<ffi::DestroyAudio> = api
            .get(b"SherpaOnnxDestroyOfflineTtsGeneratedAudio\0")
            .map_err(|e| e.to_string())?;

        let tts = create(&config);
        if tts.is_null() {
            return Err("Không khởi tạo được gói giọng offline (bộ máy tải riêng).".into());
        }
        let text_c = CString::new(text).map_err(|_| "Văn bản chứa ký tự NUL.".to_string())?;
        let extra_c = CString::new(format!("{{\"lang\":\"{}\"}}", &params.locale[..2]))
            .unwrap_or_default();
        let mut gen: ffi::GenerationConfig = std::mem::zeroed();
        gen.speed = 1.0;
        gen.sid = 0;
        if params.engine == Engine::Supertonic {
            gen.num_steps = 8;
            gen.extra = extra_c.as_ptr();
        }
        let audio = generate(tts, text_c.as_ptr(), &gen, None, std::ptr::null_mut());
        if audio.is_null() {
            destroy(tts);
            return Err("Gói giọng offline không đọc được câu này.".into());
        }
        let samples = if (*audio).samples.is_null() || (*audio).n <= 0 {
            Vec::new()
        } else {
            std::slice::from_raw_parts((*audio).samples, (*audio).n as usize).to_vec()
        };
        let sample_rate = (*audio).sample_rate;
        destroy_audio(audio);
        destroy(tts);
        Ok((samples, sample_rate))
    }
}


// Giữ Read trong scope cho BzDecoder trên một số target.
#[allow(dead_code)]
fn _read_marker<R: Read>(_: R) {}

#[cfg(test)]
mod tests {
    use super::*;

    /// Test đọc thật khi có gói giọng mẫu: đặt RTRANS_VOICE_TEST_DIR trỏ tới
    /// thư mục chứa voices/<pack>/ đã cài, RTRANS_VOICE_TEST_LOCALE=vi-VN.
    #[test]
    fn synthesize_real_voice_pack() {
        let Ok(dir) = std::env::var("RTRANS_VOICE_TEST_DIR") else {
            return;
        };
        let locale = std::env::var("RTRANS_VOICE_TEST_LOCALE").unwrap_or("vi-VN".into());
        let text = std::env::var("RTRANS_VOICE_TEST_TEXT")
            .unwrap_or("Chúc mừng, bạn đã làm rất tốt!".into());
        let wav = synthesize(Path::new(&dir), &text, &locale).expect("synthesize");
        assert!(wav.len() > 10_000, "wav base64 quá ngắn: {}", wav.len());
        println!("OK locale={locale} wav_base64_len={}", wav.len());
    }

    /// Test nhập zip bộ máy: RTRANS_ENGINE_ZIP trỏ tới
    /// r-trans-voice-engine-android-arm64.zip.
    #[test]
    fn import_engine_zip_real() {
        let Ok(zip) = std::env::var("RTRANS_ENGINE_ZIP") else {
            return;
        };
        let dir = std::env::temp_dir().join("rtrans-engine-import-test");
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        let info = import_voice_pack_zip(&dir, Path::new(&zip)).expect("import engine zip");
        assert_eq!(info.id, ENGINE_ID);
        assert!(info.installed, "bộ máy chưa installed");
        println!("OK import engine installed_bytes={}", info.installed_bytes);
        let _ = fs::remove_dir_all(&dir);
    }

    /// Test nhập zip thủ công: RTRANS_VOICE_ZIP trỏ tới r-trans-voice-*.zip
    /// đóng bằng scripts/build_voice_release.py.
    #[test]
    fn import_voice_zip_real() {
        let Ok(zip) = std::env::var("RTRANS_VOICE_ZIP") else {
            return;
        };
        let dir = std::env::var("RTRANS_VOICE_TEST_OUT")
            .map(PathBuf::from)
            .unwrap_or_else(|_| std::env::temp_dir().join("rtrans-voice-import-test"));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        let info = import_voice_pack_zip(&dir, Path::new(&zip)).expect("import zip");
        assert!(info.installed, "gói {} chưa installed", info.id);
        println!("OK import {} installed_bytes={}", info.id, info.installed_bytes);
        if std::env::var_os("RTRANS_VOICE_TEST_OUT").is_none() {
            let _ = fs::remove_dir_all(&dir);
        }
    }
}
