#[cfg(not(any(target_os = "android", target_os = "ios")))]
mod desktop;
mod models;
mod normalize;
mod packs;
mod search;
mod translate;
mod user;
mod voice;
#[cfg(windows)]
mod windows_sel;

use models::{
    DesktopSettings, EntryDetail, EntrySummary, FavoriteItem, Flashcard, HistoryItem, PackInfo,
    QuickPayload,
    RemotePack, TranslateConfig, TranslateResult, WordbookItem,
};
use rusqlite::Connection;
use std::path::PathBuf;
use std::sync::Mutex;
use tauri::{Manager, State};

/// Dữ liệu mẫu nhúng sẵn đa ngôn ngữ (Anh-Anh, Anh-Mỹ, Trung, Nhật, Hàn —
/// hai chiều với tiếng Việt) để test ngay lần đầu mở app.
/// KHÔNG phải từ điển đầy đủ — dữ liệu thật sẽ đến qua data pack.

#[tauri::command]
fn list_voice_packs(state: State<'_, AppState>) -> Vec<voice::VoicePackInfo> {
    voice::list_voice_packs(&state.data_dir)
}

#[tauri::command]
async fn download_voice_pack(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    pack_id: String,
) -> Result<voice::VoicePackInfo, String> {
    use tauri::Emitter;
    let id_for_event = pack_id.clone();
    voice::download_voice_pack(&state.data_dir, &pack_id, move |percent| {
        let _ = app.emit(
            "voice-download-progress",
            serde_json::json!({ "id": id_for_event, "percent": percent }),
        );
    })
    .await
}

#[tauri::command]
fn voice_engine_info(state: State<'_, AppState>) -> voice::VoiceEngineInfo {
    voice::voice_engine_info(&state.data_dir)
}

#[tauri::command]
async fn download_voice_engine(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
) -> Result<voice::VoiceEngineInfo, String> {
    use tauri::Emitter;
    voice::download_voice_engine(&state.data_dir, move |percent| {
        let _ = app.emit(
            "voice-download-progress",
            serde_json::json!({ "id": "engine", "percent": percent }),
        );
    })
    .await
}

#[tauri::command]
fn delete_voice_engine(state: State<'_, AppState>) -> Result<(), String> {
    voice::delete_voice_engine(&state.data_dir)
}

#[tauri::command]
fn delete_voice_pack(state: State<'_, AppState>, pack_id: String) -> Result<(), String> {
    voice::delete_voice_pack(&state.data_dir, &pack_id)
}

/// Nhập gói giọng từ file zip tải thủ công (như gói từ điển).
#[tauri::command]
async fn import_voice_pack(
    state: State<'_, AppState>,
    path: String,
) -> Result<voice::VoicePackInfo, String> {
    let data_dir = state.data_dir.clone();
    tauri::async_runtime::spawn_blocking(move || {
        voice::import_voice_pack_zip(&data_dir, std::path::Path::new(&path))
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Đọc offline bằng gói giọng đã cài, trả base64 WAV.
/// Lỗi "NO_VOICE_PACK" = chưa cài gói cho locale này.
#[tauri::command]
async fn synthesize_voice(
    state: State<'_, AppState>,
    text: String,
    locale: String,
) -> Result<String, String> {
    let data_dir = state.data_dir.clone();
    tauri::async_runtime::spawn_blocking(move || voice::synthesize(&data_dir, &text, &locale))
        .await
        .map_err(|e| e.to_string())?
}

pub struct AppState {
    data_dir: PathBuf,
    user_db: Mutex<Connection>,
}

impl AppState {
    fn user_db(&self) -> Result<std::sync::MutexGuard<'_, Connection>, String> {
        self.user_db
            .lock()
            .map_err(|_| "user.db đang bị khoá bởi lỗi trước đó".to_string())
    }
}

#[tauri::command]
async fn search_entries(
    state: State<'_, AppState>,
    query: String,
    limit: Option<i64>,
    language: Option<String>,
) -> Result<Vec<EntrySummary>, String> {
    let data_dir = state.data_dir.clone();
    tauri::async_runtime::spawn_blocking(move || {
        search::search(&data_dir, &query, limit.unwrap_or(30), language.as_deref())
    })
    .await
    .map_err(|e| e.to_string())
}

#[tauri::command]
async fn suggest_entries(
    state: State<'_, AppState>,
    query: String,
    limit: Option<i64>,
    language: Option<String>,
) -> Result<Vec<EntrySummary>, String> {
    let data_dir = state.data_dir.clone();
    tauri::async_runtime::spawn_blocking(move || {
        search::suggest(&data_dir, &query, limit.unwrap_or(8), language.as_deref())
    })
    .await
    .map_err(|e| e.to_string())
}

#[tauri::command]
fn get_entry(
    state: State<'_, AppState>,
    pack_id: String,
    entry_id: i64,
) -> Result<Option<EntryDetail>, String> {
    let mut detail = search::get_entry(&state.data_dir, &pack_id, entry_id)?;
    if let Some(entry) = detail.as_mut() {
        let conn = state.user_db()?;
        entry.is_favorite = user::is_favorite(&conn, &pack_id, entry_id);
        // Mở chi tiết = đã tra -> ghi lịch sử.
        let _ = user::record_history(&conn, &pack_id, entry_id, &entry.headword.clone());
    }
    Ok(detail)
}

#[tauri::command]
fn list_packs(state: State<'_, AppState>) -> Vec<PackInfo> {
    packs::list_installed(&state.data_dir)
}

#[tauri::command]
async fn fetch_remote_packs(manifest_url: String) -> Result<Vec<RemotePack>, String> {
    packs::fetch_manifest(&manifest_url).await
}

#[tauri::command]
async fn download_pack(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    manifest_url: String,
    pack_id: String,
) -> Result<PackInfo, String> {
    use tauri::Emitter;
    let id_for_event = pack_id.clone();
    packs::download_pack(&state.data_dir, &manifest_url, &pack_id, move |percent, downloaded, total| {
        let _ = app.emit(
            "pack-download-progress",
            serde_json::json!({
                "packId": id_for_event,
                "percent": percent,
                "downloaded": downloaded,
                "total": total,
            }),
        );
    })
    .await
}

#[tauri::command]
fn import_pack(state: State<'_, AppState>, path: String) -> Result<PackInfo, String> {
    packs::import_pack_file(&state.data_dir, std::path::Path::new(&path))
}

#[tauri::command]
fn delete_pack(state: State<'_, AppState>, pack_id: String) -> Result<(), String> {
    packs::delete_pack(&state.data_dir, &pack_id)
}

#[tauri::command]
fn list_history(
    state: State<'_, AppState>,
    limit: Option<i64>,
) -> Result<Vec<HistoryItem>, String> {
    let conn = state.user_db()?;
    user::list_history(&conn, limit.unwrap_or(50).clamp(1, 200))
}

#[tauri::command]
fn clear_history(state: State<'_, AppState>) -> Result<(), String> {
    let conn = state.user_db()?;
    user::clear_history(&conn)
}

#[tauri::command]
fn list_favorites(state: State<'_, AppState>) -> Result<Vec<FavoriteItem>, String> {
    let conn = state.user_db()?;
    user::list_favorites(&conn)
}

#[tauri::command]
fn toggle_favorite(
    state: State<'_, AppState>,
    pack_id: String,
    entry_id: i64,
    headword: String,
) -> Result<bool, String> {
    let conn = state.user_db()?;
    user::toggle_favorite(&conn, &pack_id, entry_id, &headword)
}

/// Khóa settings giao diện được phép đọc/ghi trực tiếp. Các khóa nhạy cảm
/// (nhà cung cấp dịch, phím tắt PC...) chỉ ghi qua lệnh chuyên dụng đã
/// kiểm tra giá trị, tránh giao diện ghi đè tùy tiện.
const UI_SETTING_KEYS: [&str; 4] = ["theme", "manifest_url", "language", "offline_only"];

#[tauri::command]
fn get_setting(state: State<'_, AppState>, key: String) -> Result<Option<String>, String> {
    if !UI_SETTING_KEYS.contains(&key.as_str()) {
        return Err(format!("Khóa cài đặt không được phép: {key}"));
    }
    let conn = state.user_db()?;
    Ok(user::get_setting(&conn, &key))
}

#[tauri::command]
fn set_setting(state: State<'_, AppState>, key: String, value: String) -> Result<(), String> {
    if !UI_SETTING_KEYS.contains(&key.as_str()) {
        return Err(format!("Khóa cài đặt không được phép: {key}"));
    }
    if value.len() > 4096 {
        return Err("Giá trị cài đặt quá dài".to_string());
    }
    let conn = state.user_db()?;
    user::set_setting(&conn, &key, &value)
}

/// Khóa Chỉ offline ở phía lõi: khi bật, dịch online bị chặn bất kể
/// nhà cung cấp đang chọn (giao diện đồng bộ cờ này qua set_setting).
fn offline_only(state: &AppState) -> bool {
    state
        .user_db()
        .ok()
        .and_then(|conn| user::get_setting(&conn, "offline_only"))
        .map(|v| v == "1")
        .unwrap_or(false)
}


fn load_translate_config(state: &AppState) -> Result<TranslateConfig, String> {
    let conn = state.user_db()?;
    Ok(TranslateConfig {
        provider: user::get_setting(&conn, "translate_provider")
            .unwrap_or_else(|| "auto".to_string()),
        base_url: user::get_setting(&conn, "translate_base_url")
            .unwrap_or_else(|| "https://api.openai.com/v1".to_string()),
        model: user::get_setting(&conn, "translate_model")
            .unwrap_or_else(|| "gpt-4o-mini".to_string()),
        has_api_key: translate::load_api_key(&state.data_dir).is_some(),
    })
}

#[tauri::command]
fn get_translate_config(state: State<'_, AppState>) -> Result<TranslateConfig, String> {
    load_translate_config(&state)
}

#[tauri::command]
fn set_translate_config(
    state: State<'_, AppState>,
    provider: String,
    base_url: String,
    model: String,
    api_key: Option<String>,
) -> Result<TranslateConfig, String> {
    if !["auto", "offline", "google", "openai"].contains(&provider.as_str()) {
        return Err(format!("Nhà cung cấp không hỗ trợ: {provider}"));
    }
    if provider == "openai" {
        translate::validate_base_url(&base_url)?;
    }
    {
        let conn = state.user_db()?;
        user::set_setting(&conn, "translate_provider", &provider)?;
        user::set_setting(&conn, "translate_base_url", base_url.trim())?;
        user::set_setting(&conn, "translate_model", model.trim())?;
    }
    // api_key = None: giữ khóa cũ; Some(""): xoá khóa; Some(k): lưu khóa mới.
    if let Some(key) = api_key {
        translate::save_api_key(&state.data_dir, &key)?;
    }
    load_translate_config(&state)
}

#[tauri::command]
async fn translate_text(
    state: State<'_, AppState>,
    text: String,
    source: String,
    target: String,
) -> Result<TranslateResult, String> {
    let config = load_translate_config(&state)?;
    // Chỉ offline: ép nhà cung cấp offline và không đọc khóa API.
    let provider = if offline_only(&state) {
        "offline"
    } else {
        config.provider.as_str()
    };
    let api_key = if provider == "openai" {
        translate::load_api_key(&state.data_dir)
    } else {
        None
    };
    translate::translate(
        &state.data_dir,
        &text,
        &source,
        &target,
        provider,
        &config,
        api_key.as_deref(),
    )
    .await
}

#[tauri::command]
async fn test_translate_connection(state: State<'_, AppState>) -> Result<String, String> {
    if offline_only(&state) {
        return Err(
            "Đang bật Chỉ offline nên không kiểm tra kết nối dịch online.              Tắt Chỉ offline trong Cài đặt nếu muốn kiểm tra."
                .to_string(),
        );
    }
    let config = load_translate_config(&state)?;
    let api_key = translate::load_api_key(&state.data_dir);
    translate::test_connection(&config.provider, &config, api_key.as_deref()).await
}

#[tauri::command]
fn save_wordbook(
    state: State<'_, AppState>,
    source_text: String,
    translated: String,
    source_lang: String,
    target_lang: String,
    origin: String,
) -> Result<i64, String> {
    let conn = state.user_db()?;
    user::save_wordbook(
        &conn,
        &source_text,
        &translated,
        &source_lang,
        &target_lang,
        &origin,
    )
}

#[tauri::command]
fn list_wordbook(state: State<'_, AppState>) -> Result<Vec<WordbookItem>, String> {
    let conn = state.user_db()?;
    user::list_wordbook(&conn)
}

#[tauri::command]
fn delete_wordbook(state: State<'_, AppState>, id: i64) -> Result<(), String> {
    let conn = state.user_db()?;
    user::delete_wordbook(&conn, id)
}


#[tauri::command]
fn word_of_day(
    state: State<'_, AppState>,
    language: Option<String>,
) -> Result<Option<EntryDetail>, String> {
    let day_seed = user::now_secs() / 86400;
    let mut entry = search::word_of_day(&state.data_dir, language.as_deref(), day_seed)?;
    if let Some(e) = entry.as_mut() {
        let conn = state.user_db()?;
        e.is_favorite = user::is_favorite(&conn, &e.pack_id, e.entry_id);
    }
    Ok(entry)
}

#[tauri::command]
fn add_flashcard(
    state: State<'_, AppState>,
    front: String,
    back: String,
    phonetic: String,
    lang_pair: String,
    example: String,
) -> Result<i64, String> {
    let conn = state.user_db()?;
    user::add_flashcard(&conn, &front, &back, &phonetic, &lang_pair, &example)
}

#[tauri::command]
fn list_flashcards(state: State<'_, AppState>) -> Result<Vec<Flashcard>, String> {
    let conn = state.user_db()?;
    user::list_flashcards(&conn)
}

#[tauri::command]
fn review_flashcard(state: State<'_, AppState>, id: i64, remembered: bool) -> Result<(), String> {
    let conn = state.user_db()?;
    user::review_flashcard(&conn, id, remembered)
}

#[tauri::command]
fn delete_flashcard(state: State<'_, AppState>, id: i64) -> Result<(), String> {
    let conn = state.user_db()?;
    user::delete_flashcard(&conn, id)
}

#[tauri::command]
fn get_desktop_settings(app: tauri::AppHandle) -> DesktopSettings {
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        desktop::load_settings(&app)
    }
    #[cfg(any(target_os = "android", target_os = "ios"))]
    {
        let _ = app;
        DesktopSettings {
            read_hotkey: "ctrl+alt+r".to_string(),
            replace_hotkey: "ctrl+alt+t".to_string(),
            read_target: "vi".to_string(),
            replace_target: "en-US".to_string(),
            close_to_tray: false,
            bubble_enabled: false,
            autostart: false,
            tray_available: false,
            is_desktop: false,
        }
    }
}

#[tauri::command]
fn set_desktop_settings(
    app: tauri::AppHandle,
    settings: DesktopSettings,
) -> Result<DesktopSettings, String> {
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        desktop::save_settings(&app, &settings)
    }
    #[cfg(any(target_os = "android", target_os = "ios"))]
    {
        let _ = (app, settings);
        Err("Cài đặt phím tắt/khay chỉ có trên PC.".to_string())
    }
}

#[tauri::command]
fn get_pending_quick(app: tauri::AppHandle) -> Option<QuickPayload> {
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        app.state::<desktop::DesktopState>()
            .pending_quick
            .lock()
            .ok()
            .and_then(|slot| slot.clone())
    }
    #[cfg(any(target_os = "android", target_os = "ios"))]
    {
        let _ = app;
        None
    }
}

#[tauri::command]
fn close_quick(app: tauri::AppHandle) {
    if let Some(window) = app.get_webview_window("quick") {
        let _ = window.hide();
    }
}

/// Văn bản chia sẻ/chọn từ app khác trên Android (P4): MainActivity ghi vào
/// file pending_shared.txt trong thư mục dữ liệu app; đọc xong xoá file.
#[tauri::command]
fn get_pending_shared_text(state: State<'_, AppState>) -> Option<String> {
    let path = state.data_dir.join("pending_shared.txt");
    let text = std::fs::read_to_string(&path).ok()?;
    let _ = std::fs::remove_file(&path);
    let text = text.trim().to_string();
    if text.is_empty() { None } else { Some(text) }
}

/// Bật/tắt bong bóng nổi Android (P4): ghi cờ để MainActivity xin quyền
/// overlay và khởi động/dừng BubbleService khi app quay lại tiền cảnh.
#[tauri::command]
fn set_bubble_enabled(state: State<'_, AppState>, enabled: bool) -> Result<(), String> {
    let path = state.data_dir.join("bubble_enabled.txt");
    std::fs::write(&path, if enabled { "1" } else { "0" }).map_err(|e| e.to_string())
}

#[tauri::command]
fn get_bubble_enabled(state: State<'_, AppState>) -> bool {
    std::fs::read_to_string(state.data_dir.join("bubble_enabled.txt"))
        .map(|v| v.trim() == "1")
        .unwrap_or(false)
}


/// P3: thay đoạn đang chọn bằng bản dịch, kiểm tra lại trước khi dán.
#[tauri::command]
fn replace_selection(app: tauri::AppHandle, translated: String) -> Result<String, String> {
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        desktop::replace_selection(&app, &translated)
    }
    #[cfg(any(target_os = "android", target_os = "ios"))]
    {
        let _ = (app, translated);
        Err("Thay thế trực tiếp chỉ có trên PC Windows.".to_string())
    }
}

#[tauri::command]
fn bubble_action(app: tauri::AppHandle, mode: String) -> Result<(), String> {
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        desktop::bubble_action(&app, &mode)
    }
    #[cfg(any(target_os = "android", target_os = "ios"))]
    {
        let _ = (app, mode);
        Err("Nút nổi chỉ có trên PC Windows.".to_string())
    }
}

/// Ghi lỗi khởi động ra startup-error.txt trong filesDir của app Android
/// (BootActivity đọc ở lần mở sau và hiện ErrorActivity). Trên desktop ghi
/// vào thư mục tạm. Định dạng dòng đầu khớp phía Kotlin: versionName=x.y.z
fn write_startup_error(detail: &str) {
    let text = format!("versionName={}\n{}", env!("CARGO_PKG_VERSION"), detail);
    #[cfg(target_os = "android")]
    let candidates = [
        "/data/user/0/vn.local.tu_dien_offline/files/startup-error.txt",
        "/data/data/vn.local.tu_dien_offline/files/startup-error.txt",
    ];
    #[cfg(not(target_os = "android"))]
    let candidates = ["/tmp/tu-dien-offline-startup-error.txt"];
    for path in candidates {
        if let Some(parent) = std::path::Path::new(path).parent() {
            let _ = std::fs::create_dir_all(parent);
        }
        if std::fs::write(path, &text).is_ok() {
            break;
        }
    }
    eprintln!("Lỗi khởi động Từ Điển Offline: {detail}");
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // Panic ở bất kỳ đâu lúc khởi động (setup, plugin, WebView) đều ghi lại
    // thay vì giết process im lặng: trên Android, run() được gọi từ
    // ProcessLifecycleObserver sau MainActivity.onCreate nên try/catch phía
    // Kotlin không bao được đoạn này.
    std::panic::set_hook(Box::new(|info| {
        write_startup_error(&format!("Rust panic: {info}"));
    }));
    if let Err(payload) = std::panic::catch_unwind(run_inner) {
        let detail = payload
            .downcast_ref::<&str>()
            .map(|s| s.to_string())
            .or_else(|| payload.downcast_ref::<String>().cloned())
            .unwrap_or_else(|| "panic không rõ nội dung".to_string());
        write_startup_error(&format!("Rust panic: {detail}"));
    }
}

fn run_inner() {
    let mut builder = tauri::Builder::default().plugin(tauri_plugin_dialog::init());
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        builder = builder
            .plugin(
                tauri_plugin_global_shortcut::Builder::new()
                    .with_handler(|app, shortcut, event| {
                        desktop::on_shortcut(app, shortcut, event.state());
                    })
                    .build(),
            )
            .plugin(tauri_plugin_autostart::init(
                tauri_plugin_autostart::MacosLauncher::LaunchAgent,
                None,
            ))
            .plugin(tauri_plugin_clipboard_manager::init())
            .manage(desktop::DesktopState::default())
            .on_window_event(|window, event| {
                if window.label() == "main" {
                    if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                        if desktop::should_close_to_tray(window.app_handle()) {
                            api.prevent_close();
                            let _ = window.hide();
                        }
                    }
                }
            });
    }
    builder
        .setup(|app| {
            // Không để lỗi thư mục/SQLite giết app lúc mở: dự phòng thư mục
            // files của app Android, user.db lỗi thì dùng bản trong bộ nhớ.
            let data_dir = app.path().app_data_dir().unwrap_or_else(|e| {
                write_startup_error(&format!("app_data_dir lỗi, dùng dự phòng: {e}"));
                #[cfg(target_os = "android")]
                {
                    PathBuf::from("/data/user/0/vn.local.tu_dien_offline/files")
                }
                #[cfg(not(target_os = "android"))]
                {
                    std::env::temp_dir().join("tu-dien-offline")
                }
            });
            let _ = std::fs::create_dir_all(packs::dictionaries_dir(&data_dir));
            let user_db = user::open_user_db(&data_dir).unwrap_or_else(|e| {
                write_startup_error(&format!("Mở user.db lỗi, dùng bộ nhớ tạm: {e}"));
                let conn = Connection::open_in_memory().expect("SQLite in-memory");
                let _ = conn.execute_batch(
                    "CREATE TABLE IF NOT EXISTS history (pack_id TEXT NOT NULL, entry_id INTEGER NOT NULL, headword TEXT NOT NULL, searched_at INTEGER NOT NULL, PRIMARY KEY (pack_id, entry_id));
                     CREATE TABLE IF NOT EXISTS favorites (pack_id TEXT NOT NULL, entry_id INTEGER NOT NULL, headword TEXT NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY (pack_id, entry_id));
                     CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
                     CREATE TABLE IF NOT EXISTS wordbook (id INTEGER PRIMARY KEY AUTOINCREMENT, source_text TEXT NOT NULL, translated TEXT NOT NULL, source_lang TEXT NOT NULL, target_lang TEXT NOT NULL, origin TEXT NOT NULL, created_at INTEGER NOT NULL);
                     CREATE TABLE IF NOT EXISTS flashcards (id INTEGER PRIMARY KEY AUTOINCREMENT, front TEXT NOT NULL, back TEXT NOT NULL, phonetic TEXT NOT NULL DEFAULT '', lang_pair TEXT NOT NULL DEFAULT '', example TEXT NOT NULL DEFAULT '', level INTEGER NOT NULL DEFAULT 0, due_at INTEGER NOT NULL DEFAULT 0, lapses INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, UNIQUE(front, lang_pair));",
                );
                conn
            });

            // App nhẹ: không đóng gói dữ liệu từ điển trong APK.
            // Người dùng tải pack từng ngôn ngữ ở tab Gói dữ liệu
            // (manifest trên GitHub Releases của R-Trans) khi cần.

            app.manage(AppState {
                data_dir,
                user_db: Mutex::new(user_db),
            });
            #[cfg(not(any(target_os = "android", target_os = "ios")))]
            {
                if let Err(e) = desktop::build_tray(app.handle()) {
                    eprintln!("Không dựng được khay hệ thống: {e}");
                }
                if let Err(e) = desktop::register_hotkeys(app.handle()) {
                    eprintln!("Không đăng ký được phím tắt toàn cục: {e}");
                }
                desktop::start_bubble_watcher(app.handle());
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            search_entries,
            suggest_entries,
            get_entry,
            list_packs,
            fetch_remote_packs,
            download_pack,
            import_pack,
            delete_pack,
            list_history,
            clear_history,
            list_favorites,
            toggle_favorite,
            get_setting,
            set_setting,
            get_translate_config,
            set_translate_config,
            translate_text,
            test_translate_connection,
            save_wordbook,
            list_wordbook,
            delete_wordbook,
            word_of_day,
            add_flashcard,
            list_flashcards,
            review_flashcard,
            delete_flashcard,
            get_desktop_settings,
            set_desktop_settings,
            get_pending_quick,
            close_quick,
            get_pending_shared_text,
            set_bubble_enabled,
            get_bubble_enabled,
            replace_selection,
            bubble_action,
            list_voice_packs,
            voice_engine_info,
            download_voice_engine,
            delete_voice_engine,
            download_voice_pack,
            delete_voice_pack,
            import_voice_pack,
            synthesize_voice,
        ])
        .run(tauri::generate_context!())
        .expect("Lỗi khi chạy ứng dụng Từ Điển Offline");
}
