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

async fn download_verified(
    client: &reqwest::Client,
    file_name: &str,
    expected_sha: &str,
    dest: &Path,
) -> Result<(), String> {
    let url = format!("{BASE}/{file_name}");
    let resp = client
        .get(&url)
        .send()
        .await
        .map_err(|e| format!("Không tải được {file_name}: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("Tải {file_name} lỗi HTTP {}", resp.status()));
    }
    let bytes = resp
        .bytes()
        .await
        .map_err(|e| format!("Đọc dữ liệu {file_name} lỗi: {e}"))?;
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
    for entry in archive.entries().map_err(|e| e.to_string())? {
        let mut entry = entry.map_err(|e| e.to_string())?;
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

pub async fn download_voice_pack(
    data_dir: &Path,
    pack_id: &str,
) -> Result<VoicePackInfo, String> {
    let def = find_pack(pack_id)?;
    let tmp = fresh_tmp(data_dir, def)?;

    let result = async {
        let client = reqwest::Client::builder()
            .user_agent("R-Trans")
            .build()
            .map_err(|e| e.to_string())?;
        download_verified(&client, def.archive, def.sha256, &tmp.join(def.archive)).await?;
        if let Some((name, _size, sha)) = def.extra_file {
            download_verified(&client, name, sha, &tmp.join(name)).await?;
        }
        install_from_tmp(data_dir, def, &tmp)
    }
    .await;

    if result.is_err() {
        let _ = fs::remove_dir_all(&tmp);
    }
    result?;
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

    // Nhận diện gói: ưu tiên voice-pack.json, thiếu thì theo tên archive.
    let mut def: Option<&'static VoicePackDef> = None;
    if let Ok(mut entry) = zip.by_name("voice-pack.json") {
        let mut text = String::new();
        entry
            .read_to_string(&mut text)
            .map_err(|e| e.to_string())?;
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
            let mut bytes = Vec::new();
            entry
                .read_to_end(&mut bytes)
                .map_err(|e| e.to_string())?;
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

/// Đọc offline bằng gói giọng đã cài. Trả base64 WAV.
/// Lỗi "NO_VOICE_PACK" khi chưa cài gói cho locale này (giao diện rơi
/// xuống giọng hệ thống/online).
pub fn synthesize(data_dir: &Path, text: &str, locale: &str) -> Result<String, String> {
    let def = PACKS
        .iter()
        .find(|p| p.locales.contains(&locale) && is_installed(data_dir, p))
        .ok_or_else(|| "NO_VOICE_PACK".to_string())?;
    let dir = pack_dir(data_dir, def).join(def.model_dir);
    let path_str = |p: PathBuf| p.to_string_lossy().into_owned();

    let config = match def.engine {
        Engine::Vits => {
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
            sherpa_onnx::OfflineTtsConfig {
                model: sherpa_onnx::OfflineTtsModelConfig {
                    vits: sherpa_onnx::OfflineTtsVitsModelConfig {
                        model: Some(path_str(dir.join(def.model_file))),
                        tokens: Some(path_str(dir.join("tokens.txt"))),
                        lexicon,
                        ..Default::default()
                    },
                    num_threads: 2,
                    provider: Some("cpu".to_string()),
                    ..Default::default()
                },
                rule_fsts,
                ..Default::default()
            }
        }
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
    if def.engine == Engine::Supertonic {
        gen.num_steps = 8;
        let mut extra = HashMap::new();
        extra.insert(
            "lang".to_string(),
            serde_json::Value::String(locale[..2].to_string()),
        );
        gen.extra = Some(extra);
    }
    let audio = tts
        .generate_with_config::<fn(&[f32], f32) -> bool>(text, &gen, None)
        .ok_or_else(|| "Gói giọng offline không đọc được câu này.".to_string())?;
    if audio.samples().is_empty() {
        return Err("Gói giọng offline trả âm thanh rỗng.".to_string());
    }
    Ok(base64_encode(&wav_bytes(
        audio.samples(),
        audio.sample_rate(),
    )))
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
        let _ = fs::remove_dir_all(&dir);
    }
}
