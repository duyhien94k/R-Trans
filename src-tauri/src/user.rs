//! Dữ liệu người dùng trong `user.db` riêng: lịch sử, yêu thích, cài đặt.
//! Tách khỏi pack nên cập nhật/xoá pack không làm mất dữ liệu này.

use crate::models::{FavoriteItem, HistoryItem, WordbookItem};
use rusqlite::{params, Connection};
use std::path::Path;
use std::time::{SystemTime, UNIX_EPOCH};

pub fn now_secs() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

pub fn open_user_db(data_dir: &Path) -> Result<Connection, String> {
    let conn = Connection::open(data_dir.join("user.db")).map_err(|e| e.to_string())?;
    conn.execute_batch(
        "
        CREATE TABLE IF NOT EXISTS history (
            pack_id TEXT NOT NULL,
            entry_id INTEGER NOT NULL,
            headword TEXT NOT NULL,
            searched_at INTEGER NOT NULL,
            PRIMARY KEY (pack_id, entry_id)
        );
        CREATE TABLE IF NOT EXISTS favorites (
            pack_id TEXT NOT NULL,
            entry_id INTEGER NOT NULL,
            headword TEXT NOT NULL,
            created_at INTEGER NOT NULL,
            PRIMARY KEY (pack_id, entry_id)
        );
        CREATE TABLE IF NOT EXISTS settings (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS wordbook (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            source_text TEXT NOT NULL,
            translated TEXT NOT NULL,
            source_lang TEXT NOT NULL,
            target_lang TEXT NOT NULL,
            origin TEXT NOT NULL,
            created_at INTEGER NOT NULL
        );
        ",
    )
    .map_err(|e| e.to_string())?;
    Ok(conn)
}

pub fn get_setting(conn: &Connection, key: &str) -> Option<String> {
    conn.query_row(
        "SELECT value FROM settings WHERE key = ?1",
        params![key],
        |r| r.get(0),
    )
    .ok()
}

pub fn set_setting(conn: &Connection, key: &str, value: &str) -> Result<(), String> {
    conn.execute(
        "INSERT INTO settings(key, value) VALUES (?1, ?2)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        params![key, value],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

pub fn record_history(
    conn: &Connection,
    pack_id: &str,
    entry_id: i64,
    headword: &str,
) -> Result<(), String> {
    conn.execute(
        "INSERT INTO history(pack_id, entry_id, headword, searched_at) VALUES (?1,?2,?3,?4)
         ON CONFLICT(pack_id, entry_id) DO UPDATE SET searched_at = excluded.searched_at,
             headword = excluded.headword",
        params![pack_id, entry_id, headword, now_secs()],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

pub fn list_history(conn: &Connection, limit: i64) -> Result<Vec<HistoryItem>, String> {
    let mut stmt = conn
        .prepare(
            "SELECT pack_id, entry_id, headword, searched_at FROM history
             ORDER BY searched_at DESC LIMIT ?1",
        )
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map(params![limit], |r| {
            Ok(HistoryItem {
                pack_id: r.get(0)?,
                entry_id: r.get(1)?,
                headword: r.get(2)?,
                searched_at: r.get(3)?,
            })
        })
        .map_err(|e| e.to_string())?;
    rows.collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())
}

pub fn clear_history(conn: &Connection) -> Result<(), String> {
    conn.execute("DELETE FROM history", [])
        .map_err(|e| e.to_string())?;
    Ok(())
}

pub fn is_favorite(conn: &Connection, pack_id: &str, entry_id: i64) -> bool {
    conn.query_row(
        "SELECT 1 FROM favorites WHERE pack_id = ?1 AND entry_id = ?2",
        params![pack_id, entry_id],
        |_| Ok(()),
    )
    .is_ok()
}

/// Bật/tắt yêu thích, trả về trạng thái mới (true = đang yêu thích).
pub fn toggle_favorite(
    conn: &Connection,
    pack_id: &str,
    entry_id: i64,
    headword: &str,
) -> Result<bool, String> {
    if is_favorite(conn, pack_id, entry_id) {
        conn.execute(
            "DELETE FROM favorites WHERE pack_id = ?1 AND entry_id = ?2",
            params![pack_id, entry_id],
        )
        .map_err(|e| e.to_string())?;
        Ok(false)
    } else {
        conn.execute(
            "INSERT INTO favorites(pack_id, entry_id, headword, created_at)
             VALUES (?1,?2,?3,?4)",
            params![pack_id, entry_id, headword, now_secs()],
        )
        .map_err(|e| e.to_string())?;
        Ok(true)
    }
}

pub fn list_favorites(conn: &Connection) -> Result<Vec<FavoriteItem>, String> {
    let mut stmt = conn
        .prepare(
            "SELECT pack_id, entry_id, headword, created_at FROM favorites
             ORDER BY created_at DESC",
        )
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([], |r| {
            Ok(FavoriteItem {
                pack_id: r.get(0)?,
                entry_id: r.get(1)?,
                headword: r.get(2)?,
                created_at: r.get(3)?,
            })
        })
        .map_err(|e| e.to_string())?;
    rows.collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())
}

pub fn save_wordbook(
    conn: &Connection,
    source_text: &str,
    translated: &str,
    source_lang: &str,
    target_lang: &str,
    origin: &str,
) -> Result<i64, String> {
    conn.execute(
        "INSERT INTO wordbook(source_text, translated, source_lang, target_lang, origin, created_at)
         VALUES (?1,?2,?3,?4,?5,?6)",
        params![source_text, translated, source_lang, target_lang, origin, now_secs()],
    )
    .map_err(|e| e.to_string())?;
    Ok(conn.last_insert_rowid())
}

pub fn list_wordbook(conn: &Connection) -> Result<Vec<WordbookItem>, String> {
    let mut stmt = conn
        .prepare(
            "SELECT id, source_text, translated, source_lang, target_lang, origin, created_at
             FROM wordbook ORDER BY created_at DESC, id DESC LIMIT 200",
        )
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([], |r| {
            Ok(WordbookItem {
                id: r.get(0)?,
                source_text: r.get(1)?,
                translated: r.get(2)?,
                source_lang: r.get(3)?,
                target_lang: r.get(4)?,
                origin: r.get(5)?,
                created_at: r.get(6)?,
            })
        })
        .map_err(|e| e.to_string())?;
    rows.collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())
}

pub fn delete_wordbook(conn: &Connection, id: i64) -> Result<(), String> {
    conn.execute("DELETE FROM wordbook WHERE id = ?1", params![id])
        .map_err(|e| e.to_string())?;
    Ok(())
}
