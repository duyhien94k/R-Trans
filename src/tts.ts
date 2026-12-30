// Đọc phát âm (TTS) đúng ngôn ngữ của văn bản.
//
// Nguyên tắc: KHÔNG bao giờ đọc bằng giọng của ngôn ngữ khác (vd đọc tiếng
// Việt bằng giọng Anh/Trung) và không im lặng khi máy thiếu giọng.
// Thứ tự: giọng máy đúng ngôn ngữ → đọc online đúng ngôn ngữ (Google
// Translate TTS, cần mạng) → báo rõ thiếu giọng + đường cài.
//
// Android: WebView của Tauri thường không có speechSynthesis nên
// MainActivity gắn cầu nối native `AndroidTts` (TextToSpeech). Cầu nối tự
// kiểm tra engine có Voice thật cho ngôn ngữ yêu cầu không; thiếu thì trả
// mã "MISSING_VOICE" để lớp này đọc online thay thế.
// PC/trình duyệt/PWA: speechSynthesis, chỉ dùng khi có voice đúng ngôn ngữ.
//
// Khóa Chỉ offline (privacy.ts): không bao giờ đọc online; thiếu giọng
// offline/hệ thống thì báo rõ thay vì gửi văn bản lên Google TTS.

import { isOfflineOnly } from "./privacy";

interface AndroidTtsBridge {
  /** "" nếu đọc được, "MISSING_VOICE" nếu máy thiếu giọng, còn lại là lỗi. */
  speak(text: string, locale: string): string;
  stop(): void;
}

declare global {
  interface Window {
    AndroidTts?: AndroidTtsBridge;
    __rtransTtsMissing?: (payload: { text: string; locale: string }) => void;
  }
}

const LANG_NAMES: Record<string, string> = {
  vi: "tiếng Việt",
  en: "tiếng Anh",
  zh: "tiếng Trung",
  ja: "tiếng Nhật",
  ko: "tiếng Hàn",
};

function langName(locale: string): string {
  return LANG_NAMES[locale.slice(0, 2).toLowerCase()] ?? locale;
}

/** Chia văn bản thành đoạn ≤180 ký tự cho Google Translate TTS. */
export function chunkForOnlineTts(text: string, max = 180): string[] {
  const chunks: string[] = [];
  let rest = text.trim();
  while (rest.length > max) {
    let cut = rest.lastIndexOf(" ", max);
    if (cut < max / 2) cut = max;
    chunks.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  if (rest) chunks.push(rest);
  return chunks;
}

let onlineAudio: HTMLAudioElement | null = null;
let onlineToken = 0;

function stopOnline() {
  onlineToken += 1;
  if (onlineAudio) {
    onlineAudio.pause();
    onlineAudio = null;
  }
}

/** Đọc online bằng Google Translate TTS đúng ngôn ngữ. */
function speakOnline(
  text: string,
  locale: string,
  onError?: (message: string) => void,
): void {
  if (isOfflineOnly()) {
    onError?.(
      `Đang bật Chỉ offline và máy chưa có giọng ${langName(locale)} offline/hệ thống nên không đọc được. ` +
        "Hãy cài gói giọng offline trong Cá nhân/Cài đặt, hoặc tắt Chỉ offline để đọc online.",
    );
    return;
  }
  stopOnline();
  const token = onlineToken;
  const tl = locale.slice(0, 2).toLowerCase();
  const chunks = chunkForOnlineTts(text);
  onError?.(
    `Máy chưa có giọng ${langName(locale)}, đang đọc online bằng giọng ${langName(locale)}.`,
  );
  const playAt = (index: number) => {
    if (token !== onlineToken || index >= chunks.length) return;
    const url =
      "https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob" +
      `&tl=${encodeURIComponent(tl)}&q=${encodeURIComponent(chunks[index])}`;
    const audio = new Audio(url);
    onlineAudio = audio;
    audio.onended = () => playAt(index + 1);
    audio.onerror = () => {
      if (token !== onlineToken) return;
      onError?.(
        `Không đọc online được giọng ${langName(locale)} (có thể do mạng). ` +
          "Hãy cài dữ liệu giọng trong Cài đặt hệ thống → Hỗ trợ tiếp cận → " +
          "Đầu ra chuyển văn bản thành giọng nói, rồi thử lại.",
      );
    };
    audio.play().catch(() => audio.onerror?.(new Event("error")));
  };
  playAt(0);
}

let lastOnError: ((message: string) => void) | undefined;

// Câu đọc xếp hàng lúc TextToSpeech đang khởi tạo mà máy thiếu giọng:
// cầu nối Android gọi ngược vào đây để đọc online đúng ngôn ngữ.
if (typeof window !== "undefined") {
  window.__rtransTtsMissing = ({ text, locale }) =>
    speakOnline(text, locale, lastOnError);
}

export function speakText(
  text: string,
  locale: string,
  onError?: (message: string) => void,
): void {
  const trimmed = text.trim();
  if (!trimmed) return;
  lastOnError = onError;
  stopOnline();

  // 1) Gói giọng offline đã cài (app Android/PC) — đọc không cần mạng.
  if ("__TAURI_INTERNALS__" in window) {
    const token = onlineToken;
    void (async () => {
      try {
        const { voiceApi } = await import("./api");
        const wavBase64 = await voiceApi.synthesize(trimmed, locale);
        if (token !== onlineToken) return;
        const audio = new Audio(`data:audio/wav;base64,${wavBase64}`);
        onlineAudio?.pause();
        onlineAudio = audio;
        onError?.(`Đọc offline bằng gói giọng ${langName(locale)} đã cài.`);
        await audio.play();
      } catch (e) {
        if (token !== onlineToken) return;
        const message = e instanceof Error ? e.message : String(e);
        if (message.includes("NO_VOICE_ENGINE")) {
          onError?.(
            "Đã có gói giọng nhưng chưa tải bộ máy đọc giọng offline. Vào Cá nhân → Gói giọng nói offline để tải bộ máy (một lần), tạm thời đọc bằng giọng máy/online.",
          );
          speakWithSystemOrOnline(trimmed, locale, onError);
        } else if (message.includes("NO_VOICE_PACK")) {
          speakWithSystemOrOnline(trimmed, locale, onError);
        } else {
          onError?.(`Gói giọng offline lỗi: ${message}`);
          speakWithSystemOrOnline(trimmed, locale, onError);
        }
      }
    })();
    return;
  }
  speakWithSystemOrOnline(trimmed, locale, onError);
}

function speakWithSystemOrOnline(
  trimmed: string,
  locale: string,
  onError?: (message: string) => void,
): void {

  const bridge = window.AndroidTts;
  if (bridge) {
    try {
      const error = bridge.speak(trimmed, locale);
      if (error === "MISSING_VOICE") {
        speakOnline(trimmed, locale, onError);
      } else if (error) {
        onError?.(error);
      }
      return;
    } catch {
      // Cầu nối lỗi bất ngờ: rơi xuống speechSynthesis/online bên dưới.
    }
  }

  if ("speechSynthesis" in window) {
    const voices = window.speechSynthesis.getVoices();
    const lang = locale.slice(0, 2).toLowerCase();
    const voice =
      voices.find((v) => v.lang.toLowerCase() === locale.toLowerCase()) ??
      voices.find((v) => v.lang.toLowerCase().startsWith(lang));
    if (voice) {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(trimmed);
      utter.lang = locale;
      utter.voice = voice;
      utter.onerror = () => speakOnline(trimmed, locale, onError);
      window.speechSynthesis.speak(utter);
      return;
    }
    // Không có voice đúng ngôn ngữ: đọc online, không dùng giọng mặc định.
    speakOnline(trimmed, locale, onError);
    return;
  }

  speakOnline(trimmed, locale, onError);
}
