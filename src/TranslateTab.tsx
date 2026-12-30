import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowLeftRight,
  ClipboardPaste,
  Copy,
  Languages,
  Mic,
  Settings2,
  Share2,
  Star,
  Trash2,
  Volume2,
  X,
} from "lucide-react";
import {
  desktopApi,
  detectLanguage,
  isAndroid,
  translateApi,
  type DesktopSettings,
  type TranslateConfig,
  type TranslateLang,
  type TranslateProvider,
  type TranslateResult,
  type WordbookItem,
} from "./api";
import { PHRASE_TOPICS } from "./phrasebook";
import {
  isOfflineOnly,
  providerNotice,
  setOfflineOnly,
  setSaveTranslateHistory,
  shouldSaveTranslateHistory,
} from "./privacy";
import { listenOnce, speechRecognitionAvailable } from "./speech";
import { speakText } from "./tts";

export const TRANSLATE_LANGS: { code: TranslateLang; label: string; flag: string; locale: string }[] = [
  { code: "vi", label: "Tiếng Việt", flag: "🇻🇳", locale: "vi-VN" },
  { code: "en-GB", label: "Anh-Anh", flag: "🇬🇧", locale: "en-GB" },
  { code: "en-US", label: "Anh-Mỹ", flag: "🇺🇸", locale: "en-US" },
  { code: "zh", label: "Trung", flag: "🇨🇳", locale: "zh-CN" },
  { code: "ja", label: "Nhật", flag: "🇯🇵", locale: "ja-JP" },
  { code: "ko", label: "Hàn", flag: "🇰🇷", locale: "ko-KR" },
];

const PRESETS: { name: string; baseUrl: string; model: string }[] = [
  { name: "OpenAI", baseUrl: "https://api.openai.com/v1", model: "gpt-4o-mini" },
  { name: "Gemini", baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai", model: "gemini-2.0-flash" },
  { name: "DeepSeek", baseUrl: "https://api.deepseek.com/v1", model: "deepseek-chat" },
  { name: "OpenRouter", baseUrl: "https://openrouter.ai/api/v1", model: "openai/gpt-4o-mini" },
  { name: "Groq", baseUrl: "https://api.groq.com/openai/v1", model: "llama-3.3-70b-versatile" },
  { name: "Ollama (máy này)", baseUrl: "http://localhost:11434/v1", model: "llama3.1" },
  { name: "LM Studio (máy này)", baseUrl: "http://localhost:1234/v1", model: "local-model" },
  { name: "Tùy chỉnh", baseUrl: "", model: "" },
];

const MAX_CHARS = 5000;
const HISTORY_KEY = "td-translate-history";

interface TranslateHistoryItem {
  input: string;
  translated: string;
  sourceLang: string;
  targetLang: string;
  origin?: "offline" | "online";
  at: number;
}

function loadHistory(): TranslateHistoryItem[] {
  try {
    return JSON.parse(localStorage.getItem(HISTORY_KEY) ?? "[]") as TranslateHistoryItem[];
  } catch {
    return [];
  }
}

function speakLang(text: string, lang: string, onError: (msg: string) => void) {
  speakText(text, TRANSLATE_LANGS.find((l) => l.code === lang)?.locale ?? "vi-VN", onError);
}

const selectClass =
  "min-w-0 flex-1 rounded-xl border border-slate-300 bg-white px-2 py-2 text-sm outline-none focus:border-blue-600 dark:border-slate-700 dark:bg-slate-900";
const inputClass =
  "w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-blue-600 dark:border-slate-700 dark:bg-slate-950";
const cardClass =
  "rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-[#111a33]";

export default function TranslateTab({
  flash,
  initialText,
  initialNonce,
  onOpenSettings,
  phraseNonce,
}: {
  flash: (msg: string) => void;
  initialText?: string;
  initialNonce?: number;
  onOpenSettings: () => void;
  phraseNonce?: number;
}) {
  const [source, setSource] = useState<string>("auto");
  const [target, setTarget] = useState<TranslateLang>("vi");
  const [input, setInput] = useState("");
  const [result, setResult] = useState<TranslateResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [listening, setListening] = useState(false);
  const [config, setConfig] = useState<TranslateConfig | null>(null);
  const [history, setHistory] = useState<TranslateHistoryItem[]>(loadHistory);
  const [topic, setTopic] = useState(PHRASE_TOPICS[0].id);
  const phraseRef = useRef<HTMLElement>(null);
  const micAvailable = speechRecognitionAvailable();

  useEffect(() => {
    translateApi.getConfig().then(setConfig).catch(() => {});
  }, []);

  useEffect(() => {
    if (initialText && initialNonce) {
      setInput(initialText);
      setResult(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialNonce]);

  useEffect(() => {
    if (phraseNonce) phraseRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [phraseNonce]);

  const detected = input.trim() ? detectLanguage(input) : null;

  const doTranslate = useCallback(
    async (text: string, src: string, tgt: TranslateLang) => {
      if (!text.trim()) return;
      setBusy(true);
      try {
        const r = await translateApi.translate(text.slice(0, MAX_CHARS), src, tgt);
        setResult(r);
        if (!shouldSaveTranslateHistory()) return;
        const item: TranslateHistoryItem = {
          input: text.trim(),
          translated: r.translated,
          sourceLang: r.sourceLang,
          targetLang: r.targetLang,
          origin: r.origin,
          at: Date.now(),
        };
        setHistory((prev) => {
          const next = [
            item,
            ...prev.filter((h) => !(h.input === item.input && h.targetLang === item.targetLang)),
          ].slice(0, 30);
          try {
            localStorage.setItem(HISTORY_KEY, JSON.stringify(next));
          } catch {
            /* bỏ qua */
          }
          return next;
        });
      } catch (e) {
        flash(String(e));
      } finally {
        setBusy(false);
      }
    },
    [flash],
  );

  const swap = () => {
    const currentSource = source === "auto" ? (detected ?? "vi") : source;
    setSource(target);
    setTarget(currentSource as TranslateLang);
    if (result) {
      setInput(result.translated);
      setResult(null);
    }
  };

  const paste = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text) setInput(text.slice(0, MAX_CHARS));
    } catch {
      flash("Không đọc được clipboard — dán bằng Ctrl+V vào ô nhập.");
    }
  };

  const listen = () => {
    const locale =
      TRANSLATE_LANGS.find((l) => l.code === (source === "auto" ? detected ?? "vi" : source))
        ?.locale ?? "vi-VN";
    setListening(true);
    listenOnce(
      locale,
      (text) => setInput((prev) => (prev ? `${prev} ${text}` : text).slice(0, MAX_CHARS)),
      flash,
      () => setListening(false),
    );
  };

  const shareResult = async () => {
    if (!result) return;
    const text = `${input.trim()}\n→ ${result.translated}`;
    if (navigator.share) {
      await navigator.share({ title: "R-Trans", text }).catch(() => {});
    } else {
      await navigator.clipboard.writeText(text).catch(() => {});
      flash("Đã sao chép để chia sẻ.");
    }
  };

  const activeTopic = PHRASE_TOPICS.find((t) => t.id === topic) ?? PHRASE_TOPICS[0];

  return (
    <main className="space-y-3">
      <section className={cardClass}>
        <div className="flex items-center gap-2">
          <h2 className="flex-1 text-lg font-bold">Dịch thuật</h2>
          <button
            className="flex shrink-0 items-center gap-1.5 rounded-lg bg-slate-100 px-3 py-2 text-sm font-medium hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700"
            onClick={onOpenSettings}
          >
            <Settings2 size={16} /> Cài đặt
          </button>
        </div>
        <div className="mt-3 flex items-center gap-2">
          <select
            className={selectClass}
            value={source}
            onChange={(e) => setSource(e.target.value)}
            aria-label="Ngôn ngữ nguồn"
          >
            <option value="auto">
              Tự nhận diện{detected ? ` (${TRANSLATE_LANGS.find((l) => l.code === detected)?.label})` : ""}
            </option>
            {TRANSLATE_LANGS.map((l) => (
              <option key={l.code} value={l.code}>
                {l.flag} {l.label}
              </option>
            ))}
          </select>
          <button
            className="shrink-0 rounded-full bg-blue-700 p-2 text-white hover:bg-blue-800"
            onClick={swap}
            aria-label="Đảo chiều dịch"
            title="Đảo chiều dịch"
          >
            <ArrowLeftRight size={17} />
          </button>
          <select
            className={selectClass}
            value={target}
            onChange={(e) => setTarget(e.target.value as TranslateLang)}
            aria-label="Ngôn ngữ đích"
          >
            {TRANSLATE_LANGS.map((l) => (
              <option key={l.code} value={l.code}>
                {l.flag} {l.label}
              </option>
            ))}
          </select>
        </div>

        <div className="relative mt-3">
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value.slice(0, MAX_CHARS))}
            rows={5}
            placeholder="Nhập hoặc dán văn bản cần dịch… Từ/cụm ngắn khớp từ điển sẽ dịch offline, còn lại dịch online theo nhà cung cấp đã chọn."
            className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 pb-9 text-base outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-100 dark:border-slate-700 dark:bg-slate-950 dark:focus:ring-blue-950"
          />
          <div className="absolute inset-x-2 bottom-2 flex items-center gap-1">
            {micAvailable && (
              <button
                className={`flex items-center gap-1 rounded-lg px-2 py-1 text-sm font-medium ${
                  listening ? "bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300" : "hover:bg-slate-100 dark:hover:bg-slate-800"
                }`}
                onClick={listen}
                disabled={listening}
              >
                <Mic size={16} /> {listening ? "Đang nghe…" : "Giọng nói"}
              </button>
            )}
            <button
              className="flex items-center gap-1 rounded-lg px-2 py-1 text-sm font-medium hover:bg-slate-100 dark:hover:bg-slate-800"
              onClick={paste}
            >
              <ClipboardPaste size={15} /> Dán
            </button>
            {input && (
              <button
                className="flex items-center gap-1 rounded-lg px-2 py-1 text-sm font-medium hover:bg-slate-100 dark:hover:bg-slate-800"
                onClick={() => {
                  setInput("");
                  setResult(null);
                }}
              >
                <X size={15} /> Xóa
              </button>
            )}
            <span className="flex-1" />
            <span className="text-xs text-slate-400">
              {input.length} / {MAX_CHARS}
            </span>
          </div>
        </div>

        <div className="mt-2 flex flex-wrap items-center gap-2">
          <button
            className="flex items-center gap-1.5 rounded-xl bg-blue-700 px-5 py-2 font-semibold text-white hover:bg-blue-800 disabled:opacity-50"
            onClick={() => doTranslate(input, source, target)}
            disabled={busy || !input.trim()}
          >
            <Languages size={16} />
            {busy ? "Đang dịch…" : "Dịch"}
          </button>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            Chế độ:{" "}
            {isOfflineOnly() || config?.provider === "offline"
              ? "Chỉ offline"
              : config?.provider === "google"
                ? "Google (online)"
                : config?.provider === "openai"
                  ? `OpenAI-compatible · ${config.model}`
                  : "Tự động (offline trước, thiếu thì Google)"}
          </span>
        </div>
        <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
          {providerNotice(config?.provider ?? "auto", isOfflineOnly(), config?.model)}
        </p>

        {result && (
          <div className="mt-3 rounded-xl bg-sky-50 p-3 dark:bg-slate-900">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
                  result.origin === "offline"
                    ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-900 dark:text-emerald-200"
                    : "bg-sky-100 text-sky-800 dark:bg-sky-900 dark:text-sky-200"
                }`}
              >
                {result.origin === "offline" ? "Offline" : "Online"}
              </span>
              <span className="min-w-0 truncate text-xs text-slate-500 dark:text-slate-400">
                {result.providerLabel} ·{" "}
                {TRANSLATE_LANGS.find((l) => l.code === result.sourceLang)?.label ?? result.sourceLang}
                {" → "}
                {TRANSLATE_LANGS.find((l) => l.code === result.targetLang)?.label ?? result.targetLang}
              </span>
            </div>
            <p className="mt-2 whitespace-pre-wrap text-base leading-relaxed">{result.translated}</p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              <button
                className="flex items-center gap-1 rounded-lg px-2 py-1.5 text-sm font-medium hover:bg-sky-100 dark:hover:bg-slate-800"
                onClick={() => speakLang(result.translated, result.targetLang, flash)}
              >
                <Volume2 size={15} /> Nghe
              </button>
              <button
                className="flex items-center gap-1 rounded-lg px-2 py-1.5 text-sm font-medium hover:bg-sky-100 dark:hover:bg-slate-800"
                onClick={async () => {
                  await navigator.clipboard.writeText(result.translated).catch(() => {});
                  flash("Đã sao chép bản dịch.");
                }}
              >
                <Copy size={15} /> Sao chép
              </button>
              <button
                className="flex items-center gap-1 rounded-lg px-2 py-1.5 text-sm font-medium hover:bg-sky-100 dark:hover:bg-slate-800"
                onClick={async () => {
                  await translateApi.saveWordbook(
                    input.trim(),
                    result.translated,
                    result.sourceLang,
                    result.targetLang,
                    result.origin,
                  );
                  flash("Đã lưu vào sổ từ.");
                }}
              >
                <Star size={15} /> Lưu sổ từ
              </button>
              <button
                className="flex items-center gap-1 rounded-lg px-2 py-1.5 text-sm font-medium hover:bg-sky-100 dark:hover:bg-slate-800"
                onClick={shareResult}
              >
                <Share2 size={15} /> Chia sẻ
              </button>
            </div>
          </div>
        )}
      </section>

      <section ref={phraseRef} className={cardClass}>
        <h3 className="font-bold">Sổ tay đàm thoại</h3>
        <div className="mt-2 flex gap-1.5 overflow-x-auto pb-1">
          {PHRASE_TOPICS.map((t) => (
            <button
              key={t.id}
              onClick={() => setTopic(t.id)}
              className={`shrink-0 rounded-full px-3 py-1.5 text-sm font-medium ${
                topic === t.id
                  ? "bg-blue-700 text-white"
                  : "bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
        <ul className="mt-2 divide-y divide-slate-100 dark:divide-slate-800">
          {activeTopic.phrases.map((phrase) => (
            <li key={phrase.vi} className="flex items-center gap-2 py-2.5">
              <button
                className="min-w-0 flex-1 text-left"
                onClick={() => {
                  setSource("vi");
                  setInput(phrase.vi);
                  const tgt = target === "vi" ? "en-US" : target;
                  if (target === "vi") setTarget("en-US");
                  void doTranslate(phrase.vi, "vi", tgt);
                }}
                title="Bấm để dịch câu này"
              >
                <span className="block font-medium">{phrase.vi}</span>
                <span className="block text-sm text-slate-500 dark:text-slate-400">{phrase.en}</span>
              </button>
              <button
                className="shrink-0 rounded-lg p-2 text-blue-700 hover:bg-blue-50 dark:text-sky-300 dark:hover:bg-slate-800"
                onClick={() => speakText(phrase.en, "en-US", flash)}
                aria-label="Nghe câu tiếng Anh"
                title="Nghe câu tiếng Anh"
              >
                <Volume2 size={17} />
              </button>
            </li>
          ))}
        </ul>
      </section>

      {history.length > 0 && (
        <section className={cardClass}>
          <div className="flex items-center gap-2">
            <h3 className="flex-1 font-bold">Lịch sử dịch</h3>
            <button
              className="flex items-center gap-1 rounded-lg px-2 py-1 text-sm font-medium text-red-600 hover:bg-red-50 dark:hover:bg-slate-800"
              onClick={() => {
                setHistory([]);
                localStorage.removeItem(HISTORY_KEY);
              }}
            >
              <Trash2 size={14} /> Xóa lịch sử
            </button>
          </div>
          <ul className="mt-2 divide-y divide-slate-100 dark:divide-slate-800">
            {history.slice(0, 10).map((h) => (
              <li key={h.at}>
                <button
                  className="w-full py-2.5 text-left"
                  onClick={() => {
                    setSource(h.sourceLang);
                    setTarget(h.targetLang as TranslateLang);
                    setInput(h.input);
                    setResult({
                      translated: h.translated,
                      sourceLang: h.sourceLang,
                      targetLang: h.targetLang,
                      origin: h.origin ?? "online",
                      providerLabel: "Lịch sử dịch",
                    });
                    window.scrollTo({ top: 0, behavior: "smooth" });
                  }}
                >
                  <span className="block truncate font-medium">{h.input}</span>
                  <span className="block truncate text-sm text-slate-500 dark:text-slate-400">
                    {h.translated}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </main>
  );
}

/** Cài đặt nhà cung cấp dịch + PC/Android — dùng ở Cá nhân (mobile) / Cài đặt (desktop). */
export function TranslateSettings({ flash }: { flash: (msg: string) => void }) {
  const [config, setConfig] = useState<TranslateConfig | null>(null);
  const [provider, setProvider] = useState<TranslateProvider>("google");
  const [baseUrl, setBaseUrl] = useState("");
  const [model, setModel] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [offlineOnly, setOfflineOnlyState] = useState(isOfflineOnly());
  const [saveHistory, setSaveHistoryState] = useState(shouldSaveTranslateHistory());
  const [desktop, setDesktop] = useState<DesktopSettings | null>(null);
  const [bubble, setBubble] = useState(false);
  const [wordbook, setWordbook] = useState<WordbookItem[]>([]);

  const refreshWordbook = useCallback(() => {
    translateApi.listWordbook().then(setWordbook).catch(() => {});
  }, []);

  useEffect(() => {
    translateApi
      .getConfig()
      .then((c) => {
        setConfig(c);
        setProvider(c.provider);
        setBaseUrl(c.baseUrl);
        setModel(c.model);
      })
      .catch((e) => flash(String(e)));
    desktopApi.getSettings().then(setDesktop).catch(() => {});
    desktopApi.getBubbleEnabled().then(setBubble).catch(() => {});
    refreshWordbook();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshWordbook]);

  const saveSettings = async () => {
    try {
      const saved = await translateApi.setConfig(
        provider,
        baseUrl.trim(),
        model.trim(),
        apiKey === "" ? null : apiKey,
      );
      setConfig(saved);
      setApiKey("");
      flash("Đã lưu cài đặt dịch.");
    } catch (e) {
      flash(String(e));
    }
  };

  return (
    <div className="space-y-3">
      <section className={cardClass}>
        <h3 className="font-bold">Cài đặt nhà cung cấp dịch</h3>
        <label className="mt-3 block text-xs font-semibold uppercase tracking-wide text-slate-500">
          Chế độ dịch
        </label>
        <select
          className={`${selectClass} mt-1 w-full`}
          value={provider}
          onChange={(e) => setProvider(e.target.value as TranslateProvider)}
        >
          <option value="auto">Tự động — offline trước, thiếu thì Google</option>
          <option value="offline">Chỉ offline (từ điển trên máy)</option>
          <option value="google">Google Dịch (online, không cần khóa; lỗi thì tự dự phòng MyMemory)</option>
          <option value="openai">OpenAI-compatible (khóa của bạn)</option>
        </select>

        {provider === "openai" && (
          <>
            <label className="mt-3 block text-xs font-semibold uppercase tracking-wide text-slate-500">
              Nhà cung cấp mẫu
            </label>
            <div className="mt-1 flex flex-wrap gap-1.5">
              {PRESETS.map((p) => (
                <button
                  key={p.name}
                  className="rounded-full bg-slate-100 px-3 py-1 text-sm hover:bg-blue-100 dark:bg-slate-800 dark:hover:bg-slate-700"
                  onClick={() => {
                    if (p.baseUrl) setBaseUrl(p.baseUrl);
                    if (p.model) setModel(p.model);
                  }}
                >
                  {p.name}
                </button>
              ))}
            </div>
            <label className="mt-3 block text-xs font-semibold uppercase tracking-wide text-slate-500">
              Base URL (HTTPS, trừ localhost)
            </label>
            <input
              className={`${inputClass} mt-1`}
              value={baseUrl}
              onChange={(e) => setBaseUrl(e.target.value)}
              placeholder="https://api.openai.com/v1"
            />
            <label className="mt-3 block text-xs font-semibold uppercase tracking-wide text-slate-500">
              Model
            </label>
            <input
              className={`${inputClass} mt-1`}
              value={model}
              onChange={(e) => setModel(e.target.value)}
              placeholder="gpt-4o-mini"
            />
            <label className="mt-3 block text-xs font-semibold uppercase tracking-wide text-slate-500">
              Khóa API {config?.hasApiKey ? "(đã lưu — để trống để giữ nguyên)" : "(chưa lưu)"}
            </label>
            <input
              type="password"
              className={`${inputClass} mt-1`}
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder={config?.hasApiKey ? "•••••••• (đã lưu)" : "sk-…"}
              autoComplete="off"
            />
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Trên Windows/macOS/Linux, khóa được lưu trong kho khóa của hệ điều hành
              (Credential Manager / Keychain / Secret Service; Linux không có Secret
              Service thì tạm lưu file quyền 0600). Trên Android, khóa nằm
              trong thư mục dữ liệu riêng của app (sandbox, quyền 0600) vì chưa tích hợp
              Android Keystore. Khóa không nằm trong cài đặt thường, không hiển thị lại
              và app không đóng gói sẵn khóa nào.
            </p>
            {config?.hasApiKey && (
              <button
                className="mt-2 text-sm font-medium text-red-600"
                onClick={async () => {
                  try {
                    const saved = await translateApi.setConfig(provider, baseUrl, model, "");
                    setConfig(saved);
                    flash("Đã xoá khóa API đã lưu.");
                  } catch (e) {
                    flash(String(e));
                  }
                }}
              >
                Xoá khóa API đã lưu
              </button>
            )}
          </>
        )}
        <div className="mt-3 flex flex-wrap gap-2">
          <button
            className="rounded-xl bg-blue-700 px-4 py-2 font-medium text-white hover:bg-blue-800"
            onClick={saveSettings}
          >
            Lưu cài đặt
          </button>
          <button
            className="rounded-xl bg-slate-100 px-4 py-2 font-medium dark:bg-slate-800 disabled:opacity-50"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await saveSettings();
                flash(await translateApi.testConnection());
              } catch (e) {
                flash(String(e));
              } finally {
                setBusy(false);
              }
            }}
          >
            Kiểm tra kết nối
          </button>
        </div>
      </section>

      <section className={cardClass}>
        <h3 className="font-bold">Quyền riêng tư &amp; offline</h3>
        <label className="mt-3 flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            className="mt-0.5"
            checked={offlineOnly}
            onChange={async (e) => {
              const enabled = e.target.checked;
              setOfflineOnlyState(enabled);
              await setOfflineOnly(enabled);
              flash(
                enabled
                  ? "Đã bật Chỉ offline: không dịch online, không đọc giọng online, không nhận diện giọng nói qua mạng."
                  : "Đã tắt Chỉ offline: dịch/đọc online hoạt động theo nhà cung cấp đã chọn.",
              );
            }}
          />
          <span>
            <span className="font-medium">Chỉ offline</span> — không gửi văn bản đi dịch
            online (Google/MyMemory/API), không đọc TTS online và không dùng nhận diện
            giọng nói của trình duyệt. Tải gói dữ liệu/giọng do bạn chủ động bấm vẫn
            hoạt động.
          </span>
        </label>
        <label className="mt-3 flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            className="mt-0.5"
            checked={saveHistory}
            onChange={(e) => {
              setSaveHistoryState(e.target.checked);
              setSaveTranslateHistory(e.target.checked);
              flash(
                e.target.checked
                  ? "Đã bật lưu lịch sử dịch trên máy này."
                  : "Đã tắt lưu lịch sử dịch. Lịch sử cũ vẫn còn cho tới khi bạn xoá.",
              );
            }}
          />
          <span>
            <span className="font-medium">Lưu lịch sử dịch</span> trên máy này (tối đa 30
            mục gần nhất).
          </span>
        </label>
        <button
          className="mt-3 text-sm font-medium text-red-600"
          onClick={() => {
            localStorage.removeItem(HISTORY_KEY);
            flash("Đã xoá toàn bộ lịch sử dịch trên máy này.");
          }}
        >
          Xoá toàn bộ lịch sử dịch
        </button>
        <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
          Tra từ điển, flashcard, lịch sử tra từ và yêu thích luôn lưu trên máy, không cần
          tài khoản. Văn bản chỉ rời khỏi máy khi bạn dịch online, đọc giọng online, dùng
          nhận diện giọng nói của trình duyệt, hoặc tải gói dữ liệu/giọng.
        </p>
      </section>

      {desktop?.isDesktop && (
        <section className={cardClass}>
          <h3 className="font-bold">Phím tắt & khay hệ thống (PC)</h3>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Bôi đen chữ ở app khác rồi bấm phím tắt. Windows đọc vùng chọn qua
            UI Automation (fallback sao chép clipboard có khôi phục); Linux/macOS
            dịch nội dung clipboard hiện tại. Ô chỉ-đọc không bao giờ bị dán đè.
          </p>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <label className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Dịch để đọc
              <input
                className={`${inputClass} mt-1 normal-case tracking-normal`}
                value={desktop.readHotkey}
                onChange={(e) => setDesktop({ ...desktop, readHotkey: e.target.value })}
                placeholder="ctrl+alt+r"
              />
            </label>
            <label className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Dịch thay thế
              <input
                className={`${inputClass} mt-1 normal-case tracking-normal`}
                value={desktop.replaceHotkey}
                onChange={(e) => setDesktop({ ...desktop, replaceHotkey: e.target.value })}
                placeholder="ctrl+alt+t"
              />
            </label>
            <label className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Đích khi đọc
              <select
                className={`${selectClass} mt-1 w-full`}
                value={desktop.readTarget}
                onChange={(e) => setDesktop({ ...desktop, readTarget: e.target.value })}
              >
                {TRANSLATE_LANGS.map((l) => (
                  <option key={l.code} value={l.code}>
                    {l.flag} {l.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Đích khi thay thế
              <select
                className={`${selectClass} mt-1 w-full`}
                value={desktop.replaceTarget}
                onChange={(e) => setDesktop({ ...desktop, replaceTarget: e.target.value })}
              >
                {TRANSLATE_LANGS.map((l) => (
                  <option key={l.code} value={l.code}>
                    {l.flag} {l.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <label className="mt-3 flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={desktop.closeToTray}
              disabled={!desktop.trayAvailable}
              onChange={(e) => setDesktop({ ...desktop, closeToTray: e.target.checked })}
            />
            Đóng cửa sổ xuống khay hệ thống
            {!desktop.trayAvailable && (
              <span className="text-xs text-slate-500">(Linux chưa có khay — cần libappindicator)</span>
            )}
          </label>
          <label className="mt-2 flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={desktop.bubbleEnabled}
              onChange={(e) => setDesktop({ ...desktop, bubbleEnabled: e.target.checked })}
            />
            Nút nổi Đọc/Thay thế cạnh vùng chọn (Windows)
          </label>
          <label className="mt-2 flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={desktop.autostart}
              onChange={(e) => setDesktop({ ...desktop, autostart: e.target.checked })}
            />
            Tự khởi động cùng hệ thống
          </label>
          <button
            className="mt-3 rounded-xl bg-blue-700 px-4 py-2 font-medium text-white hover:bg-blue-800"
            onClick={async () => {
              try {
                setDesktop(await desktopApi.setSettings(desktop));
                flash("Đã lưu phím tắt/cài đặt PC.");
              } catch (e) {
                flash(String(e));
              }
            }}
          >
            Lưu cài đặt PC
          </button>
        </section>
      )}

      {isAndroid && (
        <section className={cardClass}>
          <h3 className="font-bold">Dịch nhanh trên Android</h3>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Chọn chữ ở app khác → menu dịch của R-Trans, hoặc chia sẻ văn bản
            sang app. Bong bóng nổi cần quyền hiển thị trên app khác, mặc định tắt.
          </p>
          <label className="mt-3 flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={bubble}
              onChange={async (e) => {
                const enabled = e.target.checked;
                setBubble(enabled);
                try {
                  await desktopApi.setBubbleEnabled(enabled);
                  (window as unknown as { AndroidBubble?: { sync: (on: boolean) => void } }).AndroidBubble?.sync(enabled);
                  flash(
                    enabled
                      ? "Đã bật bong bóng — nếu máy hỏi quyền hiển thị trên app khác, hãy cấp quyền rồi quay lại app."
                      : "Đã tắt bong bóng nổi.",
                  );
                } catch (err) {
                  flash(String(err));
                }
              }}
            />
            Bong bóng nổi “Dịch”
          </label>
        </section>
      )}

      {wordbook.length > 0 && (
        <section className={cardClass}>
          <h3 className="font-bold">Sổ từ đã lưu</h3>
          <ul className="mt-2 divide-y divide-slate-100 dark:divide-slate-800">
            {wordbook.map((item) => (
              <li key={item.id} className="flex items-start gap-2 py-2.5">
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">{item.sourceText}</p>
                  <p className="text-sm text-slate-600 dark:text-slate-300">{item.translated}</p>
                  <p className="text-xs text-slate-400">
                    {item.sourceLang} → {item.targetLang} ·{" "}
                    {item.origin === "offline" ? "Offline" : "Online"}
                  </p>
                </div>
                <button
                  className="rounded-lg p-1.5 text-red-600 hover:bg-red-50 dark:hover:bg-slate-800"
                  onClick={async () => {
                    await translateApi.deleteWordbook(item.id);
                    refreshWordbook();
                  }}
                  aria-label="Xoá khỏi sổ từ"
                >
                  <Trash2 size={15} />
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
