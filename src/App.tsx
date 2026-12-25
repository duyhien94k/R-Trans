import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowLeftRight,
  BookOpen,
  Check,
  Clock,
  Download,
  FolderOpen,
  Languages,
  Layers,
  MessageCircle,
  Mic,
  Monitor,
  Moon,
  Package,
  RefreshCw,
  Search,
  Settings2,
  Star,
  Sun,
  Trash2,
  User,
  Volume2,
  X,
} from "lucide-react";
import {
  api,
  DEFAULT_MANIFEST_URL,
  OLD_MANIFEST_URL,
  desktopApi,
  flashcardApi,
  isTauri,
  type EntryDetail,
  type EntrySummary,
  type FavoriteItem,
  type HistoryItem,
  type PackInfo,
  type RemotePack,
} from "./api";
import FlashcardTab from "./FlashcardTab";
import QuickTranslate from "./QuickTranslate";
import TranslateTab, { TranslateSettings } from "./TranslateTab";
import WordDetail from "./WordDetail";
import { hasPackUpdate } from "./version";
import {
  LANGUAGE_OPTIONS,
  isLanguageCode,
  langPairLabel,
  sourceLocale,
  type LanguageCode,
} from "./languages";
import { listenOnce, speechRecognitionAvailable } from "./speech";
import { speakText } from "./tts";
import { VoicePacks } from "./VoicePacks";

type Tab = "dictionary" | "translate" | "flashcard" | "personal" | "history" | "settings";
type Direction = "both" | "toVi" | "fromVi";

const cardClass =
  "rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-[#111a33]";

function formatSize(bytes: number): string {
  if (!bytes) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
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
        className="rounded-full bg-blue-700 px-3 py-1.5 text-sm font-medium text-white shadow"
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
  const [tab, setTab] = useState<Tab>("dictionary");
  const [language, setLanguage] = useState<LanguageCode>("all");
  const [direction, setDirection] = useState<Direction>("both");
  const [query, setQuery] = useState("");
  const [suggestions, setSuggestions] = useState<EntrySummary[]>([]);
  const [showSuggest, setShowSuggest] = useState(false);
  const [results, setResults] = useState<EntrySummary[]>([]);
  const [searching, setSearching] = useState(false);
  const [searched, setSearched] = useState(false);
  const [detail, setDetail] = useState<EntryDetail | null>(null);
  const [wordOfDay, setWordOfDay] = useState<EntryDetail | null>(null);
  const [packs, setPacks] = useState<PackInfo[]>([]);
  const [remotePacks, setRemotePacks] = useState<RemotePack[]>([]);
  const [remoteLoading, setRemoteLoading] = useState(false);
  const [remoteError, setRemoteError] = useState("");
  const [manifestUrl, setManifestUrl] = useState(DEFAULT_MANIFEST_URL);
  const [downloadProgress, setDownloadProgress] = useState<Record<string, number>>({});
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [favorites, setFavorites] = useState<FavoriteItem[]>([]);
  const [themeMode, setThemeMode] = useState<"auto" | "light" | "dark">("auto");
  const [dark, setDark] = useState(false);
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState("");
  const [sharedText, setSharedText] = useState("");
  const [sharedNonce, setSharedNonce] = useState(0);
  const [phraseNonce, setPhraseNonce] = useState(0);
  const [flashcardSignal, setFlashcardSignal] = useState(0);
  const [listening, setListening] = useState(false);
  const [installPrompt, setInstallPrompt] = useState<Event | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const flashTimerRef = useRef<number | null>(null);
  const micAvailable = speechRecognitionAvailable();

  const flash = useCallback((msg: string) => {
    setMessage(msg);
    if (flashTimerRef.current !== null) {
      window.clearTimeout(flashTimerRef.current);
    }
    flashTimerRef.current = window.setTimeout(() => {
      setMessage("");
      flashTimerRef.current = null;
    }, 4500);
  }, []);

  const applyDarkClass = useCallback((isDark: boolean) => {
    setDark(isDark);
    document.documentElement.classList.toggle("dark", isDark);
    // Favicon đổi theo theme: icon nền trắng (sáng) / xanh đậm (tối).
    const link = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
    if (link) link.href = isDark ? "./icon-dark.png" : "./icon-light.png";
    const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    if (meta) meta.content = isDark ? "#0a1128" : "#1d4ed8";
  }, []);

  const chooseTheme = useCallback(
    (mode: "auto" | "light" | "dark") => {
      setThemeMode(mode);
      const isDark =
        mode === "dark" ||
        (mode === "auto" && window.matchMedia("(prefers-color-scheme: dark)").matches);
      applyDarkClass(isDark);
      api.setSetting("theme", mode).catch(() => {});
    },
    [applyDarkClass],
  );

  // Theo dõi thay đổi giao diện hệ thống khi đang ở chế độ Tự động.
  useEffect(() => {
    if (themeMode !== "auto") return;
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    applyDarkClass(mq.matches);
    const onChange = (e: MediaQueryListEvent) => applyDarkClass(e.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, [themeMode, applyDarkClass]);

  const loadRemotePacks = useCallback(async (url: string) => {
    setRemoteLoading(true);
    setRemoteError("");
    try {
      const remote = await api.fetchRemotePacks(url.trim());
      setRemotePacks(remote);
    } catch (e) {
      setRemoteError(e instanceof Error ? e.message : String(e));
    } finally {
      setRemoteLoading(false);
    }
  }, []);

  const refreshSideData = useCallback(async () => {
    const [p, h, f] = await Promise.all([api.listPacks(), api.listHistory(), api.listFavorites()]);
    setPacks(p);
    setHistory(h);
    setFavorites(f);
  }, []);

  useEffect(() => {
    refreshSideData().catch((e) => flash(String(e)));
    api.getSetting("theme").then((t) => {
      const mode: "auto" | "light" | "dark" =
        t === "light" || t === "dark" || t === "auto" ? t : "auto";
      setThemeMode(mode);
      applyDarkClass(
        mode === "dark" ||
          (mode === "auto" && window.matchMedia("(prefers-color-scheme: dark)").matches),
      );
    });
    api.getSetting("manifest_url").then((u) => {
      const targetUrl = u && u !== OLD_MANIFEST_URL ? u : DEFAULT_MANIFEST_URL;
      setManifestUrl(targetUrl);
      void loadRemotePacks(targetUrl);
    });
    api.getSetting("language").then((saved) => {
      if (isLanguageCode(saved)) setLanguage(saved);
    });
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
    const onInstall = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e);
    };
    window.addEventListener("beforeinstallprompt", onInstall);
    const win = window as unknown as { __rtransOpenTab?: (t: string) => void };
    win.__rtransOpenTab = (t: string) => {
      if (t === "translate" || t === "dictionary" || t === "flashcard" || t === "personal") {
        setTab(t);
      }
    };
    return () => {
      window.removeEventListener("focus", checkShared);
      document.removeEventListener("visibilitychange", checkShared);
      window.removeEventListener("beforeinstallprompt", onInstall);
      delete win.__rtransOpenTab;
    };
  }, [refreshSideData, flash, applyDarkClass, loadRemotePacks]);

  // Nhận % tải gói dữ liệu theo thời gian thực từ Rust backend (Android/PC).
  useEffect(() => {
    if (!isTauri) return;
    let unlisten: (() => void) | undefined;
    void import("@tauri-apps/api/event")
      .then(({ listen }) =>
        listen<{ packId: string; percent: number }>("pack-download-progress", (event) => {
          const { packId, percent } = event.payload;
          setDownloadProgress((prev) => ({ ...prev, [packId]: percent }));
        }),
      )
      .then((fn) => {
        unlisten = fn;
      })
      .catch(() => {});
    return () => {
      unlisten?.();
    };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setTab("dictionary");
        searchRef.current?.focus();
        searchRef.current?.select();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Từ của ngày theo nhóm ngôn ngữ đang chọn (từ gói đã cài).
  useEffect(() => {
    api.wordOfDay(language).then(setWordOfDay).catch(() => setWordOfDay(null));
  }, [language, packs.length]);

  const chooseLanguage = (code: LanguageCode) => {
    setLanguage(code);
    setDetail(null);
    api.setSetting("language", code).catch(() => {});
  };

  const toggleTheme = () => {
    const next: "auto" | "light" | "dark" =
      themeMode === "auto" ? "light" : themeMode === "light" ? "dark" : "auto";
    chooseTheme(next);
  };

  const directionFilter = useCallback(
    (items: EntrySummary[]) =>
      direction === "both"
        ? items
        : items.filter((i) =>
            direction === "toVi" ? i.langPair.endsWith("-vi") : i.langPair.startsWith("vi-"),
          ),
    [direction],
  );

  const runSearch = useCallback(
    async (q: string, isCancelled: () => boolean) => {
      setSearching(true);
      try {
        const res = await api.search(q, 30, language);
        if (isCancelled()) return;
        const filtered = directionFilter(res);
        setResults(filtered);
        setSuggestions(filtered.slice(0, 8));
        setSearched(true);
      } catch (e) {
        if (!isCancelled()) flash(String(e));
      } finally {
        if (!isCancelled()) setSearching(false);
      }
    },
    [language, directionFilter, flash],
  );

  useEffect(() => {
    if (!query.trim()) {
      setSuggestions([]);
      setResults([]);
      setSearching(false);
      setSearched(false);
      return;
    }
    let cancelled = false;
    setSearching(true);
    const timer = window.setTimeout(() => {
      void runSearch(query, () => cancelled);
    }, 180);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [query, runSearch]);

  const openEntry = useCallback(
    async (packId: string, entryId: number) => {
      setShowSuggest(false);
      try {
        const entry = await api.getEntry(packId, entryId);
        if (!entry) {
          flash("Không tìm thấy mục từ (pack có thể đã bị xoá).");
          return;
        }
        setDetail(entry);
        setTab("dictionary");
        refreshSideData().catch(() => {});
      } catch (e) {
        flash(String(e));
      }
    },
    [flash, refreshSideData],
  );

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

  const addFlashcard = async (entry: EntryDetail) => {
    try {
      await flashcardApi.add({
        front: entry.headword,
        back: entry.meanings.join("; "),
        phonetic: entry.phonetic,
        langPair: entry.langPair,
        example: entry.examples[0] ?? "",
      });
      setFlashcardSignal(Date.now());
      flash(`Đã thêm “${entry.headword}” vào flashcard.`);
    } catch (e) {
      flash(String(e));
    }
  };

  const searchWord = (word: string) => {
    setQuery(word);
    setTab("dictionary");
    setDetail(null);
  };

  const listenSearch = () => {
    const locale =
      LANGUAGE_OPTIONS.find((o) => o.code === language)?.locale ?? "vi-VN";
    setListening(true);
    listenOnce(locale, (text) => setQuery(text), flash, () => setListening(false));
  };

  const handleDownload = async (pack: RemotePack) => {
    setBusy(`dl-${pack.id}`);
    setDownloadProgress((prev) => ({ ...prev, [pack.id]: 0 }));
    try {
      const installed = await api.downloadPack(manifestUrl.trim(), pack.id, (pct) => {
        setDownloadProgress((prev) => ({ ...prev, [pack.id]: pct }));
      });
      flash(`Đã cài "${installed.name}" (${installed.entryCount} mục từ).`);
      await refreshSideData();
    } catch (e) {
      flash(String(e));
    } finally {
      setBusy("");
      setDownloadProgress((prev) => {
        const next = { ...prev };
        delete next[pack.id];
        return next;
      });
    }
  };

  const handleImport = async () => {
    if (!isTauri) {
      flash("Bản PWA tải gói từ danh sách phía trên; import file chỉ có trong app PC/Android.");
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
    if (!window.confirm(`Xoá gói "${pack.name}" khỏi máy? Lịch sử/yêu thích/flashcard vẫn giữ.`)) return;
    try {
      await api.deletePack(pack.id);
      if (detail?.packId === pack.id) setDetail(null);
      flash(`Đã xoá gói "${pack.name}".`);
      await refreshSideData();
    } catch (e) {
      flash(String(e));
    }
  };

  const logo = dark ? "./logo-dark.png" : "./logo-light.png";
  const totalEntries = packs.reduce((sum, p) => sum + p.entryCount, 0);
  const langOption = LANGUAGE_OPTIONS.find((o) => o.code === language);

  const detailPanel = detail ? (
    <WordDetail
      detail={detail}
      flash={flash}
      onToggleFavorite={toggleFavorite}
      onAddFlashcard={addFlashcard}
      onSearchWord={searchWord}
    />
  ) : wordOfDay ? (
    <WordDetail
      detail={wordOfDay}
      flash={flash}
      onToggleFavorite={async () => {
        const nowFav = await api.toggleFavorite(wordOfDay.packId, wordOfDay.entryId, wordOfDay.headword);
        setWordOfDay({ ...wordOfDay, isFavorite: nowFav });
        refreshSideData().catch(() => {});
      }}
      onAddFlashcard={addFlashcard}
      onSearchWord={searchWord}
    />
  ) : (
    <div className="hidden rounded-2xl border border-dashed border-slate-300 p-8 text-center text-sm text-slate-500 dark:border-slate-700 dark:text-slate-400 lg:block">
      Chọn một từ ở danh sách bên trái để xem nghĩa.
      <br />
      Gõ không dấu cũng được, vd <b>tu dien</b>, <b>may lanh</b>; tiếng Trung/Nhật/Hàn gõ
      pinyin/romaji/romanization cũng được, vd <b>ni hao</b>, <b>jisho</b>, <b>sajeon</b>.
    </div>
  );

  const packsSection = (
    <div className="space-y-3">
      <section className={cardClass}>
        <h3 className="font-bold">Gói đã cài trên máy (offline)</h3>
        {packs.length === 0 ? (
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Chưa có gói nào. Tải từ manifest bên dưới hoặc import file pack có sẵn.
          </p>
        ) : (
          <ul className="mt-2 divide-y divide-slate-100 dark:divide-slate-800">
            {packs.map((p) => (
              <li key={p.id} className="flex items-center gap-2 py-2.5">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold">{p.name || p.id}</p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {langPairLabel(p.langPair)} · v{p.version} ·{" "}
                    {p.entryCount.toLocaleString("vi-VN")} mục từ · {formatSize(p.sizeBytes)}
                  </p>
                </div>
                <button
                  className="rounded-lg p-2 text-red-600 hover:bg-red-50 dark:hover:bg-slate-800"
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
          className="mt-3 flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2 font-medium text-white disabled:opacity-50 dark:bg-slate-100 dark:text-slate-900"
          onClick={handleImport}
          disabled={busy === "import"}
        >
          <FolderOpen size={17} />
          {busy === "import" ? "Đang import…" : "Import file pack (.zip / .db) từ máy"}
        </button>
      </section>

      <section className={cardClass}>
        <h3 className="font-bold">Danh mục từ điển offline</h3>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          Mỗi ngôn ngữ là một gói tải riêng về máy (tra hai chiều với tiếng Việt), không cần
          tải hết. App không đóng gói sẵn dữ liệu để nhẹ máy; cần ngôn ngữ nào thì tải gói đó
          từ manifest bên dưới.
        </p>
        <ul className="mt-2 divide-y divide-slate-100 dark:divide-slate-800">
          {LANGUAGE_OPTIONS.filter((o) => o.code !== "all").map((option) => {
            const hasPack = packs.some(
              (p) => p.langPair === `${option.code}-vi` || p.langPair === `vi-${option.code}`,
            );
            return (
              <li key={option.code} className="flex items-center gap-2 py-2.5">
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">
                    {option.flag} {option.label} ↔ 🇻🇳 Việt
                  </p>
                  <p className="truncate text-xs text-slate-500 dark:text-slate-400">{option.sourceNote}</p>
                </div>
                <span
                  className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-medium ${
                    hasPack
                      ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-900 dark:text-emerald-200"
                      : "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300"
                  }`}
                >
                  {hasPack ? "Đã cài gói" : "Chưa cài"}
                </span>
              </li>
            );
          })}
        </ul>
      </section>

      <section className={cardClass}>
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-bold">Tải gói dữ liệu về máy</h3>
          <button
            className="flex shrink-0 items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-200 disabled:opacity-50 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
            onClick={() => void loadRemotePacks(manifestUrl)}
            disabled={remoteLoading}
            title="Làm mới danh sách gói"
          >
            <RefreshCw size={13} className={remoteLoading ? "animate-spin" : ""} />
            {remoteLoading ? "Đang tải…" : "Làm mới"}
          </button>
        </div>
        {remoteLoading && remotePacks.length === 0 && (
          <p className="mt-3 text-sm text-slate-500 dark:text-slate-400">
            Đang tải danh sách gói dữ liệu…
          </p>
        )}
        {!remoteLoading && remoteError && remotePacks.length === 0 && (
          <div className="mt-3 flex flex-wrap items-center gap-2 text-sm text-red-600 dark:text-red-400">
            <span className="min-w-0 flex-1">{remoteError}</span>
            <button
              className="shrink-0 rounded-lg bg-blue-700 px-3 py-1.5 text-xs font-medium text-white"
              onClick={() => void loadRemotePacks(manifestUrl)}
            >
              Thử lại
            </button>
          </div>
        )}
        {remotePacks.length > 0 && (
          <ul className="mt-2 divide-y divide-slate-100 dark:divide-slate-800">
            {remotePacks.map((p) => {
              const installed = packs.find((x) => x.id === p.id);
              const updateAvailable = !!installed && hasPackUpdate(installed.version, p.version);
              const upToDate = !!installed && !updateAvailable;
              const isDownloading = busy === `dl-${p.id}`;
              const pct = downloadProgress[p.id] ?? 0;
              return (
                <li key={p.id} className="flex items-center gap-2 py-2.5">
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold">{p.name || p.id}</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {langPairLabel(p.langPair)} · v{p.version} ·{" "}
                      {p.entryCount.toLocaleString("vi-VN")} mục từ · {formatSize(p.sizeBytes)}
                      {installed ? ` · đã cài v${installed.version}` : ""}
                    </p>
                    {(p.source || p.license) && (
                      <p className="text-xs text-slate-400 dark:text-slate-500">
                        Nguồn: {p.source} · Giấy phép: {p.license}
                      </p>
                    )}
                  </div>
                  <button
                    className={
                      upToDate
                        ? "flex shrink-0 cursor-default items-center gap-1.5 rounded-xl bg-slate-200 px-3 py-2 text-sm font-medium text-slate-500 dark:bg-slate-800 dark:text-slate-400"
                        : `relative flex min-w-[116px] shrink-0 items-center justify-center overflow-hidden rounded-xl px-3 py-2 text-sm font-semibold text-white transition-colors ${
                            isDownloading
                              ? "cursor-wait bg-blue-300 dark:bg-blue-950"
                              : "bg-blue-700 hover:bg-blue-800"
                          }`
                    }
                    onClick={() => handleDownload(p)}
                    disabled={upToDate || isDownloading}
                  >
                    {isDownloading && (
                      <span
                        className="absolute inset-y-0 left-0 bg-blue-600 transition-all duration-150 ease-out"
                        style={{ width: `${Math.max(4, pct)}%` }}
                        aria-hidden
                      />
                    )}
                    <span className="relative z-10 flex items-center gap-1.5">
                      {upToDate ? <Check size={15} /> : <Download size={15} />}
                      {isDownloading
                        ? pct >= 99
                          ? "Đang cài…"
                          : `Đang tải ${pct}%`
                        : upToDate
                          ? "Đã cài"
                          : updateAvailable
                            ? "Cập nhật"
                            : "Tải về"}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );

  const historySection = (
    <div className="space-y-3">
      <section className={cardClass}>
        <h3 className="font-bold">Yêu thích</h3>
        {favorites.length === 0 ? (
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Chưa có từ yêu thích. Mở một từ rồi bấm Yêu thích để lưu.
          </p>
        ) : (
          <ul className="mt-2 divide-y divide-slate-100 dark:divide-slate-800">
            {favorites.map((f) => (
              <li key={`${f.packId}-${f.entryId}`}>
                <button
                  className="flex w-full items-center gap-2 py-2.5 text-left hover:text-blue-700 dark:hover:text-sky-300"
                  onClick={() => openEntry(f.packId, f.entryId)}
                >
                  <Star size={15} className="fill-amber-400 text-amber-400" />
                  <span className="font-semibold">{f.headword}</span>
                  <span className="text-xs text-slate-400">{f.packId}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className={cardClass}>
        <div className="flex items-center gap-2">
          <h3 className="flex-1 font-bold">Lịch sử tra cứu</h3>
          {history.length > 0 && (
            <button
              className="flex items-center gap-1 rounded-lg px-2 py-1 text-sm font-medium text-red-600 hover:bg-red-50 dark:hover:bg-slate-800"
              onClick={async () => {
                await api.clearHistory();
                refreshSideData().catch(() => {});
              }}
            >
              <Trash2 size={14} /> Xóa lịch sử
            </button>
          )}
        </div>
        {history.length === 0 ? (
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Chưa tra từ nào.</p>
        ) : (
          <ul className="mt-2 divide-y divide-slate-100 dark:divide-slate-800">
            {history.map((h) => (
              <li key={`${h.packId}-${h.entryId}`}>
                <button
                  className="flex w-full items-baseline gap-2 py-2.5 text-left hover:text-blue-700 dark:hover:text-sky-300"
                  onClick={() => openEntry(h.packId, h.entryId)}
                >
                  <span className="font-semibold">{h.headword}</span>
                  <span className="text-xs text-slate-400">
                    {new Date(h.searchedAt * 1000).toLocaleString("vi-VN")}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );

  const settingsSection = (
    <div className="space-y-3">
      <section className={cardClass}>
        <h3 className="font-bold">Giao diện</h3>
        <div className="mt-2 flex flex-wrap gap-2">
          <button
            onClick={() => chooseTheme("auto")}
            className={`flex items-center gap-1.5 rounded-xl px-4 py-2 font-medium ${
              themeMode === "auto" ? "bg-blue-700 text-white" : "bg-slate-100 dark:bg-slate-800"
            }`}
          >
            <Monitor size={16} /> Tự động
          </button>
          <button
            onClick={() => chooseTheme("light")}
            className={`flex items-center gap-1.5 rounded-xl px-4 py-2 font-medium ${
              themeMode === "light" ? "bg-blue-700 text-white" : "bg-slate-100 dark:bg-slate-800"
            }`}
          >
            <Sun size={16} /> Sáng
          </button>
          <button
            onClick={() => chooseTheme("dark")}
            className={`flex items-center gap-1.5 rounded-xl px-4 py-2 font-medium ${
              themeMode === "dark" ? "bg-blue-700 text-white" : "bg-slate-100 dark:bg-slate-800"
            }`}
          >
            <Moon size={16} /> Tối
          </button>
        </div>
        <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
          {themeMode === "auto"
            ? `Đang theo hệ thống (${dark ? "tối" : "sáng"}). Logo và icon tự đổi theo giao diện.`
            : "Logo và icon tự đổi theo giao diện sáng/tối. Dữ liệu lưu trên máy này, không cần tài khoản."}
        </p>
      </section>
      {packsSection}
      <VoicePacks flash={flash} />
      <TranslateSettings flash={flash} />
    </div>
  );

  const mobileTabs: { id: Tab; label: string; icon: typeof BookOpen }[] = [
    { id: "dictionary", label: "Từ điển", icon: BookOpen },
    { id: "translate", label: "Dịch thuật", icon: Languages },
    { id: "flashcard", label: "Flashcard", icon: Layers },
    { id: "personal", label: "Cá nhân", icon: User },
  ];
  const desktopTabs: { id: Tab; label: string; icon: typeof BookOpen }[] = [
    { id: "dictionary", label: "Từ điển", icon: BookOpen },
    { id: "translate", label: "Dịch thuật", icon: Languages },
    { id: "flashcard", label: "Flashcard", icon: Layers },
    { id: "history", label: "Lịch sử", icon: Clock },
    { id: "settings", label: "Cài đặt", icon: Settings2 },
  ];
  const activeMobileTab: Tab =
    tab === "history" || tab === "settings" ? "personal" : tab;

  return (
    <div className="app-shell mx-auto flex min-h-dvh w-full max-w-[1400px]">
      {/* Sidebar desktop */}
      <aside className="sticky top-0 hidden h-dvh w-60 shrink-0 flex-col border-r border-slate-200 px-4 py-5 dark:border-slate-800 md:flex">
        <img src={logo} alt="R-Trans — Dictionary & Translation" className="w-44 max-w-full" />
        <nav className="mt-6 space-y-1">
          {desktopTabs.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              onClick={() => setTab(id)}
              className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left font-medium ${
                tab === id || (id === "settings" && tab === "personal")
                  ? "bg-blue-50 text-blue-800 dark:bg-slate-800 dark:text-sky-200"
                  : "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
              }`}
            >
              <Icon size={19} />
              {label}
              {id === "settings" && packs.length > 0 && (
                <span className="ml-auto text-xs opacity-70">{packs.length} gói</span>
              )}
            </button>
          ))}
        </nav>
        <div className="mt-auto space-y-2">
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {totalEntries.toLocaleString("vi-VN")} mục từ offline · {packs.length} gói đã cài
          </p>
          <button
            onClick={toggleTheme}
            className="flex w-full items-center gap-2 rounded-xl bg-slate-100 px-3 py-2 text-sm font-medium dark:bg-slate-800"
          >
            {themeMode === "auto" ? (
              <Monitor size={16} />
            ) : dark ? (
              <Moon size={16} />
            ) : (
              <Sun size={16} />
            )}
            Giao diện: {themeMode === "auto" ? "Tự động" : dark ? "Tối" : "Sáng"}
          </button>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col px-3 pb-24 pt-3 sm:px-4 md:pb-6">
        {/* Header mobile */}
        <header className="flex items-center gap-2 md:hidden">
          <img src={logo} alt="R-Trans — Dictionary & Translation" className="h-10 w-auto" />
          <span className="flex-1" />
          <button
            className="flex items-center gap-1.5 rounded-lg bg-slate-100 px-2.5 py-2 text-sm font-medium dark:bg-slate-800"
            onClick={toggleTheme}
            aria-label="Đổi giao diện tự động/sáng/tối"
          >
            {themeMode === "auto" ? (
              <Monitor size={16} />
            ) : dark ? (
              <Moon size={16} />
            ) : (
              <Sun size={16} />
            )}
            {themeMode === "auto" ? "Tự động" : dark ? "Tối" : "Sáng"}
          </button>
        </header>

        {!isTauri && installPrompt && (
          <button
            className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl bg-blue-50 px-3 py-2 text-sm font-semibold text-blue-800 dark:bg-slate-800 dark:text-sky-200"
            onClick={async () => {
              const prompt = installPrompt as unknown as { prompt: () => Promise<void> };
              await prompt.prompt().catch(() => {});
              setInstallPrompt(null);
            }}
          >
            <Download size={15} /> Cài đặt ứng dụng PWA
          </button>
        )}

        {message && (
          <div className="mt-3 rounded-xl bg-slate-900 px-3 py-2 text-sm text-white dark:bg-slate-100 dark:text-slate-900">
            {message}
          </div>
        )}

        <div className="mt-3 min-w-0 flex-1">
          {tab === "dictionary" && (
            <main className="grid gap-3 lg:grid-cols-[minmax(340px,420px)_1fr]">
              <section className={detail ? "hidden lg:block" : ""}>
                <div className="relative">
                  <Search
                    size={18}
                    className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
                  />
                  <input
                    ref={searchRef}
                    type="text"
                    enterKeyHint="search"
                    value={query}
                    onChange={(e) => {
                      setQuery(e.target.value);
                      setShowSuggest(true);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && query.trim()) {
                        e.preventDefault();
                        setShowSuggest(false);
                        void runSearch(query, () => false);
                      }
                    }}
                    onFocus={() => setShowSuggest(true)}
                    onBlur={() => window.setTimeout(() => setShowSuggest(false), 150)}
                    placeholder="Nhập từ, cụm từ cần tra… (Ctrl+K)"
                    className="w-full rounded-xl border border-slate-300 bg-white py-2.5 pl-10 pr-10 text-base outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-100 dark:border-slate-700 dark:bg-[#111a33] dark:focus:ring-blue-950"
                  />
                  {query && (
                    <button
                      className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full p-1 hover:bg-slate-100 dark:hover:bg-slate-800"
                      onClick={() => setQuery("")}
                      aria-label="Xoá ô tìm"
                    >
                      <X size={16} />
                    </button>
                  )}
                  {showSuggest && suggestions.length > 0 && (
                    <ul className="absolute inset-x-0 top-full z-30 mt-1 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-lg dark:border-slate-700 dark:bg-[#111a33]">
                      {suggestions.map((s) => (
                        <li key={`${s.packId}-${s.entryId}`}>
                          <button
                            className="flex w-full items-baseline gap-2 px-3 py-2 text-left hover:bg-blue-50 dark:hover:bg-slate-800"
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() => openEntry(s.packId, s.entryId)}
                          >
                            <span className="font-semibold">{s.headword}</span>
                            <span className="shrink-0 rounded-full bg-slate-100 px-1.5 py-0.5 text-[11px] text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                              {langPairLabel(s.langPair)}
                            </span>
                            <span className="truncate text-sm text-slate-500">{s.preview}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                <div className="mt-2 flex items-center gap-2">
                  <select
                    value={language}
                    onChange={(e) => chooseLanguage(e.target.value as LanguageCode)}
                    aria-label="Ngôn ngữ từ điển"
                    className="min-w-0 flex-1 rounded-xl border border-slate-300 bg-white px-2 py-2 text-sm outline-none focus:border-blue-600 dark:border-slate-700 dark:bg-[#111a33]"
                  >
                    {LANGUAGE_OPTIONS.map((o) => (
                      <option key={o.code} value={o.code}>
                        {o.flag} {o.label}
                      </option>
                    ))}
                  </select>
                  <button
                    className="shrink-0 rounded-full bg-blue-700 p-2 text-white hover:bg-blue-800 disabled:opacity-40"
                    disabled={language === "all"}
                    onClick={() =>
                      setDirection(direction === "toVi" ? "fromVi" : direction === "fromVi" ? "both" : "toVi")
                    }
                    aria-label="Đảo chiều tra cứu"
                    title="Đảo chiều: hai chiều → ngoại ngữ sang Việt → Việt sang ngoại ngữ"
                  >
                    <ArrowLeftRight size={16} />
                  </button>
                  <span className="flex min-w-0 flex-1 items-center justify-center gap-1 rounded-xl border border-slate-300 bg-white px-2 py-2 text-sm dark:border-slate-700 dark:bg-[#111a33]">
                    🇻🇳 Tiếng Việt
                  </span>
                </div>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  {language === "all"
                    ? "Tra tất cả ngôn ngữ, hai chiều với tiếng Việt."
                    : direction === "both"
                      ? `${langOption?.label} ↔ Việt (hai chiều)`
                      : direction === "toVi"
                        ? `${langOption?.label} → Việt`
                        : `Việt → ${langOption?.label}`}
                </p>

                <div className="mt-3 grid grid-cols-4 gap-2">
                  {micAvailable && (
                    <button
                      onClick={listenSearch}
                      disabled={listening}
                      className="flex flex-col items-center gap-1 rounded-2xl bg-white px-1 py-3 text-xs font-medium shadow-sm ring-1 ring-slate-200 hover:bg-blue-50 dark:bg-[#111a33] dark:ring-slate-800 dark:hover:bg-slate-800"
                    >
                      <Mic size={21} className="text-blue-700 dark:text-sky-300" />
                      {listening ? "Đang nghe…" : "Giọng nói"}
                    </button>
                  )}
                  <button
                    onClick={() => {
                      setTab("translate");
                      setPhraseNonce(Date.now());
                    }}
                    className="flex flex-col items-center gap-1 rounded-2xl bg-white px-1 py-3 text-xs font-medium shadow-sm ring-1 ring-slate-200 hover:bg-blue-50 dark:bg-[#111a33] dark:ring-slate-800 dark:hover:bg-slate-800"
                  >
                    <MessageCircle size={21} className="text-blue-700 dark:text-sky-300" />
                    Hội thoại
                  </button>
                  <button
                    onClick={() => setTab("flashcard")}
                    className="flex flex-col items-center gap-1 rounded-2xl bg-white px-1 py-3 text-xs font-medium shadow-sm ring-1 ring-slate-200 hover:bg-blue-50 dark:bg-[#111a33] dark:ring-slate-800 dark:hover:bg-slate-800"
                  >
                    <Layers size={21} className="text-blue-700 dark:text-sky-300" />
                    Flashcard
                  </button>
                  <button
                    onClick={() => setTab(window.innerWidth >= 768 ? "settings" : "personal")}
                    className="flex flex-col items-center gap-1 rounded-2xl bg-white px-1 py-3 text-xs font-medium shadow-sm ring-1 ring-slate-200 hover:bg-blue-50 dark:bg-[#111a33] dark:ring-slate-800 dark:hover:bg-slate-800"
                  >
                    <Package size={21} className="text-blue-700 dark:text-sky-300" />
                    Gói dữ liệu
                  </button>
                </div>

                <div className="mt-3 space-y-3">
                  {packs.length === 0 && (
                    <div className="flex items-center gap-2 rounded-2xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/50 dark:text-amber-200">
                      <span className="min-w-0 flex-1">
                        Chưa tải gói từ điển đầy đủ (đang dùng dữ liệu mẫu ít từ).
                      </span>
                      <button
                        className="shrink-0 rounded-lg bg-blue-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-800"
                        onClick={() => setTab(window.innerWidth >= 768 ? "settings" : "personal")}
                      >
                        Tải gói
                      </button>
                    </div>
                  )}
                  {!query.trim() ? (
                    <div className="space-y-3">
                      {wordOfDay && (
                        <section className={cardClass}>
                          <h3 className="text-sm font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                            Từ của ngày
                          </h3>
                          <div className="mt-1 flex items-start gap-2">
                            <div className="min-w-0 flex-1">
                              <p className="text-xl font-bold">
                                {wordOfDay.headword}{" "}
                                {wordOfDay.phonetic && (
                                  <span className="text-sm font-normal text-slate-400">{wordOfDay.phonetic}</span>
                                )}
                              </p>
                              <p className="text-sm text-slate-600 dark:text-slate-300">
                                {wordOfDay.pos ? `(${wordOfDay.pos}) · ` : ""}
                                {wordOfDay.meanings.join("; ")}
                              </p>
                              {wordOfDay.examples[0] && (
                                <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                                  Ví dụ: {wordOfDay.examples[0]}
                                </p>
                              )}
                            </div>
                          </div>
                          <div className="mt-2 flex gap-2">
                            <button
                              className="flex items-center gap-1 rounded-lg px-2 py-1.5 text-sm font-medium text-blue-700 hover:bg-blue-50 dark:text-sky-300 dark:hover:bg-slate-800"
                              onClick={() =>
                                speakText(wordOfDay.headword, sourceLocale(wordOfDay.langPair), flash)
                              }
                            >
                              <Volume2 size={15} /> Nghe
                            </button>
                            <button
                              className="rounded-lg bg-slate-100 px-3 py-1.5 text-sm font-medium dark:bg-slate-800"
                              onClick={() => openEntry(wordOfDay.packId, wordOfDay.entryId)}
                            >
                              Xem chi tiết
                            </button>
                            <button
                              className="rounded-lg bg-slate-100 px-3 py-1.5 text-sm font-medium dark:bg-slate-800"
                              onClick={() => addFlashcard(wordOfDay)}
                            >
                              + Lưu
                            </button>
                          </div>
                        </section>
                      )}
                      <section className={cardClass}>
                        <h3 className="font-bold">Thử tra</h3>
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {(langOption?.tryWords ?? []).map((word) => (
                            <button
                              key={word}
                              className="rounded-full bg-slate-100 px-3 py-1 text-sm hover:bg-blue-100 dark:bg-slate-800 dark:hover:bg-slate-700"
                              onClick={() => setQuery(word)}
                            >
                              {word}
                            </button>
                          ))}
                        </div>
                        {history.length > 0 && (
                          <>
                            <h3 className="mt-4 font-bold">Tra cứu gần đây</h3>
                            <ul className="mt-1">
                              {history.slice(0, 5).map((h) => (
                                <li key={`${h.packId}-${h.entryId}`}>
                                  <button
                                    className="py-1 text-left hover:text-blue-700 dark:hover:text-sky-300"
                                    onClick={() => openEntry(h.packId, h.entryId)}
                                  >
                                    • {h.headword}
                                  </button>
                                </li>
                              ))}
                            </ul>
                          </>
                        )}
                      </section>
                    </div>
                  ) : searching && results.length === 0 ? (
                    <p className={`${cardClass} text-sm text-slate-500 dark:text-slate-400`}>
                      Đang tra cứu “{query}”…
                    </p>
                  ) : searched && results.length === 0 ? (() => {
                    const neededPairs =
                      language === "all"
                        ? []
                        : direction === "toVi"
                          ? [`${language}-vi`]
                          : direction === "fromVi"
                            ? [`vi-${language}`]
                            : [`${language}-vi`, `vi-${language}`];
                    const hasRequiredPack =
                      packs.length > 0 &&
                      (neededPairs.length === 0 ||
                        packs.some((p) => neededPairs.includes(p.langPair)));
                    if (!hasRequiredPack) {
                      const label =
                        neededPairs.length === 1
                          ? langPairLabel(neededPairs[0])
                          : langOption?.label ?? "đầy đủ";
                      return (
                        <div className={cardClass}>
                          <p className="font-semibold">
                            Chưa tải gói từ điển {label}
                          </p>
                          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                            {packs.length === 0
                              ? "Hiện chỉ có vài chục từ mẫu. Hãy tải gói đầy đủ để tra được hầu hết từ vựng."
                              : `Gói ${label} chưa được tải về máy nên không tra được “${query}”.`}
                          </p>
                          <button
                            className="mt-3 rounded-xl bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800"
                            onClick={() => setTab(window.innerWidth >= 768 ? "settings" : "personal")}
                          >
                            Mở Gói dữ liệu
                          </button>
                        </div>
                      );
                    }
                    return (
                      <p className={cardClass}>
                        Không tìm thấy “{query}” trong các gói đã cài. Thử gõ ngắn hơn, đổi chiều
                        tra, hoặc tải thêm gói dữ liệu.
                      </p>
                    );
                  })() : (
                    <ul className="divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm dark:divide-slate-800 dark:border-slate-800 dark:bg-[#111a33]">
                      {results.map((r) => (
                        <li key={`${r.packId}-${r.entryId}`}>
                          <button
                            className={`w-full px-3 py-2.5 text-left hover:bg-blue-50 dark:hover:bg-slate-800 ${
                              detail?.packId === r.packId && detail?.entryId === r.entryId
                                ? "bg-blue-50 dark:bg-slate-800"
                                : ""
                            }`}
                            onClick={() => openEntry(r.packId, r.entryId)}
                          >
                            <span className="font-semibold">{r.headword}</span>{" "}
                            {r.phonetic && <span className="text-sm text-slate-400">{r.phonetic}</span>}{" "}
                            {r.pos && <span className="text-xs italic text-slate-400">{r.pos}</span>}{" "}
                            <span className="rounded-full bg-slate-100 px-1.5 py-0.5 text-[11px] text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                              {langPairLabel(r.langPair)}
                            </span>
                            <span className="block truncate text-sm text-slate-500 dark:text-slate-400">
                              {r.preview}
                            </span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </section>

              <section className={detail ? "" : "hidden lg:block"}>
                {detail && (
                  <button
                    className="mb-2 flex items-center gap-1 rounded-lg px-2 py-1.5 text-sm font-medium hover:bg-slate-100 dark:hover:bg-slate-800 lg:hidden"
                    onClick={() => setDetail(null)}
                  >
                    <ArrowLeft size={16} /> Quay lại danh sách
                  </button>
                )}
                <p className="mb-2 hidden text-sm font-semibold text-slate-500 dark:text-slate-400 lg:block">
                  {detail ? "Chi tiết từ" : "Từ của ngày"}
                </p>
                {detailPanel}
              </section>
            </main>
          )}

          {tab === "translate" && (
            <div className="grid items-start gap-3 xl:grid-cols-2">
              <TranslateTab
                flash={flash}
                initialText={sharedText}
                initialNonce={sharedNonce}
                phraseNonce={phraseNonce}
                onOpenSettings={() => setTab(window.innerWidth >= 768 ? "settings" : "personal")}
              />
              <section className="hidden xl:block">
                <p className="mb-2 text-sm font-semibold text-slate-500 dark:text-slate-400">
                  {detail ? "Chi tiết từ điển" : "Từ của ngày"}
                </p>
                {detailPanel}
              </section>
            </div>
          )}

          {tab === "flashcard" && (
            <FlashcardTab
              flash={flash}
              favorites={favorites}
              onOpenFavorite={openEntry}
              refreshSignal={flashcardSignal}
            />
          )}

          {tab === "personal" && (
            <main className="space-y-3">
              <h2 className="text-lg font-bold">Cá nhân</h2>
              <p className="-mt-2 text-sm text-slate-500 dark:text-slate-400">
                Cài đặt, gói dữ liệu, lịch sử và yêu thích lưu trên máy này — không cần tài khoản.
              </p>
              {historySection}
              {settingsSection}
            </main>
          )}

          {tab === "history" && (
            <main className="space-y-3">
              <h2 className="text-lg font-bold">Lịch sử</h2>
              {historySection}
            </main>
          )}

          {tab === "settings" && (
            <main className="space-y-3">
              <h2 className="text-lg font-bold">Cài đặt</h2>
              {settingsSection}
            </main>
          )}
        </div>
      </div>

      {/* Thanh dưới mobile */}
      <nav className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur dark:border-slate-800 dark:bg-[#0d1526]/95 md:hidden">
        <div className="grid grid-cols-4">
          {mobileTabs.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              onClick={() => setTab(id)}
              className={`flex min-w-0 flex-col items-center gap-0.5 px-1 py-2 text-xs font-medium ${
                activeMobileTab === id
                  ? "text-blue-700 dark:text-sky-300"
                  : "text-slate-500 dark:text-slate-400"
              }`}
              aria-current={activeMobileTab === id ? "page" : undefined}
            >
              <Icon size={21} />
              {label}
            </button>
          ))}
        </div>
      </nav>
    </div>
  );
}
