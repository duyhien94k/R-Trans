// Quyền riêng tư & chế độ chỉ-offline.
//
// Khóa "chỉ offline" là khóa chặn toàn cục: khi bật, app không gửi văn bản
// đi dịch online, không đọc TTS online và không dùng nhận diện giọng nói
// của trình duyệt (thường xử lý trên máy chủ của hãng trình duyệt), bất kể
// nhà cung cấp dịch đang chọn là gì. Tải gói dữ liệu/giọng do người dùng
// chủ động bấm vẫn hoạt động bình thường.
//
// Cờ lưu ở localStorage để lớp TTS/nhận diện giọng đọc đồng bộ được, đồng
// thời đồng bộ sang settings của lõi Rust (khóa "offline_only") để phía
// Rust cũng chặn dịch online kể cả khi giao diện bị bỏ qua.

export type TranslateProviderLike = "auto" | "offline" | "google" | "openai";

const OFFLINE_ONLY_KEY = "td-offline-only";
const SAVE_HISTORY_KEY = "td-save-translate-history";

function readFlag(key: string, fallback: boolean): boolean {
  try {
    const v = localStorage.getItem(key);
    if (v === null) return fallback;
    return v === "1";
  } catch {
    return fallback;
  }
}

function writeFlag(key: string, value: boolean): void {
  try {
    localStorage.setItem(key, value ? "1" : "0");
  } catch {
    /* bỏ qua: chế độ riêng tư của trình duyệt có thể chặn localStorage */
  }
}

export function isOfflineOnly(): boolean {
  return readFlag(OFFLINE_ONLY_KEY, false);
}

export async function setOfflineOnly(value: boolean): Promise<void> {
  writeFlag(OFFLINE_ONLY_KEY, value);
  // Đồng bộ sang lõi Rust để translate_text/test_connection cũng bị chặn.
  if (typeof window !== "undefined" && "__TAURI_INTERNALS__" in window) {
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      await invoke("set_setting", { key: "offline_only", value: value ? "1" : "0" });
    } catch {
      /* cờ localStorage vẫn chặn ở phía giao diện/TTS */
    }
  }
}

/** Mặc định có lưu lịch sử dịch (như trước); người dùng tắt được. */
export function shouldSaveTranslateHistory(): boolean {
  return readFlag(SAVE_HISTORY_KEY, true);
}

export function setSaveTranslateHistory(value: boolean): void {
  writeFlag(SAVE_HISTORY_KEY, value);
}

/** Nhà cung cấp thực tế sẽ dùng sau khi áp khóa chỉ-offline. */
export function effectiveProvider(
  provider: TranslateProviderLike,
  offlineOnly: boolean,
): TranslateProviderLike {
  return offlineOnly ? "offline" : provider;
}

/**
 * Câu thông báo hiển thị TRƯỚC khi dịch, cho người dùng biết văn bản có
 * rời khỏi máy hay không và gửi tới đâu.
 */
export function providerNotice(
  provider: TranslateProviderLike,
  offlineOnly: boolean,
  model?: string,
): string {
  const effective = effectiveProvider(provider, offlineOnly);
  switch (effective) {
    case "offline":
      return offlineOnly
        ? "Đang bật Chỉ offline: văn bản không rời khỏi máy; chỉ dịch khi khớp từ điển đã tải."
        : "Chỉ offline: văn bản không rời khỏi máy; chỉ dịch khi khớp từ điển đã tải.";
    case "google":
      return "Văn bản sẽ được gửi tới Google Dịch (online); nếu Google lỗi/429 sẽ tự gửi sang MyMemory.";
    case "openai":
      return `Văn bản sẽ được gửi tới API OpenAI-compatible bạn đã cấu hình${model ? ` (model ${model})` : ""}.`;
    case "auto":
    default:
      return "Tự động: thử từ điển offline trước; nếu không khớp, văn bản sẽ được gửi tới Google Dịch (dự phòng MyMemory).";
  }
}
