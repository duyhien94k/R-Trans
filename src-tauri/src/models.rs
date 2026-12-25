use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EntrySummary {
    pub pack_id: String,
    pub entry_id: i64,
    pub headword: String,
    pub phonetic: String,
    pub pos: String,
    pub preview: String,
    pub lang_pair: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EntryDetail {
    pub pack_id: String,
    pub entry_id: i64,
    pub headword: String,
    pub phonetic: String,
    pub pos: String,
    pub meanings: Vec<String>,
    pub examples: Vec<String>,
    /// Dạng viết khác / cách đọc tra được: pinyin, kana, romaji, romanization,
    /// chính tả Anh-Anh/Anh-Mỹ, giản thể/phồn thể...
    #[serde(default)]
    pub aliases: Vec<String>,
    /// Đồng nghĩa / trái nghĩa / họ từ / cụm từ-thành ngữ (pack schema v3,
    /// cột related_json; pack cũ trả danh sách rỗng).
    #[serde(default)]
    pub synonyms: Vec<String>,
    #[serde(default)]
    pub antonyms: Vec<String>,
    #[serde(default)]
    pub word_family: Vec<String>,
    #[serde(default)]
    pub phrases: Vec<String>,
    pub lang_pair: String,
    pub is_favorite: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PackInfo {
    pub id: String,
    pub name: String,
    pub lang_pair: String,
    pub version: String,
    pub entry_count: i64,
    pub size_bytes: u64,
}

/// Một pack trong manifest từ xa (file JSON host trên GitHub Releases / server bất kỳ).
/// `sha256` là của file tải về (pack.db hoặc .zip), `url` phải là https
/// (trừ localhost khi dev).
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RemotePack {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub lang_pair: String,
    #[serde(default)]
    pub version: String,
    #[serde(default)]
    pub entry_count: i64,
    #[serde(default)]
    pub size_bytes: u64,
    pub url: String,
    pub sha256: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub source: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub license: String,
}

#[derive(Debug, Clone, Deserialize)]
pub struct RemoteManifest {
    pub packs: Vec<RemotePack>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HistoryItem {
    pub pack_id: String,
    pub entry_id: i64,
    pub headword: String,
    pub searched_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FavoriteItem {
    pub pack_id: String,
    pub entry_id: i64,
    pub headword: String,
    pub created_at: i64,
}

/// Cấu hình nhà cung cấp dịch online (không chứa khóa API).
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TranslateConfig {
    /// "auto" | "offline" | "google" | "openai"
    pub provider: String,
    pub base_url: String,
    pub model: String,
    /// Chỉ cho biết đã lưu khóa hay chưa — khóa không bao giờ trả về giao diện.
    pub has_api_key: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TranslateResult {
    pub translated: String,
    pub source_lang: String,
    pub target_lang: String,
    /// "offline" | "online"
    pub origin: String,
    pub provider_label: String,
}

/// Một mục sổ từ đã lưu từ tab Dịch.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WordbookItem {
    pub id: i64,
    pub source_text: String,
    pub translated: String,
    pub source_lang: String,
    pub target_lang: String,
    pub origin: String,
    pub created_at: i64,
}

/// Cài đặt PC (P2): phím tắt toàn cục, khay hệ thống, tự khởi động.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopSettings {
    pub read_hotkey: String,
    pub replace_hotkey: String,
    pub read_target: String,
    pub replace_target: String,
    pub close_to_tray: bool,
    /// Nút nổi cạnh vùng chọn (Windows, P3).
    pub bubble_enabled: bool,
    pub autostart: bool,
    /// true nếu nền tảng này có tray (Windows/macOS).
    pub tray_available: bool,
    pub is_desktop: bool,
}

/// Văn bản gửi sang popup dịch nhanh (P2/P3).
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QuickPayload {
    pub text: String,
    /// "read" | "replace"
    pub mode: String,
    pub target: String,
    /// true/false nếu biết ô sửa được hay chỉ-đọc; null nếu không xác định.
    pub editable: Option<bool>,
    /// "uia" | "clipboard" | "manual"
    pub source: String,
    pub notice: Option<String>,
}

/// Thẻ flashcard ôn lặp lại (lưu trong user.db, không phụ thuộc pack).
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Flashcard {
    pub id: i64,
    pub front: String,
    pub back: String,
    pub phonetic: String,
    pub lang_pair: String,
    pub example: String,
    /// 0 = mới; bậc ôn: 1,3,7,14,30,60 ngày.
    pub level: i64,
    pub due_at: i64,
    pub lapses: i64,
    pub created_at: i64,
}
