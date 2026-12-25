//! Windows: đọc vùng văn bản đang chọn bằng UI Automation và gửi phím
//! Ctrl+C / Ctrl+V có kiểm soát (P2/P3). Tự viết theo tài liệu Microsoft,
//! không sao chép code của dự án khác.
//!
//! Nguyên tắc an toàn:
//! - Không xác định được ô sửa được hay chỉ-đọc -> coi như chỉ-đọc (không dán).
//! - Trước khi thay thế phải kiểm tra lại cửa sổ tiền cảnh + nội dung chọn.
//! - Không bao giờ gửi Enter.

use windows::core::Interface;
use windows::Win32::Foundation::HWND;
use windows::Win32::System::Com::{
    CoCreateInstance, CoInitializeEx, CLSCTX_INPROC_SERVER, COINIT_APARTMENTTHREADED,
};
use windows::Win32::System::DataExchange::GetClipboardSequenceNumber;
use windows::Win32::UI::Accessibility::{
    CUIAutomation, IUIAutomation, IUIAutomationTextPattern, IUIAutomationValuePattern,
    UIA_IsReadOnlyAttributeId, UIA_TextPatternId, UIA_ValuePatternId,
};
use windows::Win32::UI::Input::KeyboardAndMouse::{
    SendInput, INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT, KEYEVENTF_KEYUP, VIRTUAL_KEY,
    VK_CONTROL,
};
use windows::Win32::UI::WindowsAndMessaging::{GetCursorPos, GetForegroundWindow, SetForegroundWindow};
use windows::Win32::Foundation::POINT;

/// Ngữ cảnh vùng chọn tại thời điểm bắt được (dùng để kiểm tra lại ở P3).
#[derive(Debug, Clone)]
pub struct SelectionContext {
    pub text: String,
    /// Some(true) sửa được, Some(false) chỉ-đọc, None không xác định.
    pub editable: Option<bool>,
    /// "uia" | "clipboard"
    pub source: &'static str,
    /// HWND cửa sổ tiền cảnh lúc bắt vùng chọn (0 nếu không rõ).
    pub hwnd: isize,
    /// Vị trí con trỏ chuột lúc bắt (để đặt nút nổi/popup gần vùng chọn).
    pub cursor: (i32, i32),
}

pub fn cursor_pos() -> (i32, i32) {
    unsafe {
        let mut p = POINT::default();
        if GetCursorPos(&mut p).is_ok() {
            (p.x, p.y)
        } else {
            (0, 0)
        }
    }
}

pub fn foreground_hwnd() -> isize {
    unsafe { GetForegroundWindow().0 as isize }
}

pub fn clipboard_sequence() -> u32 {
    unsafe { GetClipboardSequenceNumber() }
}

fn send_ctrl_key(vk: u16) {
    let mk = |code: VIRTUAL_KEY, up: bool| INPUT {
        r#type: INPUT_KEYBOARD,
        Anonymous: INPUT_0 {
            ki: KEYBDINPUT {
                wVk: code,
                wScan: 0,
                dwFlags: if up { KEYEVENTF_KEYUP } else { Default::default() },
                time: 0,
                dwExtraInfo: 0,
            },
        },
    };
    let inputs = [
        mk(VK_CONTROL, false),
        mk(VIRTUAL_KEY(vk), false),
        mk(VIRTUAL_KEY(vk), true),
        mk(VK_CONTROL, true),
    ];
    unsafe {
        SendInput(&inputs, std::mem::size_of::<INPUT>() as i32);
    }
}

/// Gửi Ctrl+C tới app đang tiền cảnh (fallback sao chép tường minh).
pub fn send_copy() {
    send_ctrl_key(0x43); // 'C'
}

/// Gửi Ctrl+V (chỉ gọi sau khi đã kiểm tra lại vùng chọn ở P3).
pub fn send_paste() {
    send_ctrl_key(0x56); // 'V'
}

pub fn focus_window(hwnd: isize) {
    if hwnd != 0 {
        unsafe {
            let _ = SetForegroundWindow(HWND(hwnd as *mut core::ffi::c_void));
        }
    }
}

/// Đọc vùng chọn của phần tử đang focus qua UI Automation TextPattern.
/// Trả None nếu app không lộ vùng chọn (khi đó caller dùng fallback clipboard).
pub fn capture_uia_selection() -> Option<SelectionContext> {
    unsafe {
        // COM theo thread gọi; bỏ qua lỗi nếu thread đã init kiểu khác.
        let _ = CoInitializeEx(None, COINIT_APARTMENTTHREADED);
        let automation: IUIAutomation =
            CoCreateInstance(&CUIAutomation, None, CLSCTX_INPROC_SERVER).ok()?;
        let element = automation.GetFocusedElement().ok()?;
        let pattern_unknown = element.GetCurrentPattern(UIA_TextPatternId).ok()?;
        let text_pattern: IUIAutomationTextPattern = pattern_unknown.cast().ok()?;
        let ranges = text_pattern.GetSelection().ok()?;
        if ranges.Length().ok()? < 1 {
            return None;
        }
        let range = ranges.GetElement(0).ok()?;
        let text = range.GetText(-1).ok()?.to_string();
        if text.trim().is_empty() {
            return None;
        }

        // Xác định sửa được / chỉ-đọc: ưu tiên thuộc tính IsReadOnly của range,
        // sau đó ValuePattern của phần tử. Không rõ -> None (coi như chỉ-đọc).
        let mut editable: Option<bool> = None;
        if let Ok(variant) = range.GetAttributeValue(UIA_IsReadOnlyAttributeId) {
            let inner = unsafe { &variant.as_raw().Anonymous.Anonymous };
            // VT_BOOL = 11
            if inner.vt == 11 {
                editable = Some(inner.Anonymous.boolVal == 0);
            }
        }
        if editable.is_none() {
            if let Ok(value_unknown) = element.GetCurrentPattern(UIA_ValuePatternId) {
                if let Ok(value_pattern) = value_unknown.cast::<IUIAutomationValuePattern>() {
                    if let Ok(read_only) = value_pattern.CurrentIsReadOnly() {
                        editable = Some(!read_only.as_bool());
                    }
                }
            }
        }

        let hwnd = element
            .CurrentNativeWindowHandle()
            .map(|h| h.0 as isize)
            .unwrap_or(0);
        Some(SelectionContext {
            text,
            editable,
            source: "uia",
            hwnd: if hwnd != 0 { hwnd } else { foreground_hwnd() },
            cursor: cursor_pos(),
        })
    }
}

/// Kiểm tra lại trước khi thay thế (P3): cùng cửa sổ tiền cảnh, vùng chọn
/// hiện tại vẫn đúng nội dung cũ và vẫn sửa được. Bất kỳ điểm nào lệch -> false.
pub fn revalidate(ctx: &SelectionContext) -> bool {
    if ctx.editable != Some(true) {
        return false;
    }
    if ctx.hwnd != 0 && foreground_hwnd() != ctx.hwnd {
        return false;
    }
    match capture_uia_selection() {
        Some(now) => now.text == ctx.text && now.editable == Some(true),
        None => false,
    }
}

/// Theo dõi chuột toàn cục để hiện nút nổi cạnh vùng chọn (P3).
/// Callback chỉ ghi nhận vị trí/thời gian và gọi `on_selection_gesture`
/// trong thread riêng — không chặn hook chuột của hệ thống.
pub mod mouse_hook {
    use std::sync::atomic::{AtomicI32, AtomicU64, Ordering};
    use std::sync::OnceLock;
    use windows::Win32::Foundation::{HINSTANCE, LPARAM, LRESULT, WPARAM};
    use windows::Win32::UI::WindowsAndMessaging::{
        CallNextHookEx, DispatchMessageW, GetMessageW, SetWindowsHookExW, TranslateMessage,
        HHOOK, MSLLHOOKSTRUCT, WH_MOUSE_LL, WM_LBUTTONDOWN, WM_LBUTTONUP,
    };

    static CALLBACK: OnceLock<Box<dyn Fn(i32, i32) + Send + Sync>> = OnceLock::new();
    static DOWN_X: AtomicI32 = AtomicI32::new(0);
    static DOWN_Y: AtomicI32 = AtomicI32::new(0);
    static DOWN_MS: AtomicU64 = AtomicU64::new(0);
    static LAST_UP_MS: AtomicU64 = AtomicU64::new(0);

    fn now_ms() -> u64 {
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_millis() as u64)
            .unwrap_or(0)
    }

    unsafe extern "system" fn hook_proc(code: i32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
        if code >= 0 {
            let info = &*(lparam.0 as *const MSLLHOOKSTRUCT);
            let (x, y) = (info.pt.x, info.pt.y);
            match wparam.0 as u32 {
                WM_LBUTTONDOWN => {
                    DOWN_X.store(x, Ordering::Relaxed);
                    DOWN_Y.store(y, Ordering::Relaxed);
                    DOWN_MS.store(now_ms(), Ordering::Relaxed);
                }
                WM_LBUTTONUP => {
                    let dx = x - DOWN_X.load(Ordering::Relaxed);
                    let dy = y - DOWN_Y.load(Ordering::Relaxed);
                    let dragged = dx * dx + dy * dy > 64; // kéo > 8px
                    let now = now_ms();
                    let double_click = now - LAST_UP_MS.load(Ordering::Relaxed) < 400
                        && now - DOWN_MS.load(Ordering::Relaxed) < 400;
                    LAST_UP_MS.store(now, Ordering::Relaxed);
                    if dragged || double_click {
                        if let Some(cb) = CALLBACK.get() {
                            cb(x, y);
                        }
                    }
                }
                _ => {}
            }
        }
        CallNextHookEx(HHOOK::default(), code, wparam, lparam)
    }

    /// Cài hook chuột trong thread riêng có vòng lặp message (bắt buộc với
    /// WH_MOUSE_LL). Chỉ gọi một lần lúc khởi động app.
    pub fn start<F>(on_selection_gesture: F)
    where
        F: Fn(i32, i32) + Send + Sync + 'static,
    {
        let _ = CALLBACK.set(Box::new(on_selection_gesture));
        std::thread::spawn(|| unsafe {
            let hook = SetWindowsHookExW(WH_MOUSE_LL, Some(hook_proc), HINSTANCE::default(), 0);
            if hook.is_err() {
                eprintln!("Không cài được hook chuột cho nút nổi dịch.");
                return;
            }
            let mut msg = windows::Win32::UI::WindowsAndMessaging::MSG::default();
            while GetMessageW(&mut msg, None, 0, 0).as_bool() {
                let _ = TranslateMessage(&msg);
                DispatchMessageW(&msg);
            }
        });
    }
}
