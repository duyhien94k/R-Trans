//! P1 — Dịch văn bản: offline bằng dữ liệu từ điển khi khớp từ/cụm,
//! online qua Google (endpoint web không chính thức) hoặc API
//! OpenAI-compatible do người dùng tự cấu hình khóa.
//! Kiến trúc lai offline-first: kết quả luôn ghi rõ nguồn offline/online.
//! Tự viết theo ý tưởng, không sao chép code Foxtran (zip không có LICENSE).

use crate::models::{TranslateConfig, TranslateResult};
use crate::normalize::normalize;
use crate::search;
use serde_json::{json, Value};
use std::path::{Path, PathBuf};

pub const LANGS: [&str; 6] = ["vi", "en-GB", "en-US", "zh", "ja", "ko"];

pub fn is_valid_lang(code: &str) -> bool {
    LANGS.contains(&code)
}

/// Mã ngôn ngữ gửi cho dịch vụ online.
fn online_code(code: &str) -> &'static str {
    match code {
        "en-GB" | "en-US" => "en",
        "zh" => "zh-CN",
        "ja" => "ja",
        "ko" => "ko",
        _ => "vi",
    }
}

fn lang_name(code: &str) -> &'static str {
    match code {
        "en-GB" => "British English",
        "en-US" => "American English",
        "zh" => "Simplified Chinese",
        "ja" => "Japanese",
        "ko" => "Korean",
        _ => "Vietnamese",
    }
}

/// Kiểm tra ký tự đặc trưng tiếng Việt (không dùng khoảng 'À'..='Ỹ' vì
/// khoảng đó bao trùm cả Latin mở rộng, Hy Lạp, Cyrillic, Ả Rập...).
fn is_vietnamese_char(c: char) -> bool {
    matches!(
        c,
        'à' | 'á' | 'ả' | 'ã' | 'ạ'
            | 'ă' | 'ằ' | 'ắ' | 'ẳ' | 'ẵ' | 'ặ'
            | 'â' | 'ầ' | 'ấ' | 'ẩ' | 'ẫ' | 'ậ'
            | 'đ'
            | 'è' | 'é' | 'ẻ' | 'ẽ' | 'ẹ'
            | 'ê' | 'ề' | 'ế' | 'ể' | 'ễ' | 'ệ'
            | 'ì' | 'í' | 'ỉ' | 'ĩ' | 'ị'
            | 'ò' | 'ó' | 'ỏ' | 'õ' | 'ọ'
            | 'ô' | 'ồ' | 'ố' | 'ổ' | 'ỗ' | 'ộ'
            | 'ơ' | 'ờ' | 'ớ' | 'ở' | 'ỡ' | 'ợ'
            | 'ù' | 'ú' | 'ủ' | 'ũ' | 'ụ'
            | 'ư' | 'ừ' | 'ứ' | 'ử' | 'ữ' | 'ự'
            | 'ỳ' | 'ý' | 'ỷ' | 'ỹ' | 'ỵ'
            | 'À' | 'Á' | 'Ả' | 'Ã' | 'Ạ'
            | 'Ă' | 'Ằ' | 'Ắ' | 'Ẳ' | 'Ẵ' | 'Ặ'
            | 'Â' | 'Ầ' | 'Ấ' | 'Ẩ' | 'Ẫ' | 'Ậ'
            | 'Đ'
            | 'È' | 'É' | 'Ẻ' | 'Ẽ' | 'Ẹ'
            | 'Ê' | 'Ề' | 'Ế' | 'Ể' | 'Ễ' | 'Ệ'
            | 'Ì' | 'Í' | 'Ỉ' | 'Ĩ' | 'Ị'
            | 'Ò' | 'Ó' | 'Ỏ' | 'Õ' | 'Ọ'
            | 'Ô' | 'Ồ' | 'Ố' | 'Ổ' | 'Ỗ' | 'Ộ'
            | 'Ơ' | 'Ờ' | 'Ớ' | 'Ở' | 'Ỡ' | 'Ợ'
            | 'Ù' | 'Ú' | 'Ủ' | 'Ũ' | 'Ụ'
            | 'Ư' | 'Ừ' | 'Ứ' | 'Ử' | 'Ữ' | 'Ự'
            | 'Ỳ' | 'Ý' | 'Ỷ' | 'Ỹ' | 'Ỵ'
    )
}

/// Nhận diện ngôn ngữ nguồn theo script (heuristic, người dùng chọn tay được).
pub fn detect_language(text: &str) -> &'static str {
    let mut kana = 0;
    let mut hangul = 0;
    let mut han = 0;
    let mut viet = 0;
    let mut latin = 0;
    for c in text.chars() {
        match c {
            '\u{3040}'..='\u{30ff}' | '\u{31f0}'..='\u{31ff}' => kana += 1,
            '\u{ac00}'..='\u{d7a3}' | '\u{1100}'..='\u{11ff}' => hangul += 1,
            '\u{4e00}'..='\u{9fff}' => han += 1,
            c if is_vietnamese_char(c) => viet += 1,
            'a'..='z' | 'A'..='Z' => latin += 1,
            _ => {}
        }
    }
    if kana > 0 {
        "ja"
    } else if hangul > 0 {
        "ko"
    } else if han > 0 {
        "zh"
    } else if viet > 0 {
        "vi"
    } else if latin > 0 {
        "en-US"
    } else {
        "vi"
    }
}

/// Dịch offline: chỉ khi văn bản là từ/cụm ngắn khớp đúng một mục từ điển
/// theo đúng chiều ngôn ngữ. Trả None nếu không khớp (để chuyển online).
pub fn offline_translate(
    data_dir: &Path,
    text: &str,
    source: &str,
    target: &str,
) -> Option<String> {
    let trimmed = text.trim();
    if trimmed.is_empty() || trimmed.chars().count() > 80 || trimmed.split_whitespace().count() > 8 {
        return None;
    }
    let (pair, filter_lang) = if target == "vi" && source != "vi" {
        (format!("{source}-vi"), source)
    } else if source == "vi" && target != "vi" {
        (format!("vi-{target}"), target)
    } else {
        return None; // gói offline chỉ có cặp với tiếng Việt
    };
    let norm = normalize(trimmed);
    let results = search::search(data_dir, trimmed, 20, Some(filter_lang));
    for r in results {
        if r.lang_pair == pair && normalize(&r.headword) == norm {
            if let Ok(Some(detail)) = search::get_entry(data_dir, &r.pack_id, r.entry_id) {
                if !detail.meanings.is_empty() {
                    return Some(detail.meanings.join("; "));
                }
            }
            if !r.preview.is_empty() {
                return Some(r.preview);
            }
        }
    }
    None
}

fn chunk_text(text: &str, max_chars: usize) -> Vec<String> {
    let mut chunks = Vec::new();
    let mut current = String::new();
    for line in text.split_inclusive('\n') {
        if current.chars().count() + line.chars().count() > max_chars && !current.is_empty() {
            chunks.push(std::mem::take(&mut current));
        }
        if line.chars().count() > max_chars {
            // Dòng quá dài: cắt theo khoảng trắng/dấu câu gần nhất, luôn đúng biên ký tự UTF-8.
            let mut rest = line;
            while rest.chars().count() > max_chars {
                let mut last_break: Option<usize> = None;
                let mut hard_cut: usize = rest.len();
                for (char_idx, (byte_idx, c)) in rest.char_indices().enumerate() {
                    if char_idx >= max_chars {
                        hard_cut = byte_idx;
                        break;
                    }
                    if c == ' ' || c == '.' || c == '。' {
                        last_break = Some(byte_idx + c.len_utf8());
                    }
                }
                let cut = last_break.unwrap_or(hard_cut).max(
                    rest.chars().next().map(|c| c.len_utf8()).unwrap_or(0),
                );
                chunks.push(rest[..cut].to_string());
                rest = &rest[cut..];
            }
            current.push_str(rest);
        } else {
            current.push_str(line);
        }
    }
    if !current.is_empty() {
        chunks.push(current);
    }
    if chunks.is_empty() {
        chunks.push(String::new());
    }
    chunks
}

async fn google_translate(text: &str, source: &str, target: &str) -> Result<String, String> {
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(30))
        .build()
        .map_err(|e| e.to_string())?;
    let mut out = String::new();
    for chunk in chunk_text(text, 1500) {
        if chunk.trim().is_empty() {
            out.push_str(&chunk);
            continue;
        }
        let resp = client
            .get("https://translate.googleapis.com/translate_a/single")
            .query(&[
                ("client", "gtx"),
                ("sl", online_code(source)),
                ("tl", online_code(target)),
                ("dt", "t"),
                ("q", chunk.as_str()),
            ])
            .header("User-Agent", "Mozilla/5.0")
            .send()
            .await
            .map_err(|e| format!("Không gọi được Google Dịch: {e}"))?;
        if resp.status().as_u16() == 429 {
            return Err("Google Dịch đang giới hạn tần suất (429).".to_string());
        }
        if !resp.status().is_success() {
            return Err(format!("Google Dịch trả lỗi HTTP {}", resp.status()));
        }
        let value: Value = resp
            .json()
            .await
            .map_err(|e| format!("Không đọc được phản hồi Google Dịch: {e}"))?;
        // Định dạng: [[["bản dịch","gốc",...],...],...]
        let mut piece = String::new();
        if let Some(segments) = value.get(0).and_then(|v| v.as_array()) {
            for seg in segments {
                if let Some(t) = seg.get(0).and_then(|v| v.as_str()) {
                    piece.push_str(t);
                }
            }
        }
        if piece.is_empty() {
            return Err("Google Dịch trả kết quả rỗng.".to_string());
        }
        out.push_str(&piece);
    }
    Ok(out)
}


/// Dự phòng MyMemory: miễn phí, không cần khóa. Giới hạn ~500 ký tự/lần
/// gọi ẩn danh nên chia đoạn 450 ký tự.
async fn mymemory_translate(text: &str, source: &str, target: &str) -> Result<String, String> {
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(30))
        .build()
        .map_err(|e| e.to_string())?;
    let langpair = format!("{}|{}", online_code(source), online_code(target));
    let mut out = String::new();
    for chunk in chunk_text(text, 450) {
        if chunk.trim().is_empty() {
            out.push_str(&chunk);
            continue;
        }
        let resp = client
            .get("https://api.mymemory.translated.net/get")
            .query(&[("q", chunk.as_str()), ("langpair", langpair.as_str())])
            .header("User-Agent", "Mozilla/5.0")
            .send()
            .await
            .map_err(|e| format!("Không gọi được MyMemory: {e}"))?;
        if !resp.status().is_success() {
            return Err(format!("MyMemory trả lỗi HTTP {}", resp.status()));
        }
        let value: Value = resp
            .json()
            .await
            .map_err(|e| format!("Không đọc được phản hồi MyMemory: {e}"))?;
        let piece = value
            .pointer("/responseData/translatedText")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string();
        if piece.is_empty() || piece.to_uppercase().contains("QUERY LENGTH LIMIT") {
            return Err("MyMemory trả kết quả rỗng/giới hạn độ dài.".to_string());
        }
        out.push_str(&piece);
    }
    Ok(out)
}

/// Mặc định Google; 429/lỗi mạng thì chờ ngắn thử lại Google một lần,
/// vẫn lỗi thì tự chuyển MyMemory để không thành ngõ cụt.
/// Trả kèm nhãn nhà cung cấp thật đã dùng.
async fn google_with_fallback(
    text: &str,
    source: &str,
    target: &str,
) -> Result<(String, String), String> {
    match google_translate(text, source, target).await {
        Ok(out) => Ok((out, "Google Dịch (online)".to_string())),
        Err(first) => {
            tokio::time::sleep(std::time::Duration::from_secs(2)).await;
            match google_translate(text, source, target).await {
                Ok(out) => Ok((out, "Google Dịch (online)".to_string())),
                Err(_) => match mymemory_translate(text, source, target).await {
                    Ok(out) => Ok((
                        out,
                        "MyMemory (online, dự phòng khi Google lỗi)".to_string(),
                    )),
                    Err(mm) => Err(format!(
                        "{first} Dự phòng MyMemory cũng lỗi: {mm} Kiểm tra mạng rồi thử lại, \
                         hoặc bấm nút Cài đặt ở tab Dịch để đổi nhà cung cấp."
                    )),
                },
            }
        }
    }
}

pub fn validate_base_url(url: &str) -> Result<String, String> {
    let trimmed = url.trim().trim_end_matches('/').to_string();
    if trimmed.is_empty() {
        return Err("Chưa nhập Base URL của nhà cung cấp.".to_string());
    }
    let is_localhost = trimmed.starts_with("http://localhost")
        || trimmed.starts_with("http://127.0.0.1")
        || trimmed.starts_with("https://localhost");
    if !trimmed.starts_with("https://") && !is_localhost {
        return Err(
            "Base URL phải dùng HTTPS (chỉ localhost mới được dùng HTTP, vd Ollama/LM Studio)."
                .to_string(),
        );
    }
    Ok(trimmed)
}

async fn openai_translate(
    text: &str,
    source: &str,
    target: &str,
    config: &TranslateConfig,
    api_key: Option<&str>,
) -> Result<String, String> {
    let base = validate_base_url(&config.base_url)?;
    if config.model.trim().is_empty() {
        return Err("Chưa nhập tên model trong Cài đặt dịch.".to_string());
    }
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(120))
        .build()
        .map_err(|e| e.to_string())?;
    let system = format!(
        "You are a professional translator. Translate the user's text from {} to {}. \
         Preserve line breaks, paragraph structure, links, numbers, code blocks and \
         inline code exactly. Output only the translation, no explanations.",
        lang_name(source),
        lang_name(target)
    );
    let mut req = client
        .post(format!("{base}/chat/completions"))
        .json(&json!({
            "model": config.model.trim(),
            "temperature": 0.2,
            "messages": [
                {"role": "system", "content": system},
                {"role": "user", "content": text},
            ]
        }));
    if let Some(key) = api_key.filter(|k| !k.trim().is_empty()) {
        req = req.bearer_auth(key.trim());
    }
    let resp = req
        .send()
        .await
        .map_err(|e| format!("Không gọi được nhà cung cấp dịch: {e}"))?;
    if resp.status().as_u16() == 429 {
        return Err("Nhà cung cấp đang giới hạn tần suất (429). Chờ một lúc rồi thử lại.".into());
    }
    if !resp.status().is_success() {
        let status = resp.status();
        let body = resp.text().await.unwrap_or_default();
        let snippet: String = body.chars().take(300).collect();
        return Err(format!("Nhà cung cấp trả lỗi HTTP {status}: {snippet}"));
    }
    let value: Value = resp
        .json()
        .await
        .map_err(|e| format!("Không đọc được phản hồi nhà cung cấp: {e}"))?;
    let content = value
        .pointer("/choices/0/message/content")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .trim()
        .to_string();
    if content.is_empty() {
        return Err("Nhà cung cấp trả kết quả rỗng.".to_string());
    }
    Ok(content)
}

pub async fn translate(
    data_dir: &Path,
    text: &str,
    source: &str,
    target: &str,
    provider: &str,
    config: &TranslateConfig,
    api_key: Option<&str>,
) -> Result<TranslateResult, String> {
    let trimmed = text.trim();
    if trimmed.is_empty() {
        return Err("Chưa có văn bản để dịch.".to_string());
    }
    if !is_valid_lang(target) {
        return Err(format!("Ngôn ngữ đích không hỗ trợ: {target}"));
    }
    let source_lang = if source == "auto" || !is_valid_lang(source) {
        detect_language(trimmed).to_string()
    } else {
        source.to_string()
    };
    if source_lang == target {
        return Ok(TranslateResult {
            translated: trimmed.to_string(),
            source_lang,
            target_lang: target.to_string(),
            origin: "offline".to_string(),
            provider_label: "Giữ nguyên (cùng ngôn ngữ)".to_string(),
        });
    }
    // Offline trước (trừ khi người dùng ép online).
    if provider == "auto" || provider == "offline" {
        if let Some(hit) = offline_translate(data_dir, trimmed, &source_lang, target) {
            return Ok(TranslateResult {
                translated: hit,
                source_lang,
                target_lang: target.to_string(),
                origin: "offline".to_string(),
                provider_label: "Từ điển offline trên máy".to_string(),
            });
        }
        if provider == "offline" {
            return Err(
                "Không khớp mục nào trong từ điển offline. Thử chế độ Tự động/Google \
                 để dịch online, hoặc tải thêm gói dữ liệu."
                    .to_string(),
            );
        }
    }
    let (translated, label) = if provider == "openai" {
        (
            openai_translate(trimmed, &source_lang, target, config, api_key).await?,
            format!("OpenAI-compatible · {}", config.model.trim()),
        )
    } else {
        google_with_fallback(trimmed, &source_lang, target).await?
    };
    Ok(TranslateResult {
        translated,
        source_lang,
        target_lang: target.to_string(),
        origin: "online".to_string(),
        provider_label: label,
    })
}

pub async fn test_connection(
    provider: &str,
    config: &TranslateConfig,
    api_key: Option<&str>,
) -> Result<String, String> {
    if provider == "openai" {
        let out = openai_translate("hello", "en-US", "vi", config, api_key).await?;
        Ok(format!("Kết nối OK — dịch thử \"hello\" → \"{out}\""))
    } else {
        let (out, label) = google_with_fallback("hello", "en-US", "vi").await?;
        Ok(format!("Kết nối OK ({label}) — dịch thử \"hello\" → \"{out}\""))
    }
}

// ---------- Lưu khóa API ----------
// Khóa không nằm trong settings thường và không bao giờ trả về giao diện,
// không ghi vào log/thông báo lỗi.
//
// Desktop (Windows/macOS/Linux): lưu trong kho khóa hệ điều hành qua crate
// `keyring` (Credential Manager / Keychain / Secret Service). Khóa cũ trong
// file `translate-secret.json` được chuyển vào kho khóa ở lần đọc đầu tiên
// rồi xoá file. Nếu kho khóa không khả dụng (vd Linux không có Secret
// Service), tạm lưu file riêng quyền 0600 như trước để không khóa người
// dùng ở ngoài — giao diện có ghi rõ điều này.
// Android/iOS: file riêng trong thư mục dữ liệu sandbox của app, quyền
// 0600. Chưa tích hợp Android Keystore (keyring chưa hỗ trợ Android).

fn secret_path(data_dir: &Path) -> PathBuf {
    data_dir.join("translate-secret.json")
}

fn read_secret_file(data_dir: &Path) -> Option<String> {
    let raw = std::fs::read_to_string(secret_path(data_dir)).ok()?;
    let value: Value = serde_json::from_str(&raw).ok()?;
    value
        .get("apiKey")
        .and_then(|v| v.as_str())
        .filter(|k| !k.is_empty())
        .map(|k| k.to_string())
}

fn write_secret_file(data_dir: &Path, key: &str) -> Result<(), String> {
    let path = secret_path(data_dir);
    let raw = json!({ "apiKey": key }).to_string();
    #[cfg(unix)]
    {
        use std::io::Write;
        use std::os::unix::fs::{OpenOptionsExt, PermissionsExt};
        // Tạo file với quyền 0600 ngay từ đầu, không có khoảng hở
        // ghi xong mới chmod. File cũ (nếu có) cũng bị siết quyền lại.
        let mut file = std::fs::OpenOptions::new()
            .write(true)
            .create(true)
            .truncate(true)
            .mode(0o600)
            .open(&path)
            .map_err(|e| e.to_string())?;
        file.write_all(raw.as_bytes()).map_err(|e| e.to_string())?;
        let _ = std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o600));
    }
    #[cfg(not(unix))]
    {
        std::fs::write(&path, raw).map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
fn keyring_entry() -> Result<keyring::Entry, String> {
    keyring::Entry::new("vn.local.tu-dien-offline", "translate-api-key")
        .map_err(|e| format!("Không mở được kho khóa hệ điều hành: {e}"))
}

pub fn load_api_key(data_dir: &Path) -> Option<String> {
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        if let Ok(entry) = keyring_entry() {
            match entry.get_password() {
                Ok(key) if !key.is_empty() => {
                    // Đã có trong kho khóa: dọn file cũ nếu còn sót.
                    let _ = std::fs::remove_file(secret_path(data_dir));
                    return Some(key);
                }
                Ok(_) => {}
                Err(keyring::Error::NoEntry) => {
                    // Chuyển khóa cũ từ file vào kho khóa, rồi xoá file.
                    if let Some(legacy) = read_secret_file(data_dir) {
                        if entry.set_password(&legacy).is_ok() {
                            let _ = std::fs::remove_file(secret_path(data_dir));
                        }
                        return Some(legacy);
                    }
                    return None;
                }
                Err(_) => {
                    // Kho khóa lỗi/không khả dụng: đọc file dự phòng nếu có.
                    return read_secret_file(data_dir);
                }
            }
        }
    }
    read_secret_file(data_dir)
}

// Trên desktop mọi nhánh trong khối cfg đều return; dòng cuối chỉ chạy
// trên Android/iOS.
#[allow(unreachable_code)]
pub fn save_api_key(data_dir: &Path, key: &str) -> Result<(), String> {
    let key = key.trim();
    if key.is_empty() {
        #[cfg(not(any(target_os = "android", target_os = "ios")))]
        {
            if let Ok(entry) = keyring_entry() {
                match entry.delete_credential() {
                    Ok(()) | Err(keyring::Error::NoEntry) => {}
                    Err(e) => {
                        return Err(format!("Không xoá được khóa trong kho khóa hệ điều hành: {e}"))
                    }
                }
            }
        }
        let _ = std::fs::remove_file(secret_path(data_dir));
        return Ok(());
    }
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        match keyring_entry().and_then(|entry| {
            entry
                .set_password(key)
                .map_err(|e| format!("Không lưu được khóa vào kho khóa hệ điều hành: {e}"))
        }) {
            Ok(()) => {
                let _ = std::fs::remove_file(secret_path(data_dir));
                return Ok(());
            }
            Err(_) => {
                // Kho khóa không khả dụng (vd Linux thiếu Secret Service):
                // lưu file quyền 0600 như bản cũ thay vì báo lỗi cứng.
                return write_secret_file(data_dir, key);
            }
        }
    }
    write_secret_file(data_dir, key)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn detects_scripts() {
        assert_eq!(detect_language("こんにちは"), "ja");
        assert_eq!(detect_language("안녕하세요"), "ko");
        assert_eq!(detect_language("你好世界"), "zh");
        assert_eq!(detect_language("từ điển"), "vi");
        assert_eq!(detect_language("hello world"), "en-US");
        assert_eq!(detect_language("辞書"), "zh"); // kanji thuần: heuristic ra zh, chọn tay được
    }

    #[test]
    fn chunks_keep_lines() {
        let text = "dòng một\ndòng hai\n".repeat(200);
        let chunks = chunk_text(&text, 1500);
        assert!(chunks.len() > 1);
        assert_eq!(chunks.concat(), text);
    }

    #[test]
    fn secret_file_roundtrip_and_permissions() {
        let dir = std::env::temp_dir().join(format!(
            "rtrans-secret-test-{}",
            std::process::id()
        ));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        write_secret_file(&dir, "test-key-123").unwrap();
        assert_eq!(read_secret_file(&dir).as_deref(), Some("test-key-123"));
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let mode = std::fs::metadata(secret_path(&dir))
                .unwrap()
                .permissions()
                .mode()
                & 0o777;
            assert_eq!(mode, 0o600);
        }
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn base_url_https_only() {
        assert!(validate_base_url("https://api.openai.com/v1").is_ok());
        assert!(validate_base_url("http://localhost:11434/v1").is_ok());
        assert!(validate_base_url("http://example.com/v1").is_err());
    }
}
