// Nhận diện giọng nói qua Web Speech API (trình duyệt/PWA, một số WebView).
// Máy không hỗ trợ thì giao diện ẩn nút mic — không hiện nút chết.
// Lưu ý riêng tư: nhiều trình duyệt gửi audio lên máy chủ của hãng để nhận
// diện, nên khóa Chỉ offline sẽ chặn tính năng này.

import { isOfflineOnly } from "./privacy";

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function recognitionCtor(): SpeechRecognitionCtor | null {
  const w = window as unknown as Record<string, unknown>;
  return (w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null) as SpeechRecognitionCtor | null;
}

export function speechRecognitionAvailable(): boolean {
  return recognitionCtor() !== null;
}

export function listenOnce(
  locale: string,
  onText: (text: string) => void,
  onError: (msg: string) => void,
  onEnd: () => void,
): void {
  if (isOfflineOnly()) {
    onError(
      "Đang bật Chỉ offline: nhận diện giọng nói của trình duyệt thường gửi audio lên máy chủ nên đã bị chặn. Tắt Chỉ offline trong Cài đặt nếu muốn dùng micro.",
    );
    onEnd();
    return;
  }
  const Ctor = recognitionCtor();
  if (!Ctor) {
    onError("Máy/trình duyệt này chưa hỗ trợ nhận diện giọng nói.");
    onEnd();
    return;
  }
  const rec = new Ctor();
  rec.lang = locale;
  rec.interimResults = false;
  rec.maxAlternatives = 1;
  rec.onresult = (event) => {
    const text = event.results[0]?.[0]?.transcript?.trim();
    if (text) onText(text);
  };
  rec.onerror = (event) => {
    onError(
      event.error === "not-allowed"
        ? "Chưa cấp quyền micro. Hãy cấp quyền micro cho app/trang rồi thử lại."
        : "Không nghe rõ, thử nói lại gần micro hơn.",
    );
  };
  rec.onend = onEnd;
  try {
    rec.start();
  } catch {
    onError("Không mở được micro.");
    onEnd();
  }
}
