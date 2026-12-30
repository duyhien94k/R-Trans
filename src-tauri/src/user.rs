//! Dữ liệu người dùng trong `user.db` riêng: lịch sử, yêu thích, cài đặt.
//! Tách khỏi pack nên cập nhật/xoá pack không làm mất dữ liệu này.

use crate::models::{FavoriteItem, Flashcard, HistoryItem, WordbookItem};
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
        CREATE TABLE IF NOT EXISTS flashcards (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            front TEXT NOT NULL,
            back TEXT NOT NULL,
            phonetic TEXT NOT NULL DEFAULT '',
            lang_pair TEXT NOT NULL DEFAULT '',
            example TEXT NOT NULL DEFAULT '',
            level INTEGER NOT NULL DEFAULT 0,
            due_at INTEGER NOT NULL DEFAULT 0,
            lapses INTEGER NOT NULL DEFAULT 0,
            created_at INTEGER NOT NULL,
            UNIQUE(front, lang_pair)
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

// ---------- Flashcard ôn lặp lại ----------

/// Khoảng ôn theo bậc (ngày): nhớ -> lên bậc, quên -> về bậc 0, ôn lại sau 10 phút.
const REVIEW_DAYS: [i64; 6] = [1, 3, 7, 14, 30, 60];

pub fn add_flashcard(
    conn: &Connection,
    front: &str,
    back: &str,
    phonetic: &str,
    lang_pair: &str,
    example: &str,
) -> Result<i64, String> {
    let now = now_secs();
    conn.execute(
        "INSERT INTO flashcards(front, back, phonetic, lang_pair, example, level, due_at, lapses, created_at)
         VALUES (?1,?2,?3,?4,?5,0,?6,0,?6)
         ON CONFLICT(front, lang_pair) DO UPDATE SET
           back = excluded.back, phonetic = excluded.phonetic, example = excluded.example",
        params![front, back, phonetic, lang_pair, example, now],
    )
    .map_err(|e| e.to_string())?;
    conn.query_row(
        "SELECT id FROM flashcards WHERE front = ?1 AND lang_pair = ?2",
        params![front, lang_pair],
        |r| r.get(0),
    )
    .map_err(|e| e.to_string())
}

pub fn list_flashcards(conn: &Connection) -> Result<Vec<Flashcard>, String> {
    let mut stmt = conn
        .prepare(
            "SELECT id, front, back, phonetic, lang_pair, example, level, due_at, lapses, created_at
             FROM flashcards ORDER BY due_at ASC, created_at DESC LIMIT 1000",
        )
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([], |r| {
            Ok(Flashcard {
                id: r.get(0)?,
                front: r.get(1)?,
                back: r.get(2)?,
                phonetic: r.get(3)?,
                lang_pair: r.get(4)?,
                example: r.get(5)?,
                level: r.get(6)?,
                due_at: r.get(7)?,
                lapses: r.get(8)?,
                created_at: r.get(9)?,
            })
        })
        .map_err(|e| e.to_string())?;
    rows.collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())
}

pub fn review_flashcard(conn: &Connection, id: i64, remembered: bool) -> Result<(), String> {
    let now = now_secs();
    if remembered {
        let level: i64 = conn
            .query_row("SELECT level FROM flashcards WHERE id = ?1", params![id], |r| {
                r.get(0)
            })
            .map_err(|e| e.to_string())?;
        let next = (level + 1).min(REVIEW_DAYS.len() as i64);
        let days = REVIEW_DAYS[(next - 1) as usize];
        conn.execute(
            "UPDATE flashcards SET level = ?1, due_at = ?2 WHERE id = ?3",
            params![next, now + days * 86400, id],
        )
    } else {
        conn.execute(
            "UPDATE flashcards SET level = 0, due_at = ?1, lapses = lapses + 1 WHERE id = ?2",
            params![now + 600, id],
        )
    }
    .map_err(|e| e.to_string())?;
    Ok(())
}

pub fn delete_flashcard(conn: &Connection, id: i64) -> Result<(), String> {
    conn.execute("DELETE FROM flashcards WHERE id = ?1", params![id])
        .map_err(|e| e.to_string())?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_conn(tag: &str) -> (Connection, std::path::PathBuf) {
        let dir = std::env::temp_dir().join(format!(
            "rtrans-user-test-{}-{tag}",
            std::process::id()
        ));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        (open_user_db(&dir).unwrap(), dir)
    }

    #[test]
    fn flashcard_add_dedupes_and_review_schedule() {
        let (conn, dir) = temp_conn("flashcard");
        let id = add_flashcard(&conn, "hello", "xin chào", "", "en-US-vi", "").unwrap();
        // Thêm trùng front+lang_pair: cập nhật, không nhân bản.
        let id2 = add_flashcard(&conn, "hello", "chào bạn", "", "en-US-vi", "Hello!").unwrap();
        assert_eq!(id, id2);
        let cards = list_flashcards(&conn).unwrap();
        assert_eq!(cards.len(), 1);
        assert_eq!(cards[0].back, "chào bạn");

        // Nhớ: lên bậc 1, hạn ôn khoảng 1 ngày sau.
        let before = now_secs();
        review_flashcard(&conn, id, true).unwrap();
        let card = &list_flashcards(&conn).unwrap()[0];
        assert_eq!(card.level, 1);
        assert!(card.due_at >= before + 86400 && card.due_at <= now_secs() + 86400);

        // Quên: về bậc 0, ôn lại sau ~10 phút, lapses tăng.
        review_flashcard(&conn, id, false).unwrap();
        let card = &list_flashcards(&conn).unwrap()[0];
        assert_eq!(card.level, 0);
        assert_eq!(card.lapses, 1);
        assert!(card.due_at <= now_secs() + 600);

        delete_flashcard(&conn, id).unwrap();
        assert!(list_flashcards(&conn).unwrap().is_empty());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn history_favorites_and_settings_roundtrip() {
        let (conn, dir) = temp_conn("history");
        record_history(&conn, "en-us-vi", 7, "hello").unwrap();
        record_history(&conn, "en-us-vi", 7, "hello").unwrap();
        assert_eq!(list_history(&conn, 50).unwrap().len(), 1);
        clear_history(&conn).unwrap();
        assert!(list_history(&conn, 50).unwrap().is_empty());

        assert!(toggle_favorite(&conn, "en-us-vi", 7, "hello").unwrap());
        assert!(is_favorite(&conn, "en-us-vi", 7));
        assert!(!toggle_favorite(&conn, "en-us-vi", 7, "hello").unwrap());
        assert!(!is_favorite(&conn, "en-us-vi", 7));

        set_setting(&conn, "offline_only", "1").unwrap();
        assert_eq!(get_setting(&conn, "offline_only").as_deref(), Some("1"));
        let _ = std::fs::remove_dir_all(&dir);
    }
}
