import { useCallback, useEffect, useState } from "react";
import { ArrowLeftRight, ClipboardPaste, Copy, Languages, Settings2, Star, Trash2, Volume2 } from "lucide-react";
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

const LANGS: { code: TranslateLang; label: string; locale: string }[] = [
  { code: "vi", label: "Tiếng Việt", locale: "vi-VN" },
  { code: "en-GB", label: "Anh-Anh", locale: "en-GB" },
  { code: "en-US", label: "Anh-Mỹ", locale: "en-US" },
  { code: "zh", label: "Trung", locale: "zh-CN" },
  { code: "ja", label: "Nhật", locale: "ja-JP" },
  { code: "ko", label: "Hàn", locale: "ko-KR" },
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

function speakText(text: string, lang: string) {
  if (!("speechSynthesis" in window) || !text) return;
  window.speechSynthesis.cancel();
  const utter = new SpeechSynthesisUtterance(text);
  utter.lang = LANGS.find((l) => l.code === lang)?.locale ?? "vi-VN";
  window.speechSynthesis.speak(utter);
}

const selectClass =
  "min-w-0 flex-1 rounded-xl border border-stone-300 bg-white px-2 py-2 text-sm outline-none focus:border-emerald-500 dark:border-stone-700 dark:bg-stone-900";
const inputClass =
  "w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm outline-none focus:border-emerald-500 dark:border-stone-700 dark:bg-stone-950";

export default function TranslateTab({
  flash,
  initialText,
  initialNonce,
}: {
  flash: (msg: string) => void;
  initialText?: string;
  initialNonce?: number;
}) {
  const [source, setSource] = useState<string>("auto");
  const [target, setTarget] = useState<TranslateLang>("vi");
  const [input, setInput] = useState("");
  const [result, setResult] = useState<TranslateResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [config, setConfig] = useState<TranslateConfig | null>(null);
  const [provider, setProvider] = useState<TranslateProvider>("google");
  const [baseUrl, setBaseUrl] = useState("");
  const [model, setModel] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [wordbook, setWordbook] = useState<WordbookItem[]>([]);
  const [desktop, setDesktop] = useState<DesktopSettings | null>(null);
  const [bubble, setBubble] = useState(false);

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
    refreshWordbook();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshWordbook]);

  // Văn bản từ chia sẻ/chọn chữ ở app khác (Android P4) hoặc popup PC.
  useEffect(() => {
    if (initialText && initialNonce) {
      setInput(initialText);
      setResult(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialNonce]);

  useEffect(() => {
    desktopApi.getSettings().then(setDesktop).catch(() => {});
    desktopApi.getBubbleEnabled().then(setBubble).catch(() => {});
  }, []);

  const detected = input.trim() ? detectLanguage(input) : null;

  const doTranslate = async () => {
    if (!input.trim()) return;
    setBusy(true);
    try {
      const r = await translateApi.translate(input, source, target);
      setResult(r);
    } catch (e) {
      flash(String(e));
    } finally {
      setBusy(false);
    }
  };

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
      if (text) setInput(text);
    } catch {
      flash("Không đọc được clipboard — dán bằng Ctrl+V vào ô nhập.");
    }
  };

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

  const testConnection = async () => {
    setBusy(true);
    try {
      await saveSettings();
      flash(await translateApi.testConnection());
    } catch (e) {
      flash(String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="space-y-3">
      <section className="rounded-2xl border border-stone-200 bg-white p-4 dark:border-stone-800 dark:bg-stone-900">
        <div className="flex items-center gap-2">
          <select
            className={selectClass}
            value={source}
            onChange={(e) => setSource(e.target.value)}
            aria-label="Ngôn ngữ nguồn"
          >
            <option value="auto">
              Tự nhận diện{detected ? ` (${LANGS.find((l) => l.code === detected)?.label})` : ""}
            </option>
            {LANGS.map((l) => (
              <option key={l.code} value={l.code}>
                {l.label}
              </option>
            ))}
          </select>
          <button
            className="shrink-0 rounded-lg p-2 hover:bg-stone-100 dark:hover:bg-stone-800"
            onClick={swap}
            aria-label="Đảo chiều dịch"
            title="Đảo chiều dịch"
          >
            <ArrowLeftRight size={18} />
          </button>
          <select
            className={selectClass}
            value={target}
            onChange={(e) => setTarget(e.target.value as TranslateLang)}
            aria-label="Ngôn ngữ đích"
          >
            {LANGS.map((l) => (
              <option key={l.code} value={l.code}>
                {l.label}
              </option>
            ))}
          </select>
          <button
            className="flex shrink-0 items-center gap-1.5 rounded-lg bg-stone-100 px-3 py-2 text-sm font-medium hover:bg-stone-200 dark:bg-stone-800 dark:hover:bg-stone-700"
            onClick={() => setShowSettings(!showSettings)}
            aria-label="Cài đặt nhà cung cấp dịch"
            title="Cài đặt nhà cung cấp dịch"
          >
            <Settings2 size={16} /> Cài đặt
          </button>
        </div>

        <textarea
          value={input}
          onChange={(e) => setInput(e.target.value)}
          rows={5}
          placeholder="Nhập hoặc dán văn bản cần dịch… Từ/cụm ngắn khớp từ điển sẽ dịch offline, còn lại dịch online theo nhà cung cấp đã chọn."
          className="mt-3 w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-base outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-200 dark:border-stone-700 dark:bg-stone-950 dark:focus:ring-emerald-900"
        />
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <button
            className="flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 font-medium text-white disabled:opacity-50"
            onClick={doTranslate}
            disabled={busy || !input.trim()}
          >
            <Languages size={16} />
            {busy ? "Đang dịch…" : "Dịch"}
          </button>
          <button
            className="flex items-center gap-1.5 rounded-xl bg-stone-100 px-3 py-2 text-sm font-medium dark:bg-stone-800"
            onClick={paste}
          >
            <ClipboardPaste size={15} /> Dán
          </button>
          <span className="text-xs text-stone-500 dark:text-stone-400">
            Chế độ:{" "}
            {config?.provider === "offline"
              ? "Chỉ offline"
              : config?.provider === "google"
                ? "Google (online)"
                : config?.provider === "openai"
                  ? `OpenAI-compatible · ${config.model}`
                  : "Tự động (offline trước, thiếu thì Google)"}
          </span>
        </div>

        {result && (
          <div className="mt-3 rounded-xl bg-stone-50 p-3 dark:bg-stone-950">
            <div className="flex items-center gap-2">
              <span
                className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
                  result.origin === "offline"
                    ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-900 dark:text-emerald-200"
                    : "bg-sky-100 text-sky-800 dark:bg-sky-900 dark:text-sky-200"
                }`}
              >
                {result.origin === "offline" ? "Offline" : "Online"}
              </span>
              <span className="truncate text-xs text-stone-500 dark:text-stone-400">
                {result.providerLabel} · {LANGS.find((l) => l.code === result.sourceLang)?.label ?? result.sourceLang}
                {" → "}
                {LANGS.find((l) => l.code === result.targetLang)?.label ?? result.targetLang}
              </span>
              <span className="flex-1" />
              <button
                className="rounded-lg p-1.5 hover:bg-stone-200 dark:hover:bg-stone-800"
                onClick={() => speakText(result.translated, result.targetLang)}
                aria-label="Đọc bản dịch"
                title="Đọc bản dịch"
              >
                <Volume2 size={16} />
              </button>
              <button
                className="rounded-lg p-1.5 hover:bg-stone-200 dark:hover:bg-stone-800"
                onClick={async () => {
                  await navigator.clipboard.writeText(result.translated).catch(() => {});
                  flash("Đã sao chép bản dịch.");
                }}
                aria-label="Sao chép bản dịch"
                title="Sao chép bản dịch"
              >
                <Copy size={16} />
              </button>
              <button
                className="rounded-lg p-1.5 hover:bg-stone-200 dark:hover:bg-stone-800"
                onClick={async () => {
                  await translateApi.saveWordbook(
                    input.trim(),
                    result.translated,
                    result.sourceLang,
                    result.targetLang,
                    result.origin,
                  );
                  refreshWordbook();
                  flash("Đã lưu vào sổ từ.");
                }}
                aria-label="Lưu vào sổ từ"
                title="Lưu vào sổ từ"
              >
                <Star size={16} />
              </button>
            </div>
            <p className="mt-2 whitespace-pre-wrap leading-relaxed">{result.translated}</p>
          </div>
        )}
      </section>

      {showSettings && (
        <section className="rounded-2xl border border-stone-200 bg-white p-4 dark:border-stone-800 dark:bg-stone-900">
          <h2 className="font-bold">Cài đặt nhà cung cấp dịch</h2>
          <label className="mt-3 block text-xs font-semibold uppercase tracking-wide text-stone-500">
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
              <label className="mt-3 block text-xs font-semibold uppercase tracking-wide text-stone-500">
                Nhà cung cấp mẫu
              </label>
              <div className="mt-1 flex flex-wrap gap-1.5">
                {PRESETS.map((p) => (
                  <button
                    key={p.name}
                    className="rounded-full bg-stone-100 px-3 py-1 text-sm hover:bg-emerald-100 dark:bg-stone-800 dark:hover:bg-emerald-900"
                    onClick={() => {
                      if (p.baseUrl) setBaseUrl(p.baseUrl);
                      if (p.model) setModel(p.model);
                    }}
                  >
                    {p.name}
                  </button>
                ))}
              </div>
              <label className="mt-3 block text-xs font-semibold uppercase tracking-wide text-stone-500">
                Base URL (HTTPS, trừ localhost)
              </label>
              <input
                className={`${inputClass} mt-1`}
                value={baseUrl}
                onChange={(e) => setBaseUrl(e.target.value)}
                placeholder="https://api.openai.com/v1"
              />
              <label className="mt-3 block text-xs font-semibold uppercase tracking-wide text-stone-500">
                Model
              </label>
              <input
                className={`${inputClass} mt-1`}
                value={model}
                onChange={(e) => setModel(e.target.value)}
                placeholder="gpt-4o-mini"
              />
              <label className="mt-3 block text-xs font-semibold uppercase tracking-wide text-stone-500">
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
              <p className="mt-1 text-xs text-stone-500 dark:text-stone-400">
                Khóa lưu ở file riêng trong thư mục dữ liệu app (quyền 0600 trên
                Linux/macOS/Android), không nằm trong cài đặt thường và không hiển thị lại.
                Chưa dùng kho khóa hệ điều hành — ai đọc được thư mục dữ liệu app thì đọc
                được khóa. App không đóng gói sẵn khóa nào.
              </p>
              {config?.hasApiKey && (
                <button
                  className="mt-2 text-sm font-medium text-red-600"
                  onClick={async () => {
                    const saved = await translateApi.setConfig(provider, baseUrl, model, "");
                    setConfig(saved);
                    flash("Đã xoá khóa API đã lưu.");
                  }}
                >
                  Xoá khóa API đã lưu
                </button>
              )}
            </>
          )}
          <div className="mt-3 flex gap-2">
            <button
              className="rounded-xl bg-emerald-600 px-4 py-2 font-medium text-white"
              onClick={saveSettings}
            >
              Lưu cài đặt
            </button>
            <button
              className="rounded-xl bg-stone-100 px-4 py-2 font-medium dark:bg-stone-800 disabled:opacity-50"
              onClick={testConnection}
              disabled={busy}
            >
              Kiểm tra kết nối
            </button>
          </div>
        </section>
      )}


      {showSettings && desktop?.isDesktop && (
        <section className="rounded-2xl border border-stone-200 bg-white p-4 dark:border-stone-800 dark:bg-stone-900">
          <h2 className="font-bold">Phím tắt & khay hệ thống (PC)</h2>
          <p className="mt-1 text-xs text-stone-500 dark:text-stone-400">
            Bôi đen chữ ở app khác rồi bấm phím tắt. Windows đọc vùng chọn qua
            UI Automation (fallback sao chép clipboard có khôi phục); Linux/macOS
            dịch nội dung clipboard hiện tại. Ô chỉ-đọc không bao giờ bị dán đè.
          </p>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <label className="text-xs font-semibold uppercase tracking-wide text-stone-500">
              Dịch để đọc
              <input
                className={`${inputClass} mt-1 normal-case tracking-normal`}
                value={desktop.readHotkey}
                onChange={(e) => setDesktop({ ...desktop, readHotkey: e.target.value })}
                placeholder="ctrl+alt+r"
              />
            </label>
            <label className="text-xs font-semibold uppercase tracking-wide text-stone-500">
              Dịch thay thế
              <input
                className={`${inputClass} mt-1 normal-case tracking-normal`}
                value={desktop.replaceHotkey}
                onChange={(e) => setDesktop({ ...desktop, replaceHotkey: e.target.value })}
                placeholder="ctrl+alt+t"
              />
            </label>
            <label className="text-xs font-semibold uppercase tracking-wide text-stone-500">
              Đích khi đọc
              <select
                className={`${selectClass} mt-1 w-full`}
                value={desktop.readTarget}
                onChange={(e) => setDesktop({ ...desktop, readTarget: e.target.value })}
              >
                {LANGS.map((l) => (
                  <option key={l.code} value={l.code}>{l.label}</option>
                ))}
              </select>
            </label>
            <label className="text-xs font-semibold uppercase tracking-wide text-stone-500">
              Đích khi thay thế
              <select
                className={`${selectClass} mt-1 w-full`}
                value={desktop.replaceTarget}
                onChange={(e) => setDesktop({ ...desktop, replaceTarget: e.target.value })}
              >
                {LANGS.map((l) => (
                  <option key={l.code} value={l.code}>{l.label}</option>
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
              <span className="text-xs text-stone-500">(Linux chưa có khay — cần libappindicator)</span>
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
            className="mt-3 rounded-xl bg-emerald-600 px-4 py-2 font-medium text-white"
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

      {showSettings && isAndroid && (
        <section className="rounded-2xl border border-stone-200 bg-white p-4 dark:border-stone-800 dark:bg-stone-900">
          <h2 className="font-bold">Dịch nhanh trên Android</h2>
          <p className="mt-1 text-xs text-stone-500 dark:text-stone-400">
            Chọn chữ ở app khác → menu “Dịch bằng Từ Điển Offline”, hoặc chia sẻ
            văn bản sang app. Bong bóng nổi cần quyền hiển thị trên app khác,
            mặc định tắt.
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
        <section className="rounded-2xl border border-stone-200 bg-white p-4 dark:border-stone-800 dark:bg-stone-900">
          <h2 className="font-bold">Sổ từ đã lưu</h2>
          <ul className="mt-2 divide-y divide-stone-100 dark:divide-stone-800">
            {wordbook.map((item) => (
              <li key={item.id} className="flex items-start gap-2 py-2.5">
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">{item.sourceText}</p>
                  <p className="text-sm text-stone-600 dark:text-stone-300">{item.translated}</p>
                  <p className="text-xs text-stone-400">
                    {item.sourceLang} → {item.targetLang} ·{" "}
                    {item.origin === "offline" ? "Offline" : "Online"}
                  </p>
                </div>
                <button
                  className="rounded-lg p-1.5 text-red-600 hover:bg-red-50 dark:hover:bg-stone-800"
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
    </main>
  );
}
