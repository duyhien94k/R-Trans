//! Quản lý gói dữ liệu từ điển (data pack).
//!
//! Mỗi pack là một thư mục `<app_data>/dictionaries/<pack-id>/` chứa
//! `pack.db` (SQLite, chỉ đọc khi tra) + `manifest.json`.
//! Dữ liệu người dùng (lịch sử/yêu thích/cài đặt) nằm riêng ở `user.db`
//! nên cập nhật/xoá pack không làm mất dữ liệu người dùng.

use crate::models::{PackInfo, RemoteManifest, RemotePack};
use crate::normalize::normalize;
use rusqlite::{Connection, OpenFlags};
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};

/// Schema pack hiện tại. v2 thêm `aliases_json` + bảng `entry_aliases`
/// (pinyin/kana/romaji/romanization/chính tả biến thể tra được như từ chính).
/// v3 thêm `related_json` (đồng nghĩa/trái nghĩa/họ từ/cụm thành ngữ).
/// App vẫn đọc pack v1/v2 cũ.
pub const SCHEMA_VERSION: i64 = 3;
const MAX_DOWNLOAD_BYTES: u64 = 500 * 1024 * 1024;

pub const PACK_SCHEMA: &str = "
CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE entries (
    id INTEGER PRIMARY KEY,
    headword TEXT NOT NULL,
    headword_norm TEXT NOT NULL,
    phonetic TEXT NOT NULL DEFAULT '',
    pos TEXT NOT NULL DEFAULT '',
    meanings_json TEXT NOT NULL DEFAULT '[]',
    examples_json TEXT NOT NULL DEFAULT '[]',
    aliases_json TEXT NOT NULL DEFAULT '[]',
    related_json TEXT NOT NULL DEFAULT '{}',
    lang_pair TEXT NOT NULL DEFAULT ''
);
CREATE INDEX idx_entries_norm ON entries(headword_norm);
CREATE INDEX idx_entries_lang_pair ON entries(lang_pair);
CREATE TABLE entry_aliases (
    entry_id INTEGER NOT NULL,
    alias TEXT NOT NULL,
    alias_norm TEXT NOT NULL
);
CREATE INDEX idx_entry_aliases_norm ON entry_aliases(alias_norm);
CREATE VIRTUAL TABLE entries_fts USING fts5(entry_id UNINDEXED, headword, body);
";

pub fn dictionaries_dir(data_dir: &Path) -> PathBuf {
    data_dir.join("dictionaries")
}

pub fn valid_pack_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 64
        && id
            .chars()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-' || c == '_')
}

pub fn open_pack_readonly(db_path: &Path) -> Result<Connection, String> {
    Connection::open_with_flags(
        db_path,
        OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NO_MUTEX,
    )
    .map_err(|e| format!("Không mở được pack {}: {e}", db_path.display()))
}

fn read_meta(conn: &Connection) -> Result<HashMap<String, String>, String> {
    let mut stmt = conn
        .prepare("SELECT key, value FROM meta")
        .map_err(|e| format!("Pack thiếu bảng meta: {e}"))?;
    let rows = stmt
        .query_map([], |row| {
            Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
        })
        .map_err(|e| e.to_string())?;
    let mut map = HashMap::new();
    for row in rows {
        let (k, v) = row.map_err(|e| e.to_string())?;
        map.insert(k, v);
    }
    Ok(map)
}

/// Kiểm tra schema/phiên bản pack trước khi chấp nhận. Trả về thông tin pack.
pub fn validate_pack_db(db_path: &Path) -> Result<PackInfo, String> {
    let conn = open_pack_readonly(db_path)?;
    let meta = read_meta(&conn)?;
    let schema: i64 = meta
        .get("schema_version")
        .and_then(|v| v.parse().ok())
        .ok_or("Pack thiếu schema_version")?;
    if !(1..=SCHEMA_VERSION).contains(&schema) {
        return Err(format!(
            "Phiên bản schema pack không hỗ trợ: {schema} (app hỗ trợ 1..={SCHEMA_VERSION})"
        ));
    }
    let id = meta.get("pack_id").cloned().unwrap_or_default();
    if !valid_pack_id(&id) {
        return Err(format!("pack_id không hợp lệ: {id:?}"));
    }
    let entry_count: i64 = conn
        .query_row("SELECT COUNT(*) FROM entries", [], |r| r.get(0))
        .map_err(|e| format!("Pack thiếu bảng entries: {e}"))?;
    if entry_count <= 0 {
        return Err("Pack không có mục từ nào".to_string());
    }
    let size_bytes = fs::metadata(db_path).map(|m| m.len()).unwrap_or(0);
    Ok(PackInfo {
        id,
        name: meta.get("name").cloned().unwrap_or_default(),
        lang_pair: meta.get("lang_pair").cloned().unwrap_or_default(),
        version: meta.get("version").cloned().unwrap_or_default(),
        entry_count,
        size_bytes,
    })
}

pub fn list_installed(data_dir: &Path) -> Vec<PackInfo> {
    let dir = dictionaries_dir(data_dir);
    let mut packs = Vec::new();
    if let Ok(entries) = fs::read_dir(&dir) {
        for entry in entries.flatten() {
            let db = entry.path().join("pack.db");
            if db.is_file() {
                if let Ok(info) = validate_pack_db(&db) {
                    packs.push(info);
                }
            }
        }
    }
    packs.sort_by(|a, b| a.name.cmp(&b.name));
    packs
}

/// Liệt kê nhanh pack_id đã cài (không chạy SELECT COUNT(*) như list_installed).
pub fn installed_pack_ids(data_dir: &Path) -> Vec<String> {
    let dir = dictionaries_dir(data_dir);
    let mut ids = Vec::new();
    if let Ok(entries) = fs::read_dir(&dir) {
        for entry in entries.flatten() {
            let name = entry.file_name().to_string_lossy().to_string();
            if valid_pack_id(&name) && entry.path().join("pack.db").is_file() {
                ids.push(name);
            }
        }
    }
    ids.sort();
    ids
}

pub fn pack_db_path(data_dir: &Path, pack_id: &str) -> Result<PathBuf, String> {
    if !valid_pack_id(pack_id) {
        return Err(format!("pack_id không hợp lệ: {pack_id:?}"));
    }
    Ok(dictionaries_dir(data_dir).join(pack_id).join("pack.db"))
}

pub fn sha256_hex(bytes: &[u8]) -> String {
    hex::encode(Sha256::digest(bytes))
}

fn sha256_file(path: &Path) -> Result<String, String> {
    let bytes = fs::read(path).map_err(|e| e.to_string())?;
    Ok(sha256_hex(&bytes))
}

/// Cài pack từ một file pack.db tạm: validate -> ghi thư mục tạm -> đổi tên
/// nguyên tử (atomic) vào dictionaries/<id>/. Pack cũ chỉ bị thay khi pack
/// mới đã sẵn sàng.
pub fn install_pack_db(data_dir: &Path, source_db: &Path) -> Result<PackInfo, String> {
    let info = validate_pack_db(source_db)?;
    let dict_dir = dictionaries_dir(data_dir);
    fs::create_dir_all(&dict_dir).map_err(|e| e.to_string())?;

    let tmp_dir = dict_dir.join(format!(".tmp-{}", info.id));
    let _ = fs::remove_dir_all(&tmp_dir);
    fs::create_dir_all(&tmp_dir).map_err(|e| e.to_string())?;

    let result = (|| -> Result<PackInfo, String> {
        let dest_db = tmp_dir.join("pack.db");
        fs::copy(source_db, &dest_db).map_err(|e| e.to_string())?;
        // Validate lại bản đã copy + ghi manifest kèm SHA-256.
        let installed = validate_pack_db(&dest_db)?;
        let manifest = serde_json::json!({
            "schemaVersion": SCHEMA_VERSION,
            "id": installed.id,
            "name": installed.name,
            "langPair": installed.lang_pair,
            "version": installed.version,
            "entryCount": installed.entry_count,
            "sizeBytes": installed.size_bytes,
            "sha256": sha256_file(&dest_db)?,
            "fileName": "pack.db",
        });
        fs::write(
            tmp_dir.join("manifest.json"),
            serde_json::to_string_pretty(&manifest).map_err(|e| e.to_string())?,
        )
        .map_err(|e| e.to_string())?;

        let final_dir = dict_dir.join(&info.id);
        let old_dir = dict_dir.join(format!(".old-{}", info.id));
        let _ = fs::remove_dir_all(&old_dir);
        if final_dir.exists() {
            fs::rename(&final_dir, &old_dir).map_err(|e| e.to_string())?;
        }
        match fs::rename(&tmp_dir, &final_dir) {
            Ok(()) => {
                let _ = fs::remove_dir_all(&old_dir);
                Ok(installed)
            }
            Err(e) => {
                // Khôi phục pack cũ nếu đổi tên thất bại.
                if old_dir.exists() && !final_dir.exists() {
                    let _ = fs::rename(&old_dir, &final_dir);
                }
                Err(e.to_string())
            }
        }
    })();

    if result.is_err() {
        let _ = fs::remove_dir_all(&tmp_dir);
    }
    result
}

/// Giải nén zip pack vào thư mục tạm. Chỉ chấp nhận đúng `pack.db` và
/// `manifest.json` ở gốc zip; mọi đường dẫn traversal (`../`, tuyệt đối)
/// hoặc file lạ đều bị từ chối.
fn extract_pack_zip(zip_path: &Path, dest_dir: &Path) -> Result<PathBuf, String> {
    let file = fs::File::open(zip_path).map_err(|e| e.to_string())?;
    let mut archive = zip::ZipArchive::new(file).map_err(|e| format!("File zip hỏng: {e}"))?;
    fs::create_dir_all(dest_dir).map_err(|e| e.to_string())?;
    let mut found_db: Option<PathBuf> = None;
    let mut manifest_sha: Option<String> = None;

    for i in 0..archive.len() {
        let mut entry = archive.by_index(i).map_err(|e| e.to_string())?;
        if entry.is_dir() {
            continue;
        }
        // enclosed_name() trả None với đường dẫn traversal/tuyệt đối.
        let enclosed = entry
            .enclosed_name()
            .ok_or_else(|| format!("Zip chứa đường dẫn không an toàn: {}", entry.name()))?
            .to_path_buf();
        let file_name = enclosed
            .file_name()
            .map(|n| n.to_string_lossy().to_string())
            .unwrap_or_default();
        if enclosed.components().count() != 1
            || (file_name != "pack.db" && file_name != "manifest.json")
        {
            return Err(format!(
                "Zip pack chỉ được chứa pack.db + manifest.json ở gốc, thấy: {}",
                entry.name()
            ));
        }
        if entry.size() > MAX_DOWNLOAD_BYTES {
            return Err("File trong zip quá lớn".to_string());
        }
        let mut buf = Vec::new();
        entry
            .read_to_end(&mut buf)
            .map_err(|e| e.to_string())?;
        if file_name == "manifest.json" {
            if let Ok(v) = serde_json::from_slice::<serde_json::Value>(&buf) {
                manifest_sha = v
                    .get("sha256")
                    .and_then(|s| s.as_str())
                    .map(|s| s.to_lowercase());
            }
        } else {
            let out = dest_dir.join("pack.db");
            fs::write(&out, &buf).map_err(|e| e.to_string())?;
            found_db = Some(out);
        }
    }

    let db = found_db.ok_or("Zip không chứa pack.db")?;
    if let Some(expected) = manifest_sha {
        let actual = sha256_file(&db)?;
        if actual != expected {
            return Err("SHA-256 của pack.db không khớp manifest.json trong zip".to_string());
        }
    }
    Ok(db)
}

/// Import pack từ file người dùng chọn (.db hoặc .zip).
pub fn import_pack_file(data_dir: &Path, source: &Path) -> Result<PackInfo, String> {
    if !source.is_file() {
        return Err("File không tồn tại".to_string());
    }
    let ext = source
        .extension()
        .map(|e| e.to_string_lossy().to_lowercase())
        .unwrap_or_default();
    let tmp_dir = data_dir.join("tmp-import");
    let _ = fs::remove_dir_all(&tmp_dir);
    fs::create_dir_all(&tmp_dir).map_err(|e| e.to_string())?;

    let result = match ext.as_str() {
        "zip" => {
            let db = extract_pack_zip(source, &tmp_dir)?;
            install_pack_db(data_dir, &db)
        }
        "db" | "sqlite" | "sqlite3" => install_pack_db(data_dir, source),
        _ => Err("Chỉ import được file .zip (pack.db + manifest.json) hoặc .db".to_string()),
    };
    let _ = fs::remove_dir_all(&tmp_dir);
    result
}

pub fn delete_pack(data_dir: &Path, pack_id: &str) -> Result<(), String> {
    if !valid_pack_id(pack_id) {
        return Err(format!("pack_id không hợp lệ: {pack_id:?}"));
    }
    let dir = dictionaries_dir(data_dir).join(pack_id);
    if !dir.exists() {
        return Err("Pack không tồn tại".to_string());
    }
    fs::remove_dir_all(&dir).map_err(|e| e.to_string())
}

fn require_https(url: &str) -> Result<(), String> {
    if url.starts_with("https://")
        || url.starts_with("http://127.0.0.1")
        || url.starts_with("http://localhost")
    {
        Ok(())
    } else {
        Err("URL phải dùng https (chỉ cho phép http với localhost khi dev)".to_string())
    }
}

fn http_client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(120))
        .user_agent("TuDienOffline/0.1")
        .build()
        .map_err(|e| e.to_string())
}

pub async fn fetch_manifest(manifest_url: &str) -> Result<Vec<RemotePack>, String> {
    require_https(manifest_url)?;
    let resp = http_client()?
        .get(manifest_url)
        .send()
        .await
        .map_err(|e| format!("Không tải được manifest: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("Manifest trả HTTP {}", resp.status()));
    }
    let manifest: RemoteManifest = resp
        .json()
        .await
        .map_err(|e| format!("Manifest không đúng định dạng JSON: {e}"))?;
    for pack in &manifest.packs {
        if !valid_pack_id(&pack.id) {
            return Err(format!("Manifest chứa pack_id không hợp lệ: {:?}", pack.id));
        }
        require_https(&pack.url)?;
    }
    Ok(manifest.packs)
}

/// Tải một pack từ manifest, kiểm SHA-256 của file tải về rồi mới cài.
pub async fn download_pack<F>(
    data_dir: &Path,
    manifest_url: &str,
    pack_id: &str,
    on_progress: F,
) -> Result<PackInfo, String>
where
    F: Fn(u8, u64, u64),
{
    let packs = fetch_manifest(manifest_url).await?;
    let pack = packs
        .iter()
        .find(|p| p.id == pack_id)
        .ok_or_else(|| format!("Manifest không có pack {pack_id:?}"))?;

    let mut resp = http_client()?
        .get(&pack.url)
        .send()
        .await
        .map_err(|e| format!("Không tải được pack: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("Tải pack trả HTTP {}", resp.status()));
    }
    let total_bytes = resp.content_length().unwrap_or(pack.size_bytes);
    if total_bytes > MAX_DOWNLOAD_BYTES {
        return Err("Pack quá lớn (>500MB)".to_string());
    }
    let mut bytes: Vec<u8> = if total_bytes > 0 {
        Vec::with_capacity(total_bytes.min(64 * 1024 * 1024) as usize)
    } else {
        Vec::new()
    };
    let mut downloaded: u64 = 0;
    let mut last_pct: u8 = 0;
    on_progress(0, 0, total_bytes);
    while let Some(chunk) = resp.chunk().await.map_err(|e| e.to_string())? {
        downloaded += chunk.len() as u64;
        if downloaded > MAX_DOWNLOAD_BYTES {
            return Err("Pack quá lớn (>500MB)".to_string());
        }
        bytes.extend_from_slice(&chunk);
        if total_bytes > 0 {
            let pct = ((downloaded.saturating_mul(100)) / total_bytes).min(99) as u8;
            if pct != last_pct {
                last_pct = pct;
                on_progress(pct, downloaded, total_bytes);
            }
        }
    }
    on_progress(99, downloaded, total_bytes.max(downloaded));
    let actual = sha256_hex(&bytes);
    if actual != pack.sha256.to_lowercase() {
        return Err(format!(
            "SHA-256 không khớp, huỷ cài đặt. Mong đợi {}, nhận {}",
            pack.sha256.to_lowercase(),
            actual
        ));
    }

    let tmp_dir = data_dir.join("tmp-download");
    let _ = fs::remove_dir_all(&tmp_dir);
    fs::create_dir_all(&tmp_dir).map_err(|e| e.to_string())?;
    let is_zip = bytes.starts_with(b"PK\x03\x04");
    let tmp_file = tmp_dir.join(if is_zip { "pack.zip" } else { "pack.db" });
    fs::write(&tmp_file, &bytes).map_err(|e| e.to_string())?;

    let result = if is_zip {
        match extract_pack_zip(&tmp_file, &tmp_dir.join("extracted")) {
            Ok(db) => validate_pack_db(&db).and_then(|meta| {
                if meta.id != pack.id {
                    Err(format!(
                        "Pack tải về có id {:?} khác manifest {:?}",
                        meta.id, pack.id
                    ))
                } else {
                    install_pack_db(data_dir, &db)
                }
            }),
            Err(e) => Err(e),
        }
    } else {
        validate_pack_db(&tmp_file).and_then(|meta| {
            if meta.id != pack.id {
                Err(format!(
                    "Pack tải về có id {:?} khác manifest {:?}",
                    meta.id, pack.id
                ))
            } else {
                install_pack_db(data_dir, &tmp_file)
            }
        })
    };
    let _ = fs::remove_dir_all(&tmp_dir);
    if result.is_ok() {
        on_progress(100, downloaded, total_bytes.max(downloaded));
    }

    result
}

/// Tạo pack mẫu đa ngôn ngữ (seed) từ JSONL nhúng trong app.
/// Đây là dữ liệu mẫu để test mọi ngôn ngữ, KHÔNG phải từ điển đầy đủ.
/// Giữ lại để đóng gói demo/test bằng script; app không còn seed mẫu khi mở.
#[allow(dead_code)]
pub fn seed_sample_pack(data_dir: &Path, jsonl: &str) -> Result<(), String> {
    let tmp_dir = data_dir.join("tmp-seed");
    let _ = fs::remove_dir_all(&tmp_dir);
    fs::create_dir_all(&tmp_dir).map_err(|e| e.to_string())?;
    let db_path = tmp_dir.join("pack.db");

    let mut count: i64 = 0;
    {
        let mut conn = Connection::open(&db_path).map_err(|e| e.to_string())?;
        conn.execute_batch(PACK_SCHEMA).map_err(|e| e.to_string())?;
        let tx = conn.transaction().map_err(|e| e.to_string())?;
        for line in jsonl.lines() {
            let line = line.trim();
            if line.is_empty() {
                continue;
            }
            let v: serde_json::Value =
                serde_json::from_str(line).map_err(|e| format!("Seed JSONL hỏng: {e}"))?;
            let headword = v["headword"].as_str().unwrap_or_default();
            if headword.is_empty() {
                continue;
            }
            let related = serde_json::json!({
                "synonyms": v["synonyms"].clone(),
                "antonyms": v["antonyms"].clone(),
                "word_family": v["word_family"].clone(),
                "phrases": v["phrases"].clone(),
            });
            let meanings = v["meanings"].clone();
            let examples = v["examples"].clone();
            let aliases = v["aliases"].clone();
            let alias_list: Vec<String> = aliases
                .as_array()
                .map(|a| {
                    a.iter()
                        .filter_map(|m| m.as_str().map(|s| s.trim().to_string()))
                        .filter(|s| !s.is_empty())
                        .collect()
                })
                .unwrap_or_default();
            tx.execute(
                "INSERT INTO entries(headword, headword_norm, phonetic, pos,\
                 meanings_json, examples_json, aliases_json, related_json, lang_pair) \
                 VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9)",
                rusqlite::params![
                    headword,
                    normalize(headword),
                    v["phonetic"].as_str().unwrap_or_default(),
                    v["pos"].as_str().unwrap_or_default(),
                    meanings.to_string(),
                    examples.to_string(),
                    serde_json::to_string(&alias_list).unwrap_or_else(|_| "[]".to_string()),
                    related.to_string(),
                    v["lang_pair"].as_str().unwrap_or_default(),
                ],
            )
            .map_err(|e| e.to_string())?;
            let id = tx.last_insert_rowid();
            for alias in &alias_list {
                tx.execute(
                    "INSERT INTO entry_aliases(entry_id, alias, alias_norm) VALUES (?1,?2,?3)",
                    rusqlite::params![id, alias, normalize(alias)],
                )
                .map_err(|e| e.to_string())?;
            }
            let body_parts: Vec<String> = std::iter::once(headword.to_string())
                .chain(std::iter::once(
                    v["phonetic"].as_str().unwrap_or_default().to_string(),
                ))
                .chain(alias_list.iter().cloned())
                .chain(
                    meanings
                        .as_array()
                        .map(|a| {
                            a.iter()
                                .filter_map(|m| m.as_str().map(|s| s.to_string()))
                                .collect::<Vec<_>>()
                        })
                        .unwrap_or_default(),
                )
                .chain(
                    examples
                        .as_array()
                        .map(|a| {
                            a.iter()
                                .filter_map(|m| m.as_str().map(|s| s.to_string()))
                                .collect::<Vec<_>>()
                        })
                        .unwrap_or_default(),
                )
                .collect();
            tx.execute(
                "INSERT INTO entries_fts(entry_id, headword, body) VALUES (?1,?2,?3)",
                rusqlite::params![id, normalize(headword), normalize(&body_parts.join(" "))],
            )
            .map_err(|e| e.to_string())?;
            count += 1;
        }
        let meta: [(&str, String); 7] = [
            ("schema_version", SCHEMA_VERSION.to_string()),
            ("pack_id", "sample-multilingual".to_string()),
            (
                "name",
                "Mẫu đa ngôn ngữ (seed, không phải từ điển đầy đủ)".to_string(),
            ),
            ("lang_pair", "multi".to_string()),
            ("version", "0.3.0".to_string()),
            ("entry_count", count.to_string()),
            ("created_at", "seed".to_string()),
        ];
        for (k, val) in meta {
            tx.execute(
                "INSERT INTO meta(key, value) VALUES (?1, ?2)",
                rusqlite::params![k, val],
            )
            .map_err(|e| e.to_string())?;
        }
        tx.commit().map_err(|e| e.to_string())?;
    }

    let result = install_pack_db(data_dir, &db_path).map(|_| ());
    let _ = fs::remove_dir_all(&tmp_dir);
    result
}
