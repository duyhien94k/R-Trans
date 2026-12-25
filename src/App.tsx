import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  BookOpen,
  Check,
  Clock,
  Download,
  Languages,
  FolderOpen,
  Moon,
  Package,
  Search,
  Star,
  Sun,
  Trash2,
  Volume2,
  X,
} from "lucide-react";
import {
  api,
  DEFAULT_MANIFEST_URL,
  OLD_MANIFEST_URL,
  isTauri,
  type EntryDetail,
  type EntrySummary,
  type FavoriteItem,
  type HistoryItem,
  type PackInfo,
  type RemotePack,
} from "./api";
import TranslateTab from "./TranslateTab";
import { speakText } from "./tts";
import { hasPackUpdate } from "./version";
import QuickTranslate from "./QuickTranslate";
import { desktopApi } from "./api";
import {
  LANGUAGE_OPTIONS,
  isLanguageCode,
  langPairLabel,
  sourceLocale,
  type LanguageCode,
} from "./languages";

type Tab = "search" | "translate" | "favorites" | "history" | "packs";

function formatSize(bytes: number): string {
  if (!bytes) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function speak(text: string, langPair: string, onError: (msg: string) => void) {
  // Đọc đúng giọng theo ngôn ngữ của từ: en-GB/en-US/zh-CN/ja-JP/ko-KR/vi-VN.
  // Android dùng TTS native qua cầu nối AndroidTts (xem tts.ts).
  speakText(text, sourceLocale(langPair), onError);
}

export default function App() {
  // Cửa sổ popup dịch nhanh (PC) và nút nổi dùng cùng bundle qua hash.
  if (window.location.hash === "#quick") return <QuickTranslate />;
  if (window.location.hash === "#bubble") return <BubbleButtons />;
  return <MainApp />;
}

/** Nút nổi cạnh vùng chọn (P3, Windows): Đọc / Thay thế. */
function BubbleButtons() {
  const act = async (mode: string) => {
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      await invoke("bubble_action", { mode });
    } catch {
      /* cửa sổ sẽ tự ẩn */
    }
  };
  return (
    <div className="flex h-screen items-center justify-center gap-1 bg-transparent">
      <button
        className="rounded-full bg-emerald-600 px-3 py-1.5 text-sm font-medium text-white shadow"
        onClick={() => void act("read")}
      >
        Đọc
      </button>
      <button
        className="rounded-full bg-orange-600 px-3 py-1.5 text-sm font-medium text-white shadow"
        onClick={() => void act("replace")}
      >
        Thay thế
      </button>
    </div>
  );
}

function MainApp() {
  const [tab, setTab] = useState<Tab>("search");
  const [language, setLanguage] = useState<LanguageCode>("all");
  const [query, setQuery] = useState("");
  const [suggestions, setSuggestions] = useState<EntrySummary[]>([]);
  const [showSuggest, setShowSuggest] = useState(false);
  const [results, setResults] = useState<EntrySummary[]>([]);
  const [searched, setSearched] = useState(false);
  const [detail, setDetail] = useState<EntryDetail | null>(null);
  const [packs, setPacks] = useState<PackInfo[]>([]);
  const [remotePacks, setRemotePacks] = useState<RemotePack[]>([]);
  const [manifestUrl, setManifestUrl] = useState(DEFAULT_MANIFEST_URL);
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [favorites, setFavorites] = useState<FavoriteItem[]>([]);
  const [dark, setDark] = useState(false);
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState("");
  const [sharedText, setSharedText] = useState("");
  const [sharedNonce, setSharedNonce] = useState(0);
  const searchRef = useRef<HTMLInputElement>(null);

  const flash = (msg: string) => {
    setMessage(msg);
    window.setTimeout(() => setMessage(""), 4500);
  };

  const refreshSideData = useCallback(async () => {
    const [p, h, f] = await Promise.all([
      api.listPacks(),
      api.listHistory(),
      api.listFavorites(),
    ]);
    setPacks(p);
    setHistory(h);
    setFavorites(f);
  }, []);

  useEffect(() => {
    refreshSideData().catch((e) => flash(String(e)));
    api.getSetting("theme").then((t) => {
      const isDark =
        t === "dark" ||
        (!t && window.matchMedia("(prefers-color-scheme: dark)").matches);
      setDark(isDark);
      document.documentElement.classList.toggle("dark", isDark);
    });
    api.getSetting("manifest_url").then((u) => {
      // Di trú URL placeholder cũ sang release dữ liệu cố định.
      if (u && u !== OLD_MANIFEST_URL) setManifestUrl(u);
    });
    api.getSetting("language").then((saved) => {
      if (isLanguageCode(saved)) setLanguage(saved);
    });
    searchRef.current?.focus();
    const checkShared = () => {
      desktopApi
        .getPendingSharedText()
        .then((text) => {
          if (text) {
            setSharedText(text);
            setSharedNonce(Date.now());
            setTab("translate");
          }
        })
        .catch(() => {});
    };
    checkShared();
    window.addEventListener("focus", checkShared);
    document.addEventListener("visibilitychange", checkShared);
    return () => {
      window.removeEventListener("focus", checkShared);
      document.removeEventListener("visibilitychange", checkShared);
    };
  }, [refreshSideData]);

  // Ctrl/Cmd+K: nhảy vào ô tìm kiếm (desktop).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setTab("search");
        searchRef.current?.focus();
        searchRef.current?.select();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const chooseLanguage = (code: LanguageCode) => {
    setLanguage(code);
    setDetail(null);
    api.setSetting("language", code).catch(() => {});
  };

  const toggleTheme = () => {
    const next = !dark;
    setDark(next);
    document.documentElement.classList.toggle("dark", next);
    api.setSetting("theme", next ? "dark" : "light").catch(() => {});
  };

  // Gợi ý + kết quả trực tiếp khi gõ (debounce).
  useEffect(() => {
    if (!query.trim()) {
      setSuggestions([]);
      setResults([]);
      setSearched(false);
      return;
    }
    const timer = window.setTimeout(async () => {
      try {
        const [sug, res] = await Promise.all([
          api.suggest(query, 8, language),
          api.search(query, 30, language),
        ]);
        setSuggestions(sug);
        setResults(res);
        setSearched(true);
      } catch (e) {
        flash(String(e));
      }
    }, 200);
    return () => window.clearTimeout(timer);
  }, [query, language]);

  const openEntry = async (packId: string, entryId: number) => {
    setShowSuggest(false);
    try {
      const entry = await api.getEntry(packId, entryId);
      if (!entry) {
        flash("Không tìm thấy mục từ (pack có thể đã bị xoá).");
        return;
      }
      setDetail(entry);
      setTab("search");
      refreshSideData().catch(() => {});
    } catch (e) {
      flash(String(e));
    }
  };

  const toggleFavorite = async () => {
    if (!detail) return;
    try {
      const nowFav = await api.toggleFavorite(detail.packId, detail.entryId, detail.headword);
      setDetail({ ...detail, isFavorite: nowFav });
      refreshSideData().catch(() => {});
    } catch (e) {
      flash(String(e));
    }
  };

  const handleFetchRemote = async () => {
    setBusy("fetch");
    try {
      await api.setSetting("manifest_url", manifestUrl.trim());
      const remote = await api.fetchRemotePacks(manifestUrl.trim());
      setRemotePacks(remote);
      flash(`Manifest có ${remote.length} gói dữ liệu.`);
    } catch (e) {
      flash(String(e));
    } finally {
      setBusy("");
    }
  };

  const handleDownload = async (pack: RemotePack) => {
    setBusy(`dl-${pack.id}`);
    try {
      const installed = await api.downloadPack(manifestUrl.trim(), pack.id);
      flash(`Đã cài "${installed.name}" (${installed.entryCount} mục từ).`);
      await refreshSideData();
    } catch (e) {
      flash(String(e));
    } finally {
      setBusy("");
    }
  };

  const handleImport = async () => {
    if (!isTauri) {
      flash("Chỉ import được pack trong app (PC/Android), preview trình duyệt chỉ xem giao diện.");
      return;
    }
    try {
      const { open } = await import("@tauri-apps/plugin-dialog");
      const selected = await open({
        multiple: false,
        filters: [{ name: "Gói dữ liệu từ điển", extensions: ["zip", "db"] }],
      });
      if (typeof selected !== "string") return;
      setBusy("import");
      const installed = await api.importPack(selected);
      flash(`Đã import "${installed.name}" (${installed.entryCount} mục từ).`);
      await refreshSideData();
    } catch (e) {
      flash(String(e));
    } finally {
      setBusy("");
    }
  };

  const handleDeletePack = async (pack: PackInfo) => {
    if (!window.confirm(`Xoá gói "${pack.name}" khỏi máy? Lịch sử/yêu thích vẫn giữ.`)) return;
    try {
      await api.deletePack(pack.id);
      if (detail?.packId === pack.id) setDetail(null);
      flash(`Đã xoá gói "${pack.name}".`);
      await refreshSideData();
    } catch (e) {
      flash(String(e));
    }
  };

  const tabs: { id: Tab; label: string; icon: typeof Search }[] = [
    { id: "search", label: "Tra cứu", icon: Search },
    { id: "translate", label: "Dịch", icon: Languages },
    { id: "favorites", label: "Yêu thích", icon: Star },
    { id: "history", label: "Lịch sử", icon: Clock },
    { id: "packs", label: "Gói dữ liệu", icon: Package },
  ];

  const detailPanel = detail ? (
    <article className="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm dark:border-stone-800 dark:bg-stone-900">
      <div className="flex items-start gap-2">
        <button
          className="rounded-lg p-1.5 hover:bg-stone-100 dark:hover:bg-stone-800 md:hidden"
          onClick={() => setDetail(null)}
          aria-label="Quay lại danh sách"
        >
          <ArrowLeft size={18} />
        </button>
        <div className="min-w-0 flex-1">
          <h2 className="break-words text-2xl font-bold leading-tight">{detail.headword}</h2>
          <p className="mt-0.5 text-sm text-stone-500 dark:text-stone-400">
            {[detail.phonetic, detail.pos, langPairLabel(detail.langPair)]
              .filter(Boolean)
              .join(" · ")}
          </p>
        </div>
        <button
          className="rounded-lg p-2 hover:bg-stone-100 dark:hover:bg-stone-800"
          onClick={() => speak(detail.headword, detail.langPair, flash)}
          aria-label="Đọc phát âm"
          title="Đọc phát âm"
        >
          <Volume2 size={19} />
        </button>
        <button
          className="rounded-lg p-2 hover:bg-stone-100 dark:hover:bg-stone-800"
          onClick={toggleFavorite}
          aria-label="Yêu thích"
          title="Yêu thích"
        >
          <Star
            size={19}
            className={detail.isFavorite ? "fill-amber-400 text-amber-400" : ""}
          />
        </button>
      </div>
      {detail.aliases.length > 0 && (
        <p className="mt-2 text-sm text-stone-500 dark:text-stone-400">
          Dạng khác / cách đọc: {detail.aliases.join(" · ")}
        </p>
      )}
      <ol className="mt-3 list-decimal space-y-1.5 pl-5">
        {detail.meanings.map((m, i) => (
          <li key={i} className="leading-relaxed">
            {m}
          </li>
        ))}
      </ol>
      {detail.examples.length > 0 && (
        <div className="mt-4 border-t border-stone-100 pt-3 dark:border-stone-800">
          <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-stone-500">
            Ví dụ
          </h3>
          <ul className="space-y-1.5 text-sm text-stone-600 dark:text-stone-300">
            {detail.examples.map((ex, i) => (
              <li key={i}>{ex}</li>
            ))}
          </ul>
        </div>
      )}
    </article>
  ) : (
    <div className="hidden rounded-2xl border border-dashed border-stone-300 p-8 text-center text-sm text-stone-500 dark:border-stone-700 dark:text-stone-400 md:block">
      Chọn một từ ở danh sách bên trái để xem nghĩa.
      <br />
      Gõ không dấu cũng được, vd <b>tu dien</b>, <b>may lanh</b>;
      tiếng Trung/Nhật/Hàn gõ pinyin/romaji/romanization cũng được, vd <b>ni hao</b>,{" "}
      <b>jisho</b>, <b>sajeon</b>.
    </div>
  );

  return (
    <div className="app-shell mx-auto flex min-h-dvh w-full max-w-6xl flex-col">
      <header className="app-header sticky z-20 -mx-3 bg-stone-100/90 px-3 py-3 backdrop-blur dark:bg-stone-950/90 sm:-mx-4 sm:px-4">
        <div className="flex items-center gap-2">
          <BookOpen className="shrink-0 text-emerald-600 dark:text-emerald-400" size={24} />
          <h1 className="flex-1 truncate text-lg font-bold">Từ Điển Offline</h1>
          <span className="hidden rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-medium text-emerald-800 dark:bg-emerald-900 dark:text-emerald-200 sm:inline">
            {packs.reduce((sum, p) => sum + p.entryCount, 0).toLocaleString("vi-VN")} mục từ
          </span>
          <button
            className="rounded-lg p-2 hover:bg-stone-200 dark:hover:bg-stone-800"
            onClick={toggleTheme}
            aria-label="Đổi giao diện sáng/tối"
          >
            {dark ? <Sun size={18} /> : <Moon size={18} />}
          </button>
        </div>

        <div className="relative mt-3">
          <Search
            size={18}
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-stone-400"
          />
          <input
            ref={searchRef}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setShowSuggest(true);
              setTab("search");
            }}
            onFocus={() => setShowSuggest(true)}
            onBlur={() => window.setTimeout(() => setShowSuggest(false), 150)}
            placeholder={
              language === "all"
                ? "Tra từ… Anh-Anh/Anh-Mỹ/Trung/Nhật/Hàn ↔ Việt (Ctrl+K)"
                : `Tra ${LANGUAGE_OPTIONS.find((o) => o.code === language)?.label} ↔ Việt… (gõ không dấu cũng được)`
            }
            className="w-full rounded-xl border border-stone-300 bg-white py-2.5 pl-10 pr-10 text-base outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-200 dark:border-stone-700 dark:bg-stone-900 dark:focus:ring-emerald-900"
          />
          {query && (
            <button
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full p-1 hover:bg-stone-100 dark:hover:bg-stone-800"
              onClick={() => setQuery("")}
              aria-label="Xoá ô tìm"
            >
              <X size={16} />
            </button>
          )}
          {showSuggest && suggestions.length > 0 && (
            <ul className="absolute inset-x-0 top-full z-30 mt-1 overflow-hidden rounded-xl border border-stone-200 bg-white shadow-lg dark:border-stone-700 dark:bg-stone-900">
              {suggestions.map((s) => (
                <li key={`${s.packId}-${s.entryId}`}>
                  <button
                    className="flex w-full items-baseline gap-2 px-3 py-2 text-left hover:bg-emerald-50 dark:hover:bg-stone-800"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => openEntry(s.packId, s.entryId)}
                  >
                    <span className="font-semibold">{s.headword}</span>
                    <span className="shrink-0 rounded-full bg-stone-100 px-1.5 py-0.5 text-[11px] text-stone-500 dark:bg-stone-800 dark:text-stone-400">
                      {langPairLabel(s.langPair)}
                    </span>
                    <span className="truncate text-sm text-stone-500">{s.preview}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div
          className="mt-3 flex gap-1 overflow-x-auto pb-0.5"
          role="group"
          aria-label="Chọn ngôn ngữ từ điển"
        >
          {LANGUAGE_OPTIONS.map((option) => (
            <button
              key={option.code}
              onClick={() => chooseLanguage(option.code)}
              aria-pressed={language === option.code}
              className={`shrink-0 rounded-full px-3 py-1.5 text-sm font-medium ${
                language === option.code
                  ? "bg-stone-900 text-white dark:bg-stone-100 dark:text-stone-900"
                  : "bg-white text-stone-600 hover:bg-stone-200 dark:bg-stone-900 dark:text-stone-300 dark:hover:bg-stone-800"
              }`}
            >
              {option.label}
            </button>
          ))}
        </div>

        <nav className="mt-2 flex gap-1 overflow-x-auto">
          {tabs.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              onClick={() => setTab(id)}
              className={`flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-medium ${
                tab === id
                  ? "bg-emerald-600 text-white"
                  : "bg-white text-stone-600 hover:bg-stone-200 dark:bg-stone-900 dark:text-stone-300 dark:hover:bg-stone-800"
              }`}
            >
              <Icon size={15} />
              {label}
              {id === "packs" && packs.length > 0 && (
                <span className="opacity-80">({packs.length})</span>
              )}
            </button>
          ))}
        </nav>
      </header>

      {message && (
        <div className="mb-3 rounded-xl bg-stone-900 px-3 py-2 text-sm text-white dark:bg-stone-100 dark:text-stone-900">
          {message}
        </div>
      )}

      {!isTauri && (
        <p className="mb-3 rounded-xl bg-amber-100 px-3 py-2 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-200">
          Đang xem preview trên trình duyệt với dữ liệu mẫu. Tải/import gói dữ liệu chỉ chạy
          trong app PC/Android.
        </p>
      )}

      {tab === "search" && (
        <main className="grid flex-1 gap-3 md:grid-cols-[360px_1fr]">
          <section className={detail ? "hidden md:block" : ""}>
            {packs.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-stone-300 p-6 text-center dark:border-stone-700">
                <Package className="mx-auto mb-2 text-stone-400" size={32} />
                <p className="font-semibold">Chưa có gói dữ liệu nào trên máy</p>
                <p className="mt-1 text-sm text-stone-500 dark:text-stone-400">
                  Vào tab <b>Gói dữ liệu</b> để tải gói từ điển về máy (dùng offline sau đó)
                  hoặc import file pack (.zip/.db) có sẵn.
                </p>
                <button
                  className="mt-3 rounded-xl bg-emerald-600 px-4 py-2 font-medium text-white"
                  onClick={() => setTab("packs")}
                >
                  Mở Gói dữ liệu
                </button>
              </div>
            ) : !query.trim() ? (
              <div className="rounded-2xl border border-stone-200 bg-white p-4 text-sm dark:border-stone-800 dark:bg-stone-900">
                <p className="font-semibold">Thử tra:</p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {(LANGUAGE_OPTIONS.find((o) => o.code === language)?.tryWords ?? []).map(
                    (word) => (
                      <button
                        key={word}
                        className="rounded-full bg-stone-100 px-3 py-1 hover:bg-emerald-100 dark:bg-stone-800 dark:hover:bg-emerald-900"
                        onClick={() => setQuery(word)}
                      >
                        {word}
                      </button>
                    ),
                  )}
                </div>
                <p className="mt-3 text-stone-500 dark:text-stone-400">
                  Đang có {packs.length} gói, tổng{" "}
                  {packs.reduce((s, p) => s + p.entryCount, 0).toLocaleString("vi-VN")} mục từ
                  offline.
                </p>
              </div>
            ) : searched && results.length === 0 ? (
              <p className="rounded-2xl border border-stone-200 bg-white p-4 text-sm dark:border-stone-800 dark:bg-stone-900">
                Không tìm thấy “{query}” trong các gói đã cài. Thử gõ ngắn hơn hoặc tải thêm gói
                dữ liệu.
              </p>
            ) : (
              <ul className="divide-y divide-stone-100 overflow-hidden rounded-2xl border border-stone-200 bg-white dark:divide-stone-800 dark:border-stone-800 dark:bg-stone-900">
                {results.map((r) => (
                  <li key={`${r.packId}-${r.entryId}`}>
                    <button
                      className={`w-full px-3 py-2.5 text-left hover:bg-emerald-50 dark:hover:bg-stone-800 ${
                        detail?.packId === r.packId && detail?.entryId === r.entryId
                          ? "bg-emerald-50 dark:bg-stone-800"
                          : ""
                      }`}
                      onClick={() => openEntry(r.packId, r.entryId)}
                    >
                      <span className="font-semibold">{r.headword}</span>{" "}
                      {r.phonetic && (
                        <span className="text-sm text-stone-400">{r.phonetic}</span>
                      )}{" "}
                      {r.pos && <span className="text-xs italic text-stone-400">{r.pos}</span>}{" "}
                      <span className="rounded-full bg-stone-100 px-1.5 py-0.5 text-[11px] text-stone-500 dark:bg-stone-800 dark:text-stone-400">
                        {langPairLabel(r.langPair)}
                      </span>
                      <span className="block truncate text-sm text-stone-500 dark:text-stone-400">
                        {r.preview}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
          <section className={detail ? "" : "hidden md:block"}>{detailPanel}</section>
        </main>
      )}

      {tab === "translate" && (
        <TranslateTab flash={flash} initialText={sharedText} initialNonce={sharedNonce} />
      )}

      {tab === "favorites" && (
        <main>
          {favorites.length === 0 ? (
            <p className="rounded-2xl border border-stone-200 bg-white p-4 text-sm dark:border-stone-800 dark:bg-stone-900">
              Chưa có từ yêu thích. Mở một từ rồi bấm ngôi sao để lưu.
            </p>
          ) : (
            <ul className="divide-y divide-stone-100 overflow-hidden rounded-2xl border border-stone-200 bg-white dark:divide-stone-800 dark:border-stone-800 dark:bg-stone-900">
              {favorites.map((f) => (
                <li key={`${f.packId}-${f.entryId}`}>
                  <button
                    className="flex w-full items-center gap-2 px-3 py-2.5 text-left hover:bg-emerald-50 dark:hover:bg-stone-800"
                    onClick={() => openEntry(f.packId, f.entryId)}
                  >
                    <Star size={15} className="fill-amber-400 text-amber-400" />
                    <span className="font-semibold">{f.headword}</span>
                    <span className="text-xs text-stone-400">{f.packId}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </main>
      )}

      {tab === "history" && (
        <main>
          {history.length === 0 ? (
            <p className="rounded-2xl border border-stone-200 bg-white p-4 text-sm dark:border-stone-800 dark:bg-stone-900">
              Chưa tra từ nào.
            </p>
          ) : (
            <>
              <ul className="divide-y divide-stone-100 overflow-hidden rounded-2xl border border-stone-200 bg-white dark:divide-stone-800 dark:border-stone-800 dark:bg-stone-900">
                {history.map((h) => (
                  <li key={`${h.packId}-${h.entryId}`}>
                    <button
                      className="flex w-full items-baseline gap-2 px-3 py-2.5 text-left hover:bg-emerald-50 dark:hover:bg-stone-800"
                      onClick={() => openEntry(h.packId, h.entryId)}
                    >
                      <span className="font-semibold">{h.headword}</span>
                      <span className="text-xs text-stone-400">
                        {new Date(h.searchedAt * 1000).toLocaleString("vi-VN")}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
              <button
                className="mt-3 flex items-center gap-1.5 rounded-xl bg-white px-3 py-2 text-sm font-medium text-red-600 dark:bg-stone-900"
                onClick={async () => {
                  await api.clearHistory();
                  refreshSideData().catch(() => {});
                }}
              >
                <Trash2 size={15} /> Xoá lịch sử
              </button>
            </>
          )}
        </main>
      )}

      {tab === "packs" && (
        <main className="space-y-4">
          <section className="rounded-2xl border border-stone-200 bg-white p-4 dark:border-stone-800 dark:bg-stone-900">
            <h2 className="font-bold">Gói đã cài trên máy (offline)</h2>
            {packs.length === 0 ? (
              <p className="mt-1 text-sm text-stone-500">
                Chưa có gói nào. Tải từ manifest bên dưới hoặc import file pack có sẵn.
              </p>
            ) : (
              <ul className="mt-2 divide-y divide-stone-100 dark:divide-stone-800">
                {packs.map((p) => (
                  <li key={p.id} className="flex items-center gap-2 py-2.5">
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-semibold">{p.name || p.id}</p>
                      <p className="text-xs text-stone-500 dark:text-stone-400">
                        {langPairLabel(p.langPair)} · v{p.version} ·{" "}
                        {p.entryCount.toLocaleString("vi-VN")} mục từ · {formatSize(p.sizeBytes)}
                      </p>
                    </div>
                    <button
                      className="rounded-lg p-2 text-red-600 hover:bg-red-50 dark:hover:bg-stone-800"
                      onClick={() => handleDeletePack(p)}
                      aria-label={`Xoá gói ${p.name}`}
                      title="Xoá gói khỏi máy"
                    >
                      <Trash2 size={17} />
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <button
              className="mt-3 flex items-center gap-2 rounded-xl bg-stone-900 px-4 py-2 font-medium text-white disabled:opacity-50 dark:bg-stone-100 dark:text-stone-900"
              onClick={handleImport}
              disabled={busy === "import"}
            >
              <FolderOpen size={17} />
              {busy === "import" ? "Đang import…" : "Import file pack (.zip / .db) từ máy"}
            </button>
          </section>

          <section className="rounded-2xl border border-stone-200 bg-white p-4 dark:border-stone-800 dark:bg-stone-900">
            <h2 className="font-bold">Danh mục từ điển offline</h2>
            <p className="mt-1 text-sm text-stone-500 dark:text-stone-400">
              Mỗi ngôn ngữ là một gói tải riêng về máy (tra hai chiều với tiếng Việt),
              không cần tải hết. App không đóng gói sẵn dữ liệu để nhẹ máy;
              cần ngôn ngữ nào thì tải gói đó từ manifest bên dưới.
            </p>
            <ul className="mt-2 divide-y divide-stone-100 dark:divide-stone-800">
              {LANGUAGE_OPTIONS.filter((o) => o.code !== "all").map((option) => {
                const hasFullPack = packs.some(
                  (p) =>
                    p.langPair === `${option.code}-vi` ||
                    p.langPair === `vi-${option.code}`,
                );
                const hasSample = packs.some((p) => p.id === "sample-multilingual");
                return (
                  <li key={option.code} className="flex items-center gap-2 py-2.5">
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold">{option.label} ↔ Việt</p>
                      <p className="truncate text-xs text-stone-500 dark:text-stone-400">
                        {option.sourceNote}
                      </p>
                    </div>
                    <span
                      className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-medium ${
                        hasFullPack
                          ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-900 dark:text-emerald-200"
                          : "bg-stone-100 text-stone-600 dark:bg-stone-800 dark:text-stone-300"
                      }`}
                    >
                      {hasFullPack
                        ? "Đã cài gói"
                        : hasSample
                          ? "Có dữ liệu mẫu"
                          : "Chưa cài"}
                    </span>
                  </li>
                );
              })}
            </ul>
          </section>

          <section className="rounded-2xl border border-stone-200 bg-white p-4 dark:border-stone-800 dark:bg-stone-900">
            <h2 className="font-bold">Tải gói dữ liệu về máy</h2>
            <p className="mt-1 text-sm text-stone-500 dark:text-stone-400">
              App đọc file manifest JSON (danh sách gói + link tải + SHA-256), tải gói về,
              kiểm tra SHA-256 rồi mới cài vào máy để dùng offline. Các gói hiện tại là
              gói mẫu nhỏ để thử luồng tải; dữ liệu đầy đủ sẽ bổ sung sau.
            </p>
            <label className="mt-3 block text-xs font-semibold uppercase tracking-wide text-stone-500">
              URL manifest
            </label>
            <div className="mt-1 flex flex-col gap-2 sm:flex-row">
              <input
                value={manifestUrl}
                onChange={(e) => setManifestUrl(e.target.value)}
                className="min-w-0 flex-1 rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm outline-none focus:border-emerald-500 dark:border-stone-700 dark:bg-stone-950"
                placeholder="https://…/manifest.json"
              />
              <button
                className="shrink-0 rounded-xl bg-emerald-600 px-4 py-2 font-medium text-white disabled:opacity-50"
                onClick={handleFetchRemote}
                disabled={busy === "fetch"}
              >
                {busy === "fetch" ? "Đang tải…" : "Xem danh sách gói"}
              </button>
            </div>
            {remotePacks.length > 0 && (
              <ul className="mt-3 divide-y divide-stone-100 dark:divide-stone-800">
                {remotePacks.map((p) => {
                  const installed = packs.find((x) => x.id === p.id);
                  // Chỉ hiện "Cập nhật" khi bản trên mạng mới hơn thật;
                  // đã cài cùng/mới hơn thì nút "Đã cài" mờ, không bấm được.
                  const updateAvailable =
                    !!installed && hasPackUpdate(installed.version, p.version);
                  const upToDate = !!installed && !updateAvailable;
                  return (
                    <li key={p.id} className="flex items-center gap-2 py-2.5">
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-semibold">{p.name || p.id}</p>
                        <p className="text-xs text-stone-500 dark:text-stone-400">
                          {langPairLabel(p.langPair)} · v{p.version} ·{" "}
                          {p.entryCount.toLocaleString("vi-VN")} mục từ ·{" "}
                          {formatSize(p.sizeBytes)}
                          {installed ? ` · đã cài v${installed.version}` : ""}
                        </p>
                      </div>
                      <button
                        className={
                          upToDate
                            ? "flex shrink-0 cursor-default items-center gap-1.5 rounded-xl bg-stone-200 px-3 py-2 text-sm font-medium text-stone-500 dark:bg-stone-800 dark:text-stone-400"
                            : "flex shrink-0 items-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-2 text-sm font-medium text-white disabled:opacity-50"
                        }
                        onClick={() => handleDownload(p)}
                        disabled={upToDate || busy === `dl-${p.id}`}
                      >
                        {upToDate ? <Check size={15} /> : <Download size={15} />}
                        {busy === `dl-${p.id}`
                          ? "Đang tải…"
                          : upToDate
                            ? "Đã cài"
                            : updateAvailable
                              ? "Cập nhật"
                              : "Tải về"}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </main>
      )}
    </div>
  );
}
