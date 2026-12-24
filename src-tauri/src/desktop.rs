//! P2/P3 phía PC: khay hệ thống, phím tắt toàn cục hai chế độ
//! (Dịch để đọc / Dịch thay thế), popup dịch nhanh lấy vùng chọn,
//! đóng xuống khay, tự khởi động cùng hệ thống.
//!
//! - Windows: đọc vùng chọn bằng UI Automation (windows_sel.rs), fallback
//!   sao chép clipboard tường minh có sao lưu/khôi phục.
//! - Linux/macOS: phím tắt toàn cục + dùng nội dung clipboard hiện tại
//!   (không tự gửi Ctrl+C, không thay thế trực tiếp — ghi rõ trong popup).

use crate::models::{DesktopSettings, QuickPayload};
use crate::{user, AppState};
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindowBuilder};
use tauri_plugin_clipboard_manager::ClipboardExt;
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};

#[cfg(windows)]
use crate::windows_sel::SelectionContext;

/// Ngữ cảnh vùng chọn gần nhất (P3 dùng để kiểm tra lại trước khi thay).
#[derive(Default)]
pub struct DesktopState {
    pub pending_quick: Mutex<Option<QuickPayload>>,
    #[cfg(windows)]
    pub selection: Mutex<Option<SelectionContext>>,
    pub tray_built: Mutex<bool>,
}

pub fn tray_available() -> bool {
    cfg!(any(windows, target_os = "macos"))
}

fn setting(app: &AppHandle, key: &str) -> Option<String> {
    let state = app.state::<AppState>();
    let conn = state.user_db().ok()?;
    user::get_setting(&conn, key)
}

pub fn load_settings(app: &AppHandle) -> DesktopSettings {
    let autostart = {
        use tauri_plugin_autostart::ManagerExt;
        app.autolaunch().is_enabled().unwrap_or(false)
    };
    DesktopSettings {
        read_hotkey: setting(app, "desktop_read_hotkey")
            .unwrap_or_else(|| "ctrl+alt+r".to_string()),
        replace_hotkey: setting(app, "desktop_replace_hotkey")
            .unwrap_or_else(|| "ctrl+alt+t".to_string()),
        read_target: setting(app, "desktop_read_target").unwrap_or_else(|| "vi".to_string()),
        replace_target: setting(app, "desktop_replace_target")
            .unwrap_or_else(|| "en-US".to_string()),
        close_to_tray: setting(app, "desktop_close_to_tray")
            .map(|v| v == "1")
            .unwrap_or(true),
        bubble_enabled: setting(app, "desktop_bubble_enabled")
            .map(|v| v == "1")
            .unwrap_or(true),
        autostart,
        tray_available: tray_available(),
        is_desktop: true,
    }
}

pub fn save_settings(app: &AppHandle, s: &DesktopSettings) -> Result<DesktopSettings, String> {
    // Kiểm tra phím tắt parse được và không trùng nhau trước khi lưu/đăng ký.
    let read: Shortcut = s
        .read_hotkey
        .parse()
        .map_err(|e| format!("Phím tắt Dịch để đọc không hợp lệ: {e}"))?;
    let replace: Shortcut = s
        .replace_hotkey
        .parse()
        .map_err(|e| format!("Phím tắt Dịch thay thế không hợp lệ: {e}"))?;
    if read == replace {
        return Err("Hai phím tắt phải khác nhau.".to_string());
    }
    {
        let state = app.state::<AppState>();
        let conn = state.user_db()?;
        user::set_setting(&conn, "desktop_read_hotkey", &s.read_hotkey)?;
        user::set_setting(&conn, "desktop_replace_hotkey", &s.replace_hotkey)?;
        user::set_setting(&conn, "desktop_read_target", &s.read_target)?;
        user::set_setting(&conn, "desktop_replace_target", &s.replace_target)?;
        user::set_setting(
            &conn,
            "desktop_close_to_tray",
            if s.close_to_tray { "1" } else { "0" },
        )?;
        user::set_setting(
            &conn,
            "desktop_bubble_enabled",
            if s.bubble_enabled { "1" } else { "0" },
        )?;
    }
    {
        use tauri_plugin_autostart::ManagerExt;
        let launcher = app.autolaunch();
        let result = if s.autostart {
            launcher.enable()
        } else {
            launcher.disable()
        };
        result.map_err(|e| format!("Không đổi được tự khởi động: {e}"))?;
    }
    register_hotkeys(app)?;
    Ok(load_settings(app))
}

/// Đăng ký (lại) hai phím tắt toàn cục theo cài đặt đã lưu.
pub fn register_hotkeys(app: &AppHandle) -> Result<(), String> {
    let settings = load_settings(app);
    let gs = app.global_shortcut();
    let _ = gs.unregister_all();
    for hotkey in [&settings.read_hotkey, &settings.replace_hotkey] {
        let shortcut: Shortcut = hotkey
            .parse()
            .map_err(|e| format!("Phím tắt không hợp lệ ({hotkey}): {e}"))?;
        gs.register(shortcut)
            .map_err(|e| format!("Không đăng ký được phím tắt {hotkey} (có thể đã bị app khác chiếm): {e}"))?;
    }
    Ok(())
}

/// Handler phím tắt: xác định chế độ theo phím đã bấm rồi bắt vùng chọn.
pub fn on_shortcut(app: &AppHandle, shortcut: &Shortcut, state: ShortcutState) {
    if state != ShortcutState::Pressed {
        return;
    }
    let settings = load_settings(app);
    let mode = if shortcut
        .to_string()
        .eq_ignore_ascii_case(&settings.replace_hotkey.replace(' ', ""))
        || settings
            .replace_hotkey
            .parse::<Shortcut>()
            .map(|s| &s == shortcut)
            .unwrap_or(false)
    {
        "replace"
    } else {
        "read"
    };
    trigger(app.clone(), mode.to_string());
}

/// Bắt vùng chọn rồi mở popup dịch nhanh (chạy nền để không chặn UI).
pub fn trigger(app: AppHandle, mode: String) {
    std::thread::spawn(move || {
        let settings = load_settings(&app);
        let target = if mode == "replace" {
            settings.replace_target.clone()
        } else {
            settings.read_target.clone()
        };
        let payload = capture_selection(&app, &mode, &target);
        open_quick_popup(&app, payload);
    });
}

fn capture_selection(app: &AppHandle, mode: &str, target: &str) -> QuickPayload {
    #[cfg(windows)]
    {
        if let Some(ctx) = crate::windows_sel::capture_uia_selection() {
            let payload = QuickPayload {
                text: ctx.text.clone(),
                mode: mode.to_string(),
                target: target.to_string(),
                editable: ctx.editable,
                source: ctx.source.to_string(),
                notice: None,
            };
            if let Ok(mut slot) = app.state::<DesktopState>().selection.lock() {
                *slot = Some(ctx);
            }
            return payload;
        }
        // Fallback tường minh: sao lưu clipboard, gửi Ctrl+C, đọc, khôi phục.
        // Chỉ khôi phục nếu clipboard vẫn là bản sao chép của mình (sequence).
        let backup = app.clipboard().read_text().ok();
        let seq_before = crate::windows_sel::clipboard_sequence();
        crate::windows_sel::send_copy();
        std::thread::sleep(std::time::Duration::from_millis(180));
        let seq_after = crate::windows_sel::clipboard_sequence();
        let copied = app.clipboard().read_text().ok();
        if seq_after != seq_before {
            if let Some(old) = &backup {
                let _ = app.clipboard().write_text(old.clone());
            }
        }
        if seq_after != seq_before {
            if let Some(text) = copied.filter(|t| !t.trim().is_empty()) {
                let ctx = SelectionContext {
                    text: text.clone(),
                    // Không xác định được ô sửa được -> coi như chỉ-đọc.
                    editable: None,
                    source: "clipboard",
                    hwnd: crate::windows_sel::foreground_hwnd(),
                    cursor: crate::windows_sel::cursor_pos(),
                };
                if let Ok(mut slot) = app.state::<DesktopState>().selection.lock() {
                    *slot = Some(ctx);
                }
                return QuickPayload {
                    text,
                    mode: mode.to_string(),
                    target: target.to_string(),
                    editable: None,
                    source: "clipboard".to_string(),
                    notice: Some(
                        "Không đọc được vùng chọn qua UI Automation nên đã sao chép tạm (clipboard cũ đã khôi phục). Chưa xác định được ô sửa được nên không thay thế trực tiếp."
                            .to_string(),
                    ),
                };
            }
        }
        return QuickPayload {
            text: String::new(),
            mode: mode.to_string(),
            target: target.to_string(),
            editable: None,
            source: "manual".to_string(),
            notice: Some(
                "Không bắt được văn bản đang chọn. Hãy bôi đen chữ rồi bấm phím tắt, hoặc dán chữ vào ô dưới."
                    .to_string(),
            ),
        };
    }
    #[cfg(not(windows))]
    {
        // Linux/macOS: không tự gửi phím sao chép; dùng clipboard hiện tại
        // và nói rõ để người dùng chủ động sao chép trước.
        let text = app.clipboard().read_text().unwrap_or_default();
        QuickPayload {
            text: text.clone(),
            mode: mode.to_string(),
            target: target.to_string(),
            editable: None,
            source: "clipboard".to_string(),
            notice: Some(if text.trim().is_empty() {
                "Clipboard đang trống. Hãy sao chép đoạn chữ cần dịch rồi bấm phím tắt lại, hoặc dán vào ô dưới.".to_string()
            } else {
                "Đang dịch nội dung clipboard hiện tại (Linux/macOS chưa đọc trực tiếp vùng chọn và chưa thay thế trực tiếp).".to_string()
            }),
        }
    }
}

/// Mở (hoặc đưa lên trước) popup dịch nhanh và gửi văn bản sang.
pub fn open_quick_popup(app: &AppHandle, payload: QuickPayload) {
    if let Ok(mut slot) = app.state::<DesktopState>().pending_quick.lock() {
        *slot = Some(payload.clone());
    }
    let app2 = app.clone();
    let _ = app.run_on_main_thread(move || {
        if let Some(window) = app2.get_webview_window("quick") {
            let _ = window.show();
            let _ = window.set_focus();
        } else {
            let built = WebviewWindowBuilder::new(
                &app2,
                "quick",
                WebviewUrl::App("index.html#quick".into()),
            )
            .title("Dịch nhanh")
            .inner_size(460.0, 520.0)
            .min_inner_size(360.0, 420.0)
            .always_on_top(true)
            .skip_taskbar(true)
            .decorations(false)
            .resizable(true)
            .build();
            if let Err(e) = built {
                eprintln!("Không mở được popup dịch nhanh: {e}");
                return;
            }
        }
        let _ = app2.emit_to("quick", "quick-translate", payload);
    });
}

pub fn show_main(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

/// Dựng khay hệ thống (Windows/macOS). Linux: bỏ qua, ghi rõ trong cài đặt.
pub fn build_tray(app: &AppHandle) -> Result<(), String> {
    #[cfg(any(windows, target_os = "macos"))]
    {
        use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
        use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};

        let open = MenuItem::with_id(app, "open", "Mở Từ Điển Offline", true, None::<&str>)
            .map_err(|e| e.to_string())?;
        let read = MenuItem::with_id(app, "read", "Dịch để đọc", true, None::<&str>)
            .map_err(|e| e.to_string())?;
        let replace = MenuItem::with_id(app, "replace", "Dịch thay thế", true, None::<&str>)
            .map_err(|e| e.to_string())?;
        let sep = PredefinedMenuItem::separator(app).map_err(|e| e.to_string())?;
        let quit = MenuItem::with_id(app, "quit", "Thoát", true, None::<&str>)
            .map_err(|e| e.to_string())?;
        let menu = Menu::with_items(app, &[&open, &read, &replace, &sep, &quit])
            .map_err(|e| e.to_string())?;

        let mut builder = TrayIconBuilder::with_id("main-tray")
            .tooltip("Từ Điển Offline")
            .menu(&menu)
            .show_menu_on_left_click(false)
            .on_menu_event(|app, event| match event.id.as_ref() {
                "open" => show_main(app),
                "read" => trigger(app.clone(), "read".to_string()),
                "replace" => trigger(app.clone(), "replace".to_string()),
                "quit" => app.exit(0),
                _ => {}
            })
            .on_tray_icon_event(|tray, event| {
                if let TrayIconEvent::Click {
                    button: MouseButton::Left,
                    button_state: MouseButtonState::Up,
                    ..
                } = event
                {
                    show_main(tray.app_handle());
                }
            });
        if let Some(icon) = app.default_window_icon() {
            builder = builder.icon(icon.clone());
        }
        builder.build(app).map_err(|e| e.to_string())?;
        if let Ok(mut built) = app.state::<DesktopState>().tray_built.lock() {
            *built = true;
        }
        Ok(())
    }
    #[cfg(not(any(windows, target_os = "macos")))]
    {
        let _ = app;
        Ok(())
    }
}

/// Đóng cửa sổ chính xuống khay thay vì thoát (chỉ khi tray thật sự có).
pub fn should_close_to_tray(app: &AppHandle) -> bool {
    let tray_built = app
        .state::<DesktopState>()
        .tray_built
        .lock()
        .map(|b| *b)
        .unwrap_or(false);
    tray_built && load_settings(app).close_to_tray
}


/// P3: thay đoạn đang chọn bằng bản dịch.
/// Chỉ Windows + ô sửa được xác định rõ; kiểm tra lại cửa sổ/nội dung chọn
/// ngay trước khi dán; sao lưu clipboard và khôi phục nếu chưa bị app khác đổi.
/// Không bao giờ gửi Enter.
pub fn replace_selection(app: &AppHandle, translated: &str) -> Result<String, String> {
    #[cfg(windows)]
    {
        let ctx = app
            .state::<DesktopState>()
            .selection
            .lock()
            .map_err(|_| "Trạng thái vùng chọn đang bị khoá.".to_string())?
            .clone()
            .ok_or_else(|| "Chưa có vùng chọn nào được bắt. Hãy bôi đen chữ rồi bấm phím tắt Dịch thay thế.".to_string())?;
        if ctx.editable != Some(true) {
            return Err(
                "Ô này chỉ-đọc hoặc chưa xác định được ô sửa được nên không dán đè. Hãy sao chép bản dịch."
                    .to_string(),
            );
        }
        if translated.trim().is_empty() {
            return Err("Bản dịch trống.".to_string());
        }
        // Đưa focus về app nguồn rồi kiểm tra lại toàn bộ trước khi thay.
        crate::windows_sel::focus_window(ctx.hwnd);
        std::thread::sleep(std::time::Duration::from_millis(150));
        if !crate::windows_sel::revalidate(&ctx) {
            return Err(
                "Vùng chọn đã thay đổi (cửa sổ/nội dung/ô sửa) nên đã huỷ thay thế để tránh dán nhầm."
                    .to_string(),
            );
        }
        let backup = app.clipboard().read_text().ok();
        app.clipboard()
            .write_text(translated.to_string())
            .map_err(|e| format!("Không ghi được clipboard: {e}"))?;
        let seq_ours = crate::windows_sel::clipboard_sequence();
        std::thread::sleep(std::time::Duration::from_millis(60));
        crate::windows_sel::send_paste();
        std::thread::sleep(std::time::Duration::from_millis(300));
        // Chỉ khôi phục clipboard cũ nếu chưa có app nào khác ghi đè sau mình.
        if crate::windows_sel::clipboard_sequence() == seq_ours {
            if let Some(old) = backup {
                let _ = app.clipboard().write_text(old);
            }
        }
        if let Some(window) = app.get_webview_window("quick") {
            let _ = window.hide();
        }
        Ok("Đã thay đoạn đang chọn bằng bản dịch.".to_string())
    }
    #[cfg(not(windows))]
    {
        let _ = (app, translated);
        Err("Thay thế trực tiếp hiện chỉ hỗ trợ Windows. Hãy sao chép bản dịch rồi dán tay.".to_string())
    }
}

/// Hiện nút nổi Đọc/Thay thế cạnh vùng chọn (Windows, P3).
#[cfg(windows)]
fn show_bubble(app: &AppHandle, x: i32, y: i32) {
    use std::sync::atomic::{AtomicU64, Ordering};
    static GENERATION: AtomicU64 = AtomicU64::new(0);
    let generation = GENERATION.fetch_add(1, Ordering::Relaxed) + 1;
    let app2 = app.clone();
    let _ = app.run_on_main_thread(move || {
        let window = match app2.get_webview_window("bubble") {
            Some(w) => w,
            None => match WebviewWindowBuilder::new(
                &app2,
                "bubble",
                WebviewUrl::App("index.html#bubble".into()),
            )
            .title("Dịch nhanh")
            .inner_size(180.0, 48.0)
            .decorations(false)
            .transparent(true)
            .always_on_top(true)
            .skip_taskbar(true)
            .focusable(false)
            .resizable(false)
            .shadow(false)
            .build()
            {
                Ok(w) => w,
                Err(e) => {
                    eprintln!("Không mở được nút nổi: {e}");
                    return;
                }
            },
        };
        let _ = window.set_position(tauri::PhysicalPosition::new(x + 12, y + 16));
        let _ = window.show();
    });
    // Tự ẩn sau 6 giây nếu không có vùng chọn mới.
    let app3 = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_secs(6));
        if GENERATION.load(Ordering::Relaxed) == generation {
            if let Some(window) = app3.get_webview_window("bubble") {
                let _ = window.hide();
            }
        }
    });
}

pub fn hide_bubble(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("bubble") {
        let _ = window.hide();
    }
}

/// Bấm nút nổi: mở popup với đúng ngữ cảnh vùng chọn đã bắt lúc hiện nút.
pub fn bubble_action(app: &AppHandle, mode: &str) -> Result<(), String> {
    hide_bubble(app);
    #[cfg(windows)]
    {
        let ctx = app
            .state::<DesktopState>()
            .selection
            .lock()
            .map_err(|_| "Trạng thái vùng chọn đang bị khoá.".to_string())?
            .clone();
        if let Some(ctx) = ctx {
            let settings = load_settings(app);
            let target = if mode == "replace" {
                settings.replace_target
            } else {
                settings.read_target
            };
            open_quick_popup(
                app,
                QuickPayload {
                    text: ctx.text,
                    mode: mode.to_string(),
                    target,
                    editable: ctx.editable,
                    source: ctx.source.to_string(),
                    notice: None,
                },
            );
            return Ok(());
        }
    }
    // Không còn ngữ cảnh: bắt lại vùng chọn như phím tắt.
    trigger(app.clone(), mode.to_string());
    Ok(())
}

/// Cài hook chuột toàn cục (Windows) để hiện nút nổi sau khi bôi đen chữ.
/// Linux/macOS: không có nút nổi, dùng phím tắt + clipboard.
pub fn start_bubble_watcher(app: &AppHandle) {
    #[cfg(windows)]
    {
        let app = app.clone();
        crate::windows_sel::mouse_hook::start(move |x, y| {
            let app = app.clone();
            std::thread::spawn(move || {
                if !load_settings(&app).bubble_enabled {
                    return;
                }
                // Chờ app nguồn cập nhật vùng chọn sau khi thả chuột.
                std::thread::sleep(std::time::Duration::from_millis(160));
                if let Some(ctx) = crate::windows_sel::capture_uia_selection() {
                    // Không hiện nút nổi cho vùng chọn trong chính app này.
                    if let Some(main) = app.get_webview_window("main") {
                        if let Ok(hwnd) = main.hwnd() {
                            if hwnd.0 as isize == ctx.hwnd {
                                return;
                            }
                        }
                    }
                    if let Ok(mut slot) = app.state::<DesktopState>().selection.lock() {
                        *slot = Some(ctx);
                    }
                    show_bubble(&app, x, y);
                }
            });
        });
    }
    #[cfg(not(windows))]
    {
        let _ = app;
    }
}
