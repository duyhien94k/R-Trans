import { invoke } from "@tauri-apps/api/core";
// Dữ liệu mẫu chỉ dùng cho preview trên trình duyệt (không có lõi Rust).
// Trong app thật, pack mẫu được Rust cài vào thư mục dữ liệu lần đầu mở.
import sampleRaw from "../data/sample-multilingual.jsonl?raw";
import { matchesLanguage, type LanguageCode } from "./languages";
import { effectiveProvider, isOfflineOnly } from "./privacy";
import {
  defaultWebManifestUrl,
  deleteWebPack,
  downloadWebPack,
  fetchWebRemotePacks,
  listWebPacks,
  type WebPack,
} from "./webPacks";

export interface EntrySummary {
  packId: string;
  entryId: number;
  headword: string;
  phonetic: string;
  pos: string;
  preview: string;
  langPair: string;
}

export interface EntryDetail extends Omit<EntrySummary, "preview"> {
  meanings: string[];
  examples: string[];
  /** Dạng viết khác / cách đọc: pinyin, kana, romaji, romanization... */
  aliases: string[];
  synonyms: string[];
  antonyms: string[];
  wordFamily: string[];
  phrases: string[];
  isFavorite: boolean;
}

export interface PackInfo {
  id: string;
  name: string;
  langPair: string;
  version: string;
  entryCount: number;
  sizeBytes: number;
}

export interface RemotePack {
  id: string;
  name: string;
  langPair: string;
  version: string;
  entryCount: number;
  sizeBytes: number;
  url: string;
  sha256: string;
  /** Bản entries JSON cho PWA (app native bỏ qua). */
  entriesUrl?: string;
  entriesSha256?: string;
  source?: string;
  license?: string;
}

export interface HistoryItem {
  packId: string;
  entryId: number;
  headword: string;
  searchedAt: number;
}

export interface FavoriteItem {
  packId: string;
  entryId: number;
  headword: string;
  createdAt: number;
}

export const isTauri =
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

/** URL manifest mặc định: app native đọc release dữ liệu cố định `data`;
 *  PWA đọc manifest cùng trang (GitHub Releases chặn CORS với trình duyệt). */
export const DEFAULT_MANIFEST_URL = isTauri
  ? "https://github.com/duyhien94k/R-Trans/releases/download/data/manifest.json"
  : defaultWebManifestUrl();
/** URL placeholder cũ (trỏ release latest = preview APK) để tự di trú. */
export const OLD_MANIFEST_URL =
  "https://github.com/duyhien94k/R-Trans/releases/latest/download/manifest.json";

// ---------- Fallback preview trình duyệt (dữ liệu mẫu trong bộ nhớ) ----------
interface SampleEntry {
  headword: string;
  phonetic: string;
  pos: string;
  meanings: string[];
  examples: string[];
  aliases?: string[];
  synonyms?: string[];
  antonyms?: string[];
  word_family?: string[];
  phrases?: string[];
  lang_pair: string;
}

const sampleEntries: SampleEntry[] = sampleRaw
  .split("\n")
  .filter((l) => l.trim())
  .map((l) => JSON.parse(l) as SampleEntry);

export function normalize(text: string): string {
  return text
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .replace(/ß/g, "ss")
    .replace(/ẞ/g, "SS")
    .replace(/æ/g, "ae")
    .replace(/Æ/g, "AE")
    .replace(/œ/g, "oe")
    .replace(/Œ/g, "OE")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .normalize("NFC")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

interface IndexedEntry {
  packId: string;
  entryId: number;
  e: SampleEntry;
}

async function webEntries(): Promise<IndexedEntry[]> {
  const packs: WebPack[] = await listWebPacks();
  if (!packs.length)
    return sampleEntries.map((e, i) => ({
      packId: "sample-multilingual",
      entryId: i + 1,
      e,
    }));
  return packs.flatMap((pack) =>
    pack.entries.map((e, i) => ({ packId: pack.info.id, entryId: i + 1, e })),
  );
}

async function sampleSearch(
  query: string,
  limit: number,
  language: LanguageCode,
): Promise<EntrySummary[]> {
  const qLower = query.trim().toLowerCase();
  const q = normalize(query);
  if (!q) return [];
  const all = await webEntries();
  const scored = all
    .map(({ e, packId, entryId }) => {
      const hwLower = e.headword.toLowerCase();
      const norm = normalize(e.headword);
      const aliasNorms = (e.aliases ?? []).map(normalize);
      const body = normalize(
        [e.headword, e.phonetic, ...(e.aliases ?? []), ...e.meanings, ...e.examples].join(" "),
      );
      const rank =
        hwLower === qLower
          ? 0
          : norm === q || aliasNorms.includes(q)
            ? 1
            : norm.startsWith(q) || aliasNorms.some((a) => a.startsWith(q))
              ? 2
              : norm.includes(q) || aliasNorms.some((a) => a.includes(q))
                ? 3
                : body.includes(q)
                  ? 4
                  : 9;
      return { e, packId, entryId, rank };
    })
    .filter((x) => matchesLanguage(x.e.lang_pair, language))
    .filter((x) => x.rank < 9)
    .sort((a, b) => a.rank - b.rank || a.e.headword.length - b.e.headword.length)
    .slice(0, limit);
  return scored.map(({ e, packId, entryId }) => ({
    packId,
    entryId,
    headword: e.headword,
    phonetic: e.phonetic,
    pos: e.pos,
    preview: e.meanings[0] ?? "",
    langPair: e.lang_pair,
  }));
}

const lsGet = <T,>(key: string, fallback: T): T => {
  try {
    const v = localStorage.getItem(key);
    return v ? (JSON.parse(v) as T) : fallback;
  } catch {
    return fallback;
  }
};
const lsSet = (key: string, value: unknown) => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* bỏ qua */
  }
};

// ---------- API chính ----------
export const api = {
  async search(query: string, limit = 30, language: LanguageCode = "all"): Promise<EntrySummary[]> {
    if (!isTauri) return sampleSearch(query, limit, language);
    return invoke("search_entries", {
      query,
      limit,
      language: language === "all" ? null : language,
    });
  },
  async suggest(query: string, limit = 8, language: LanguageCode = "all"): Promise<EntrySummary[]> {
    if (!isTauri) return sampleSearch(query, limit, language);
    return invoke("suggest_entries", {
      query,
      limit,
      language: language === "all" ? null : language,
    });
  },
  async getEntry(packId: string, entryId: number): Promise<EntryDetail | null> {
    if (!isTauri) {
      const all = await webEntries();
      const hit = all.find((x) => x.packId === packId && x.entryId === entryId);
      const e = hit?.e;
      if (!e) return null;
      const favorites = lsGet<FavoriteItem[]>("td-favorites", []);
      const history = lsGet<HistoryItem[]>("td-history", []).filter(
        (h) => !(h.packId === packId && h.entryId === entryId),
      );
      history.unshift({
        packId,
        entryId,
        headword: e.headword,
        searchedAt: Math.floor(Date.now() / 1000),
      });
      lsSet("td-history", history.slice(0, 50));
      return {
        packId,
        entryId,
        headword: e.headword,
        phonetic: e.phonetic,
        pos: e.pos,
        meanings: e.meanings,
        examples: e.examples,
        aliases: e.aliases ?? [],
        synonyms: e.synonyms ?? [],
        antonyms: e.antonyms ?? [],
        wordFamily: e.word_family ?? [],
        phrases: e.phrases ?? [],
        langPair: e.lang_pair,
        isFavorite: favorites.some((f) => f.packId === packId && f.entryId === entryId),
      };
    }
    return invoke("get_entry", { packId, entryId });
  },
  async wordOfDay(language: LanguageCode = "all"): Promise<EntryDetail | null> {
    if (!isTauri) {
      const all = await webEntries();
      const pool = all.filter((x) => matchesLanguage(x.e.lang_pair, language));
      if (!pool.length) return null;
      const day = Math.floor(Date.now() / 86400000);
      const pick = pool[day % pool.length];
      return this.getEntry(pick.packId, pick.entryId);
    }
    return invoke("word_of_day", { language: language === "all" ? null : language });
  },
  async listPacks(): Promise<PackInfo[]> {
    if (!isTauri) return (await listWebPacks()).map((p) => p.info);
    return invoke("list_packs");
  },
  async fetchRemotePacks(manifestUrl: string): Promise<RemotePack[]> {
    if (!isTauri) return fetchWebRemotePacks(manifestUrl);
    return invoke("fetch_remote_packs", { manifestUrl });
  },
  async downloadPack(
    manifestUrl: string,
    packId: string,
    onProgress?: (percent: number) => void,
  ): Promise<PackInfo> {
    if (!isTauri) return downloadWebPack(manifestUrl, packId, onProgress);
    return invoke("download_pack", { manifestUrl, packId });
  },
  async importPack(path: string): Promise<PackInfo> {
    if (!isTauri) throw new Error("Bản PWA tải gói từ danh sách phía trên; import file chỉ có trong app PC/Android.");
    return invoke("import_pack", { path });
  },
  async deletePack(packId: string): Promise<void> {
    if (!isTauri) return deleteWebPack(packId);
    return invoke("delete_pack", { packId });
  },
  async listHistory(): Promise<HistoryItem[]> {
    if (!isTauri) return lsGet("td-history", []);
    return invoke("list_history", { limit: 50 });
  },
  async clearHistory(): Promise<void> {
    if (!isTauri) return lsSet("td-history", []);
    return invoke("clear_history");
  },
  async listFavorites(): Promise<FavoriteItem[]> {
    if (!isTauri) return lsGet("td-favorites", []);
    return invoke("list_favorites");
  },
  async toggleFavorite(packId: string, entryId: number, headword: string): Promise<boolean> {
    if (!isTauri) {
      const favorites = lsGet<FavoriteItem[]>("td-favorites", []);
      const exists = favorites.some((f) => f.packId === packId && f.entryId === entryId);
      lsSet(
        "td-favorites",
        exists
          ? favorites.filter((f) => !(f.packId === packId && f.entryId === entryId))
          : [{ packId, entryId, headword, createdAt: Math.floor(Date.now() / 1000) }, ...favorites],
      );
      return !exists;
    }
    return invoke("toggle_favorite", { packId, entryId, headword });
  },
  async getSetting(key: string): Promise<string | null> {
    if (!isTauri) {
      const v = lsGet<string | null>(`td-setting-${key}`, null);
      if (key === "manifest_url" && v?.includes("github.com/duyhien94k/R-Trans/releases"))
        return null;
      return v;
    }
    return invoke("get_setting", { key });
  },
  async setSetting(key: string, value: string): Promise<void> {
    if (!isTauri) return lsSet(`td-setting-${key}`, value);
    return invoke("set_setting", { key, value });
  },
};

// ---------- P1: Dịch văn bản ----------
export type TranslateLang = "vi" | "en-GB" | "en-US" | "zh" | "ja" | "ko";
export type TranslateProvider = "auto" | "offline" | "google" | "openai";

export interface TranslateConfig {
  provider: TranslateProvider;
  baseUrl: string;
  model: string;
  hasApiKey: boolean;
}

export interface TranslateResult {
  translated: string;
  sourceLang: string;
  targetLang: string;
  origin: "offline" | "online";
  providerLabel: string;
}

export interface WordbookItem {
  id: number;
  sourceText: string;
  translated: string;
  sourceLang: string;
  targetLang: string;
  origin: string;
  createdAt: number;
}

export function detectLanguage(text: string): TranslateLang {
  let kana = 0, hangul = 0, han = 0, viet = 0, latin = 0;
  for (const c of text) {
    const code = c.codePointAt(0) ?? 0;
    if ((code >= 0x3040 && code <= 0x30ff) || (code >= 0x31f0 && code <= 0x31ff)) kana++;
    else if ((code >= 0xac00 && code <= 0xd7a3) || (code >= 0x1100 && code <= 0x11ff)) hangul++;
    else if (code >= 0x4e00 && code <= 0x9fff) han++;
    else if (/[à-ỹÀ-ỸđĐăâêôơưĂÂÊÔƠƯ]/.test(c)) viet++;
    else if (/[a-zA-Z]/.test(c)) latin++;
  }
  if (kana) return "ja";
  if (hangul) return "ko";
  if (han) return "zh";
  if (viet) return "vi";
  if (latin) return "en-US";
  return "vi";
}

const onlineCode = (code: string) =>
  code === "en-GB" || code === "en-US" ? "en" : code === "zh" ? "zh-CN" : code;

async function previewTranslate(
  text: string,
  source: string,
  target: string,
): Promise<TranslateResult> {
  const sourceLang = source === "auto" ? detectLanguage(text) : source;
  const stored = lsGet<TranslateConfig>("td-translate-config", {
    provider: "auto",
    baseUrl: "https://api.openai.com/v1",
    model: "gpt-4o-mini",
    hasApiKey: false,
  });
  // Khóa Chỉ offline thắng mọi cấu hình nhà cung cấp.
  const config = { ...stored, provider: effectiveProvider(stored.provider, isOfflineOnly()) };
  // Offline: khớp đúng mục mẫu theo chiều ngôn ngữ.
  if (config.provider === "auto" || config.provider === "offline") {
    const pair =
      target === "vi" && sourceLang !== "vi"
        ? `${sourceLang}-vi`
        : sourceLang === "vi" && target !== "vi"
          ? `vi-${target}`
          : null;
    if (pair && text.trim().split(/\s+/).length <= 8) {
      const all = await webEntries();
      const hit = all
        .map((x) => x.e)
        .find((e) => e.lang_pair === pair && normalize(e.headword) === normalize(text));
      if (hit)
        return {
          translated: hit.meanings.join("; "),
          sourceLang,
          targetLang: target,
          origin: "offline",
          providerLabel: "Từ điển offline (gói đã tải trên máy)",
        };
    }
    if (config.provider === "offline")
      throw new Error("Không khớp mục nào trong gói offline đã tải.");
  }
  if (config.provider === "openai")
    throw new Error("Bản PWA chưa gọi OpenAI-compatible (khóa API lưu trong app PC/Android); dùng Google/MyMemory.");
  try {
    const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${onlineCode(sourceLang)}&tl=${onlineCode(target)}&dt=t&q=${encodeURIComponent(text)}`;
    const resp = await fetch(url);
    if (!resp.ok) throw new Error(`Google Dịch trả lỗi HTTP ${resp.status}`);
    const data = (await resp.json()) as unknown[][];
    const segments = (data[0] ?? []) as unknown[][];
    const translated = segments.map((s) => String(s[0] ?? "")).join("");
    if (!translated) throw new Error("Google Dịch trả kết quả rỗng.");
    return {
      translated,
      sourceLang,
      targetLang: target,
      origin: "online",
      providerLabel: "Google Dịch (online)",
    };
  } catch {
    // Dự phòng MyMemory (miễn phí, không cần khóa) khi Google 429/lỗi mạng.
    const parts: string[] = [];
    let rest = text;
    while (rest.length > 0) {
      if (rest.length <= 450) {
        parts.push(rest);
        break;
      }
      let cut = rest.lastIndexOf(" ", 450);
      if (cut < 225) cut = 450;
      parts.push(rest.slice(0, cut));
      rest = rest.slice(cut);
    }
    const translatedParts: string[] = [];
    for (const part of parts) {
      if (!part.trim()) {
        translatedParts.push(part);
        continue;
      }
      const mm = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(part)}&langpair=${onlineCode(sourceLang)}|${onlineCode(target)}`;
      const resp = await fetch(mm);
      if (!resp.ok) throw new Error("Google và MyMemory đều lỗi, kiểm tra mạng rồi thử lại.");
      const data = (await resp.json()) as { responseData?: { translatedText?: string } };
      const piece = data.responseData?.translatedText ?? "";
      if (!piece || piece.toUpperCase().includes("QUERY LENGTH LIMIT")) {
        throw new Error("MyMemory trả kết quả rỗng/giới hạn độ dài.");
      }
      translatedParts.push(piece);
    }
    return {
      translated: translatedParts.join(""),
      sourceLang,
      targetLang: target,
      origin: "online",
      providerLabel: "MyMemory (online, dự phòng khi Google lỗi)",
    };
  }
}

export const translateApi = {
  async getConfig(): Promise<TranslateConfig> {
    if (!isTauri)
      return lsGet("td-translate-config", {
        provider: "auto",
        baseUrl: "https://api.openai.com/v1",
        model: "gpt-4o-mini",
        hasApiKey: false,
      });
    return invoke("get_translate_config");
  },
  async setConfig(
    provider: TranslateProvider,
    baseUrl: string,
    model: string,
    apiKey: string | null,
  ): Promise<TranslateConfig> {
    if (!isTauri) {
      const config: TranslateConfig = {
        provider,
        baseUrl,
        model,
        hasApiKey: apiKey === null ? (await this.getConfig()).hasApiKey : apiKey !== "",
      };
      lsSet("td-translate-config", config);
      return config;
    }
    return invoke("set_translate_config", { provider, baseUrl, model, apiKey });
  },
  async translate(text: string, source: string, target: string): Promise<TranslateResult> {
    if (!isTauri) return previewTranslate(text, source, target);
    return invoke("translate_text", { text, source, target });
  },
  async testConnection(): Promise<string> {
    if (isOfflineOnly())
      throw new Error("Đang bật Chỉ offline nên không kiểm tra kết nối dịch online. Tắt Chỉ offline trong Cài đặt nếu muốn kiểm tra.");
    if (!isTauri) {
      const r = await previewTranslate("hello", "en-US", "vi");
      return `Kết nối OK — dịch thử "hello" → "${r.translated}"`;
    }
    return invoke("test_translate_connection");
  },
  async saveWordbook(
    sourceText: string,
    translated: string,
    sourceLang: string,
    targetLang: string,
    origin: string,
  ): Promise<number> {
    if (!isTauri) {
      const items = lsGet<WordbookItem[]>("td-wordbook", []);
      const id = Date.now();
      lsSet("td-wordbook", [
        { id, sourceText, translated, sourceLang, targetLang, origin, createdAt: Math.floor(id / 1000) },
        ...items,
      ]);
      return id;
    }
    return invoke("save_wordbook", { sourceText, translated, sourceLang, targetLang, origin });
  },
  async listWordbook(): Promise<WordbookItem[]> {
    if (!isTauri) return lsGet("td-wordbook", []);
    return invoke("list_wordbook");
  },
  async deleteWordbook(id: number): Promise<void> {
    if (!isTauri)
      return lsSet("td-wordbook", lsGet<WordbookItem[]>("td-wordbook", []).filter((i) => i.id !== id));
    return invoke("delete_wordbook", { id });
  },
};

// ---- P2/P3/P4: cài đặt PC, popup dịch nhanh, văn bản chia sẻ Android ----

export interface DesktopSettings {
  readHotkey: string;
  replaceHotkey: string;
  readTarget: string;
  replaceTarget: string;
  closeToTray: boolean;
  bubbleEnabled: boolean;
  autostart: boolean;
  trayAvailable: boolean;
  isDesktop: boolean;
}

export interface QuickPayload {
  text: string;
  mode: "read" | "replace";
  target: string;
  editable: boolean | null;
  source: string;
  notice: string | null;
}

export const isAndroid = /Android/i.test(navigator.userAgent);

export const desktopApi = {
  async getSettings(): Promise<DesktopSettings | null> {
    if (!isTauri) return null;
    return invoke("get_desktop_settings");
  },
  async setSettings(settings: DesktopSettings): Promise<DesktopSettings> {
    return invoke("set_desktop_settings", { settings });
  },
  async getPendingQuick(): Promise<QuickPayload | null> {
    if (!isTauri) return null;
    return invoke("get_pending_quick");
  },
  async closeQuick(): Promise<void> {
    if (isTauri) return invoke("close_quick");
  },
  async replaceSelection(translated: string): Promise<string> {
    return invoke("replace_selection", { translated });
  },
  async getPendingSharedText(): Promise<string | null> {
    if (!isTauri) return null;
    return invoke("get_pending_shared_text");
  },
  async getBubbleEnabled(): Promise<boolean> {
    if (!isTauri) return false;
    return invoke("get_bubble_enabled");
  },
  async setBubbleEnabled(enabled: boolean): Promise<void> {
    if (isTauri) return invoke("set_bubble_enabled", { enabled });
  },
};

// ---------- Flashcard ôn lặp lại ----------
export interface Flashcard {
  id: number;
  front: string;
  back: string;
  phonetic: string;
  langPair: string;
  example: string;
  level: number;
  dueAt: number;
  lapses: number;
  createdAt: number;
}

const REVIEW_DAYS = [1, 3, 7, 14, 30, 60];

export const flashcardApi = {
  async list(): Promise<Flashcard[]> {
    if (!isTauri) return lsGet<Flashcard[]>("td-flashcards", []);
    return invoke("list_flashcards");
  },
  async add(card: Omit<Flashcard, "id" | "level" | "dueAt" | "lapses" | "createdAt">): Promise<number> {
    if (!isTauri) {
      const cards = lsGet<Flashcard[]>("td-flashcards", []);
      const existing = cards.find((c) => c.front === card.front && c.langPair === card.langPair);
      if (existing) {
        lsSet("td-flashcards", cards.map((c) => (c.id === existing.id ? { ...c, ...card } : c)));
        return existing.id;
      }
      const id = Date.now();
      lsSet("td-flashcards", [
        { ...card, id, level: 0, dueAt: Math.floor(id / 1000), lapses: 0, createdAt: Math.floor(id / 1000) },
        ...cards,
      ]);
      return id;
    }
    return invoke("add_flashcard", {
      front: card.front,
      back: card.back,
      phonetic: card.phonetic,
      langPair: card.langPair,
      example: card.example,
    });
  },
  async review(id: number, remembered: boolean): Promise<void> {
    if (!isTauri) {
      const now = Math.floor(Date.now() / 1000);
      lsSet(
        "td-flashcards",
        lsGet<Flashcard[]>("td-flashcards", []).map((c) => {
          if (c.id !== id) return c;
          if (!remembered) return { ...c, level: 0, dueAt: now + 600, lapses: c.lapses + 1 };
          const level = Math.min(c.level + 1, REVIEW_DAYS.length);
          return { ...c, level, dueAt: now + REVIEW_DAYS[level - 1] * 86400 };
        }),
      );
      return;
    }
    return invoke("review_flashcard", { id, remembered });
  },
  async remove(id: number): Promise<void> {
    if (!isTauri)
      return lsSet("td-flashcards", lsGet<Flashcard[]>("td-flashcards", []).filter((c) => c.id !== id));
    return invoke("delete_flashcard", { id });
  },
};

// ---------- Gói giọng nói offline ----------
export interface VoicePackInfo {
  id: string;
  name: string;
  locales: string[];
  sizeBytes: number;
  license: string;
  source: string;
  installed: boolean;
  installedBytes: number;
  engineInstalled: boolean;
}

export interface VoiceEngineInfo {
  id: string;
  name: string;
  version: string;
  needed: boolean;
  installed: boolean;
  sizeBytes: number;
  installedBytes: number;
  license: string;
  source: string;
}

/** Gói giọng zip tải thủ công như gói từ điển, đăng ở release `voices`. */
export const VOICE_ZIP_BASE =
  "https://github.com/duyhien94k/R-Trans/releases/download/voices";
export const voiceZipUrl = (packId: string) =>
  `${VOICE_ZIP_BASE}/r-trans-${packId}.zip`;
export const VOICE_MANIFEST_URL = `${VOICE_ZIP_BASE}/voices-manifest.json`;

export const VOICE_ENGINE_ZIP_URL = `${VOICE_ZIP_BASE}/r-trans-voice-engine-android-arm64.zip`;

export const voiceApi = {
  async engine(): Promise<VoiceEngineInfo | null> {
    if (!isTauri) return null;
    return invoke("voice_engine_info");
  },
  async downloadEngine(): Promise<VoiceEngineInfo> {
    return invoke("download_voice_engine");
  },
  async removeEngine(): Promise<void> {
    return invoke("delete_voice_engine");
  },
  async list(): Promise<VoicePackInfo[]> {
    if (!isTauri) return [];
    return invoke("list_voice_packs");
  },
  async download(packId: string): Promise<VoicePackInfo> {
    return invoke("download_voice_pack", { packId });
  },
  /** Nhập gói giọng từ file zip đã tải thủ công, kiểm SHA-256 trong app. */
  async importZip(path: string): Promise<VoicePackInfo> {
    return invoke("import_voice_pack", { path });
  },
  async remove(packId: string): Promise<void> {
    return invoke("delete_voice_pack", { packId });
  },
  /** Base64 WAV đọc offline; lỗi "NO_VOICE_PACK" nếu chưa cài gói. */
  async synthesize(text: string, locale: string): Promise<string> {
    return invoke("synthesize_voice", { text, locale });
  },
};
