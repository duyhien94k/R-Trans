//! Tra cứu offline trên mọi pack đã cài:
//! khớp chính xác > tiền tố > chứa trong từ > FTS5 trong nghĩa/ví dụ.
//! Mọi so sánh đều trên dạng đã bỏ dấu nên "tu dien" tìm thấy "từ điển".
//! Pack schema v2 còn tra được theo alias: pinyin ("ni hao" -> 你好),
//! kana/romaji ("jisho" -> 辞書), romanization ("sajeon" -> 사전).
//!
//! Lọc ngôn ngữ: `language` là mã nhóm người dùng chọn
//! ("en-GB" | "en-US" | "zh" | "ja" | "ko" | "vi"),
//! khớp cả hai chiều với tiếng Việt (vd "zh" -> zh-vi + vi-zh).
//! None / "all" = tra mọi gói đã cài.

use crate::models::{EntryDetail, EntrySummary};
use crate::normalize::{escape_like, normalize};
use crate::packs::{installed_pack_ids, open_pack_readonly, pack_db_path};
use rusqlite::{params, Connection};
use std::collections::HashMap;
use std::path::Path;

/// Hai cặp ngôn ngữ thuộc một nhóm lọc. Trả ("", "") nếu không lọc.
fn lang_pairs_for(language: Option<&str>) -> (String, String) {
    match language {
        None | Some("") | Some("all") => (String::new(), String::new()),
        Some("vi") => ("vi-vi".to_string(), String::new()),
        Some(code) => (format!("{code}-vi"), format!("vi-{code}")),
    }
}

fn preview_of(meanings_json: &str) -> String {
    serde_json::from_str::<Vec<String>>(meanings_json)
        .ok()
        .and_then(|v| v.into_iter().next())
        .unwrap_or_default()
}

fn has_alias_table(conn: &Connection) -> bool {
    conn.query_row(
        "SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name='entry_aliases'",
        [],
        |r| r.get::<_, i64>(0),
    )
    .map(|n| n > 0)
    .unwrap_or(false)
}

fn has_column(conn: &Connection, column: &str) -> bool {
    let Ok(mut stmt) = conn.prepare("PRAGMA table_info(entries)") else {
        return false;
    };
    let Ok(rows) = stmt.query_map([], |r| r.get::<_, String>(1)) else {
        return false;
    };
    let names: Vec<String> = rows.flatten().collect();
    names.iter().any(|name| name == column)
}

/// Điều kiện khớp từ khoá trên headword (+ alias nếu pack v2).
/// `op` là "= ?1" hoặc "LIKE ?1 ESCAPE '\\'"; ?1 được dùng lại nhiều lần.
fn match_condition(alias_table: bool, op: &str, table_prefix: &str) -> String {
    if alias_table {
        format!(
            "({table_prefix}headword_norm {op} OR EXISTS (\
                SELECT 1 FROM entry_aliases a \
                WHERE a.entry_id = {table_prefix}id AND a.alias_norm {op}))"
        )
    } else {
        format!("{table_prefix}headword_norm {op}")
    }
}

const LANG_FILTER: &str = "(?3 = '' OR {p}lang_pair = ?3 OR {p}lang_pair = ?4)";

fn lang_filter(prefix: &str) -> String {
    LANG_FILTER.replace("{p}", prefix)
}

#[allow(clippy::too_many_arguments)]
fn collect(
    conn: &Connection,
    pack_id: &str,
    sql: &str,
    query_param: &str,
    limit: i64,
    pair_a: &str,
    pair_b: &str,
    rank: u8,
    out: &mut HashMap<(String, i64), (u8, EntrySummary)>,
) {
    let Ok(mut stmt) = conn.prepare(sql) else {
        return;
    };
    let rows = stmt.query_map(params![query_param, limit, pair_a, pair_b], |r| {
        Ok((
            r.get::<_, i64>(0)?,
            r.get::<_, String>(1)?,
            r.get::<_, String>(2)?,
            r.get::<_, String>(3)?,
            r.get::<_, String>(4)?,
            r.get::<_, String>(5)?,
        ))
    });
    if let Ok(rows) = rows {
        for row in rows.flatten() {
            let (entry_id, headword, phonetic, pos, meanings_json, lang_pair) = row;
            let key = (pack_id.to_string(), entry_id);
            let summary = EntrySummary {
                pack_id: pack_id.to_string(),
                entry_id,
                headword,
                phonetic,
                pos,
                preview: preview_of(&meanings_json),
                lang_pair,
            };
            match out.get(&key) {
                Some((existing_rank, _)) if *existing_rank <= rank => {}
                _ => {
                    out.insert(key, (rank, summary));
                }
            }
        }
    }
}

const SELECT_COLS: &str =
    "SELECT id, headword, phonetic, pos, meanings_json, lang_pair FROM entries";

fn sort_results(
    found: HashMap<(String, i64), (u8, EntrySummary)>,
    limit: i64,
) -> Vec<EntrySummary> {
    let mut results: Vec<(u8, EntrySummary)> = found.into_values().collect();
    results.sort_by(|a, b| {
        a.0.cmp(&b.0)
            .then_with(|| a.1.headword.chars().count().cmp(&b.1.headword.chars().count()))
            .then_with(|| a.1.headword.to_lowercase().cmp(&b.1.headword.to_lowercase()))
    });
    results.truncate(limit as usize);
    results.into_iter().map(|(_, s)| s).collect()
}

pub fn search(
    data_dir: &Path,
    query: &str,
    limit: i64,
    language: Option<&str>,
) -> Vec<EntrySummary> {
    let q = normalize(query);
    if q.is_empty() {
        return Vec::new();
    }
    let limit = limit.clamp(1, 100);
    let per_query = limit * 2;
    let (pair_a, pair_b) = lang_pairs_for(language);
    let mut found: HashMap<(String, i64), (u8, EntrySummary)> = HashMap::new();

    for pack_id in installed_pack_ids(data_dir) {
        let Ok(db_path) = pack_db_path(data_dir, &pack_id) else {
            continue;
        };
        let Ok(conn) = open_pack_readonly(&db_path) else {
            continue;
        };
        let alias_table = has_alias_table(&conn);
        let lang = lang_filter("");
        // 0: khớp chính xác (không dấu, gồm alias/cách đọc)
        collect(
            &conn,
            &pack_id,
            &format!(
                "{SELECT_COLS} WHERE {} AND {lang} LIMIT ?2",
                match_condition(alias_table, "= ?1", "")
            ),
            &q,
            per_query,
            &pair_a,
            &pair_b,
            0,
            &mut found,
        );
        // 1: tiền tố
        collect(
            &conn,
            &pack_id,
            &format!(
                "{SELECT_COLS} WHERE {} AND {lang} \
                 ORDER BY length(headword_norm), headword_norm LIMIT ?2",
                match_condition(alias_table, "LIKE ?1 ESCAPE '\\'", "")
            ),
            &format!("{}%", escape_like(&q)),
            per_query,
            &pair_a,
            &pair_b,
            1,
            &mut found,
        );
        // 2: chứa trong từ
        collect(
            &conn,
            &pack_id,
            &format!(
                "{SELECT_COLS} WHERE {} AND {lang} \
                 ORDER BY length(headword_norm), headword_norm LIMIT ?2",
                match_condition(alias_table, "LIKE ?1 ESCAPE '\\'", "")
            ),
            &format!("%{}%", escape_like(&q)),
            per_query,
            &pair_a,
            &pair_b,
            2,
            &mut found,
        );
        // 3: FTS5 trong nghĩa/ví dụ/cách đọc (mỗi token là tiền tố, AND với nhau)
        let fts_query = q
            .split_whitespace()
            .map(|t| format!("\"{}\"*", t.replace('"', "")))
            .collect::<Vec<_>>()
            .join(" AND ");
        if !fts_query.is_empty() {
            collect(
                &conn,
                &pack_id,
                &format!(
                    "SELECT e.id, e.headword, e.phonetic, e.pos, e.meanings_json, e.lang_pair
                     FROM entries_fts f JOIN entries e ON e.id = f.entry_id
                     WHERE entries_fts MATCH ?1 AND {} LIMIT ?2",
                    lang_filter("e.")
                ),
                &fts_query,
                per_query,
                &pair_a,
                &pair_b,
                3,
                &mut found,
            );
        }
    }

    sort_results(found, limit)
}

/// Gợi ý khi gõ: chỉ tiền tố (nhanh), thiếu thì bù bằng chứa-trong-từ.
pub fn suggest(
    data_dir: &Path,
    query: &str,
    limit: i64,
    language: Option<&str>,
) -> Vec<EntrySummary> {
    let q = normalize(query);
    if q.is_empty() {
        return Vec::new();
    }
    let limit = limit.clamp(1, 20);
    let (pair_a, pair_b) = lang_pairs_for(language);
    let mut found: HashMap<(String, i64), (u8, EntrySummary)> = HashMap::new();
    for pack_id in installed_pack_ids(data_dir) {
        let Ok(db_path) = pack_db_path(data_dir, &pack_id) else {
            continue;
        };
        let Ok(conn) = open_pack_readonly(&db_path) else {
            continue;
        };
        collect(
            &conn,
            &pack_id,
            &format!(
                "{SELECT_COLS} WHERE {} AND {} \
                 ORDER BY length(headword_norm), headword_norm LIMIT ?2",
                match_condition(has_alias_table(&conn), "LIKE ?1 ESCAPE '\\'", ""),
                lang_filter("")
            ),
            &format!("{}%", escape_like(&q)),
            limit,
            &pair_a,
            &pair_b,
            1,
            &mut found,
        );
    }
    if (found.len() as i64) < limit {
        for item in search(data_dir, query, limit, language) {
            found
                .entry((item.pack_id.clone(), item.entry_id))
                .or_insert((2, item));
        }
    }
    sort_results(found, limit)
}

pub fn get_entry(
    data_dir: &Path,
    pack_id: &str,
    entry_id: i64,
) -> Result<Option<EntryDetail>, String> {
    let db_path = pack_db_path(data_dir, pack_id)?;
    if !db_path.is_file() {
        return Ok(None);
    }
    let conn = open_pack_readonly(&db_path)?;
    // Pack v1 không có aliases_json, pack v1/v2 không có related_json
    // -> trả rỗng, giao diện tự ẩn phần không có dữ liệu.
    let aliases_expr = if has_column(&conn, "aliases_json") {
        "aliases_json"
    } else {
        "'[]'"
    };
    let related_expr = if has_column(&conn, "related_json") {
        "related_json"
    } else {
        "'{}'"
    };
    let row = conn.query_row(
        &format!(
            "SELECT headword, phonetic, pos, meanings_json, examples_json, lang_pair, {aliases_expr}, {related_expr}
             FROM entries WHERE id = ?1"
        ),
        params![entry_id],
        |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
                r.get::<_, String>(3)?,
                r.get::<_, String>(4)?,
                r.get::<_, String>(5)?,
                r.get::<_, String>(6)?,
                r.get::<_, String>(7)?,
            ))
        },
    );
    match row {
        Ok((
            headword,
            phonetic,
            pos,
            meanings_json,
            examples_json,
            lang_pair,
            aliases_json,
            related_json,
        )) => {
            let related: serde_json::Value =
                serde_json::from_str(&related_json).unwrap_or_default();
            let related_list = |key: &str| -> Vec<String> {
                related[key]
                    .as_array()
                    .map(|a| {
                        a.iter()
                            .filter_map(|v| v.as_str().map(|s| s.to_string()))
                            .collect()
                    })
                    .unwrap_or_default()
            };
            Ok(Some(EntryDetail {
                pack_id: pack_id.to_string(),
                entry_id,
                headword,
                phonetic,
                pos,
                meanings: serde_json::from_str(&meanings_json).unwrap_or_default(),
                examples: serde_json::from_str(&examples_json).unwrap_or_default(),
                aliases: serde_json::from_str(&aliases_json).unwrap_or_default(),
                synonyms: related_list("synonyms"),
                antonyms: related_list("antonyms"),
                word_family: related_list("word_family"),
                phrases: related_list("phrases"),
                lang_pair,
                is_favorite: false, // lib.rs điền từ user.db
            }))
        }
        Err(rusqlite::Error::QueryReturnedNoRows) => Ok(None),
        Err(e) => Err(e.to_string()),
    }
}

/// Từ của ngày: chọn ổn định theo ngày (UTC) từ các gói đã cài,
/// ưu tiên chiều ngoại ngữ -> Việt của nhóm ngôn ngữ đang chọn.
pub fn word_of_day(
    data_dir: &Path,
    language: Option<&str>,
    day_seed: i64,
) -> Result<Option<EntryDetail>, String> {
    let (pair_a, pair_b) = lang_pairs_for(language);
    let mut counts: Vec<(String, i64)> = Vec::new();
    let mut total: i64 = 0;
    for pack_id in installed_pack_ids(data_dir) {
        let Ok(db_path) = pack_db_path(data_dir, &pack_id) else {
            continue;
        };
        let Ok(conn) = open_pack_readonly(&db_path) else {
            continue;
        };
        let count: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM entries WHERE (?1 = '' OR lang_pair = ?1 OR lang_pair = ?2)",
                params![pair_a, pair_b],
                |r| r.get(0),
            )
            .unwrap_or(0);
        if count > 0 {
            total += count;
            counts.push((pack_id, count));
        }
    }
    if total <= 0 {
        return Ok(None);
    }
    let mut idx = day_seed.rem_euclid(total);
    for (pack_id, count) in counts {
        if idx < count {
            let db_path = pack_db_path(data_dir, &pack_id)?;
            let conn = open_pack_readonly(&db_path)?;
            let entry_id: Option<i64> = conn
                .query_row(
                    "SELECT id FROM entries WHERE (?1 = '' OR lang_pair = ?1 OR lang_pair = ?2)
                     ORDER BY id LIMIT 1 OFFSET ?3",
                    params![pair_a, pair_b, idx],
                    |r| r.get(0),
                )
                .ok();
            return match entry_id {
                Some(id) => get_entry(data_dir, &pack_id, id),
                None => Ok(None),
            };
        }
        idx -= count;
    }
    Ok(None)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn language_filter_pairs() {
        assert_eq!(lang_pairs_for(None), (String::new(), String::new()));
        assert_eq!(lang_pairs_for(Some("all")), (String::new(), String::new()));
        assert_eq!(
            lang_pairs_for(Some("en-GB")),
            ("en-GB-vi".to_string(), "vi-en-GB".to_string())
        );
        assert_eq!(
            lang_pairs_for(Some("ja")),
            ("ja-vi".to_string(), "vi-ja".to_string())
        );
    }
}
