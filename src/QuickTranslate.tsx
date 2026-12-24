import { useCallback, useEffect, useRef, useState } from "react";
import { Copy, Languages, Replace, Star, Volume2, X } from "lucide-react";
import {
  desktopApi,
  translateApi,
  type QuickPayload,
  type TranslateLang,
  type TranslateResult,
} from "./api";

const LOCALES: Record<string, string> = {
  vi: "vi-VN",
  "en-GB": "en-GB",
  "en-US": "en-US",
  zh: "zh-CN",
  ja: "ja-JP",
  ko: "ko-KR",
};

/** Popup dịch nhanh (P2/P3): hiện khi bấm phím tắt toàn cục trên PC. */
export default function QuickTranslate() {
  const [payload, setPayload] = useState<QuickPayload | null>(null);
  const [input, setInput] = useState("");
  const [result, setResult] = useState<TranslateResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const runId = useRef(0);

  const doTranslate = useCallback(async (text: string, target: string) => {
    if (!text.trim()) return;
    const id = ++runId.current;
    setBusy(true);
    setMessage("");
    try {
      const r = await translateApi.translate(text, "auto", target);
      if (runId.current === id) setResult(r);
    } catch (e) {
      if (runId.current === id) setMessage(String(e));
    } finally {
      if (runId.current === id) setBusy(false);
    }
  }, []);

  const applyPayload = useCallback(
    (p: QuickPayload) => {
      setPayload(p);
      setInput(p.text);
      setResult(null);
      setMessage(p.notice ?? "");
      if (p.text.trim()) void doTranslate(p.text, p.target);
    },
    [doTranslate],
  );

  useEffect(() => {
    document.documentElement.classList.toggle(
      "dark",
      window.matchMedia?.("(prefers-color-scheme: dark)").matches ?? false,
    );
    desktopApi
      .getPendingQuick()
      .then((p) => {
        if (p) applyPayload(p);
      })
      .catch(() => {});
    let unlisten: (() => void) | undefined;
    import("@tauri-apps/api/event")
      .then(({ listen }) =>
        listen<QuickPayload>("quick-translate", (event) => applyPayload(event.payload)),
      )
      .then((fn) => {
        unlisten = fn;
      })
      .catch(() => {});
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") void desktopApi.closeQuick();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      unlisten?.();
      window.removeEventListener("keydown", onKey);
    };
  }, [applyPayload]);

  const target = (payload?.target ?? "vi") as TranslateLang;
  const canReplace = payload?.mode === "replace" && payload?.editable === true && !!result;

  const speak = () => {
    if (!result || !("speechSynthesis" in window)) return;
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(result.translated);
    utter.lang = LOCALES[target] ?? "vi-VN";
    window.speechSynthesis.speak(utter);
  };

  return (
    <div className="flex h-screen flex-col bg-stone-50 p-4 text-stone-900 dark:bg-stone-950 dark:text-stone-100">
      <div className="mb-3 flex items-center gap-2" data-tauri-drag-region>
        <Languages className="h-5 w-5 text-emerald-600" />
        <h1 className="flex-1 text-base font-semibold" data-tauri-drag-region>
          {payload?.mode === "replace" ? "Dịch thay thế" : "Dịch để đọc"}
        </h1>
        {result && (
          <span
            className={`rounded-full px-2 py-0.5 text-xs font-medium ${
              result.origin === "offline"
                ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-900 dark:text-emerald-200"
                : "bg-sky-100 text-sky-800 dark:bg-sky-900 dark:text-sky-200"
            }`}
          >
            {result.origin === "offline" ? "Offline" : "Online"} · {result.providerLabel}
          </span>
        )}
        <button
          className="rounded-lg p-1.5 hover:bg-stone-200 dark:hover:bg-stone-800"
          onClick={() => void desktopApi.closeQuick()}
          title="Đóng (Esc)"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      <textarea
        className="min-h-24 w-full resize-none rounded-xl border border-stone-300 bg-white p-3 text-sm outline-none focus:border-emerald-500 dark:border-stone-700 dark:bg-stone-900"
        value={input}
        onChange={(e) => setInput(e.target.value)}
        placeholder="Dán hoặc nhập văn bản cần dịch…"
      />
      <div className="mt-2 flex gap-2">
        <button
          className="flex-1 rounded-xl bg-emerald-600 px-3 py-2 text-sm font-medium text-white disabled:opacity-50"
          disabled={busy || !input.trim()}
          onClick={() => void doTranslate(input, target)}
        >
          {busy ? "Đang dịch…" : "Dịch"}
        </button>
        {payload?.mode === "replace" && (
          <button
            className="flex items-center gap-1 rounded-xl bg-orange-600 px-3 py-2 text-sm font-medium text-white disabled:opacity-50"
            disabled={!canReplace || busy}
            title={
              payload.editable === true
                ? "Thay đoạn đang chọn bằng bản dịch (kiểm tra lại trước khi thay)"
                : "Ô chỉ-đọc hoặc chưa xác định được ô sửa được — không thay thế"
            }
            onClick={async () => {
              if (!result) return;
              setBusy(true);
              try {
                setMessage(await desktopApi.replaceSelection(result.translated));
              } catch (e) {
                setMessage(String(e));
              } finally {
                setBusy(false);
              }
            }}
          >
            <Replace className="h-4 w-4" /> Thay thế
          </button>
        )}
      </div>

      {message && (
        <p className="mt-2 rounded-xl bg-amber-50 p-2 text-xs text-amber-900 dark:bg-amber-950 dark:text-amber-200">
          {message}
        </p>
      )}

      <div className="mt-3 flex-1 overflow-auto rounded-xl border border-stone-200 bg-white p-3 dark:border-stone-800 dark:bg-stone-900">
        {result ? (
          <p className="whitespace-pre-wrap text-base leading-relaxed">{result.translated}</p>
        ) : (
          <p className="text-sm text-stone-500">
            {busy ? "Đang dịch…" : "Bản dịch sẽ hiện ở đây."}
          </p>
        )}
      </div>

      <div className="mt-3 flex gap-2">
        <button
          className="flex items-center gap-1 rounded-xl border border-stone-300 px-3 py-2 text-sm disabled:opacity-50 dark:border-stone-700"
          disabled={!result}
          onClick={() => result && void navigator.clipboard.writeText(result.translated)}
        >
          <Copy className="h-4 w-4" /> Sao chép
        </button>
        <button
          className="flex items-center gap-1 rounded-xl border border-stone-300 px-3 py-2 text-sm disabled:opacity-50 dark:border-stone-700"
          disabled={!result}
          onClick={speak}
        >
          <Volume2 className="h-4 w-4" /> Đọc
        </button>
        <button
          className="flex items-center gap-1 rounded-xl border border-stone-300 px-3 py-2 text-sm disabled:opacity-50 dark:border-stone-700"
          disabled={!result}
          onClick={async () => {
            if (!result) return;
            try {
              await translateApi.saveWordbook(
                input,
                result.translated,
                result.sourceLang,
                result.targetLang,
                result.origin,
              );
              setMessage("Đã lưu vào sổ từ.");
            } catch (e) {
              setMessage(String(e));
            }
          }}
        >
          <Star className="h-4 w-4" /> Lưu sổ từ
        </button>
      </div>
    </div>
  );
}
