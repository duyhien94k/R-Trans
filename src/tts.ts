// Đọc phát âm (TTS).
//
// Android: WebView của Tauri thường không có speechSynthesis nên nút loa
// bấm không ra tiếng. MainActivity gắn cầu nối native `AndroidTts`
// (android.speech.tts.TextToSpeech) vào WebView — ưu tiên dùng cầu nối này.
// PC/trình duyệt: dùng speechSynthesis như cũ.

interface AndroidTtsBridge {
  /** Trả "" nếu đọc được, hoặc thông báo lỗi tiếng Việt. */
  speak(text: string, locale: string): string;
  stop(): void;
}

declare global {
  interface Window {
    AndroidTts?: AndroidTtsBridge;
  }
}

export function speakText(
  text: string,
  locale: string,
  onError?: (message: string) => void,
): void {
  const trimmed = text.trim();
  if (!trimmed) return;

  const bridge = window.AndroidTts;
  if (bridge) {
    try {
      const error = bridge.speak(trimmed, locale);
      if (error) onError?.(error);
      return;
    } catch {
      // Cầu nối lỗi bất ngờ: rơi xuống speechSynthesis bên dưới.
    }
  }

  if (!("speechSynthesis" in window)) {
    onError?.(
      "Thiết bị này không hỗ trợ đọc phát âm. Trên Android, hãy cài dữ liệu giọng đọc trong Cài đặt hệ thống rồi mở lại app.",
    );
    return;
  }
  window.speechSynthesis.cancel();
  const utter = new SpeechSynthesisUtterance(trimmed);
  utter.lang = locale;
  const voices = window.speechSynthesis.getVoices();
  const voice =
    voices.find((v) => v.lang.toLowerCase() === locale.toLowerCase()) ??
    voices.find((v) =>
      v.lang.toLowerCase().startsWith(locale.slice(0, 2).toLowerCase()),
    );
  if (voice) utter.voice = voice;
  utter.onerror = () =>
    onError?.(
      `Không đọc được bằng giọng ${locale}. Máy có thể chưa có dữ liệu giọng cho ngôn ngữ này.`,
    );
  window.speechSynthesis.speak(utter);
}
