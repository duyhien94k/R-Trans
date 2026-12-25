// Lớp dữ liệu cho bản PWA (trình duyệt): gói ngôn ngữ tải từ manifest,
// lưu trong IndexedDB để tra cứu offline. App Tauri dùng lõi Rust/SQLite,
// không đụng file này.
import type { PackInfo, RemotePack } from "./api";

export interface WebEntry {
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

export interface WebPack {
  info: PackInfo;
  entries: WebEntry[];
}

const DB_NAME = "rtrans-pwa";
const STORE = "packs";

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore(STORE, { keyPath: "info.id" });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx<T>(
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const req = run(t.objectStore(STORE));
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    t.oncomplete = () => db.close();
  });
}

export async function listWebPacks(): Promise<WebPack[]> {
  try {
    return (await tx<WebPack[]>("readonly", (s) => s.getAll())) ?? [];
  } catch {
    return [];
  }
}

export async function saveWebPack(pack: WebPack): Promise<void> {
  await tx("readwrite", (s) => s.put(pack));
}

export async function deleteWebPack(packId: string): Promise<void> {
  await tx("readwrite", (s) => s.delete(packId));
}

async function sha256Hex(buf: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", buf);
  return [...new Uint8Array(digest)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/** Manifest mặc định của PWA: cùng trang (GitHub Pages), tránh chặn CORS
 *  của GitHub Releases. Đường dẫn tương đối theo trang hiện tại. */
export function defaultWebManifestUrl(): string {
  return new URL("data/manifest.json", window.location.href).href;
}

export async function fetchWebRemotePacks(manifestUrl: string): Promise<RemotePack[]> {
  let resp: Response;
  try {
    resp = await fetch(manifestUrl);
  } catch {
    throw new Error(
      "Không tải được manifest. Bản PWA chỉ đọc manifest cùng trang (GitHub Releases chặn CORS); " +
        "để trống/dùng địa chỉ mặc định của trang này.",
    );
  }
  if (!resp.ok) throw new Error(`Manifest trả lỗi HTTP ${resp.status}`);
  const data = (await resp.json()) as { packs?: RemotePack[] };
  if (!Array.isArray(data.packs)) throw new Error("Manifest không đúng định dạng (thiếu packs).");
  // URL tương đối trong manifest tính theo vị trí manifest.
  return data.packs.map((p) => ({
    ...p,
    url: new URL(p.url, manifestUrl).href,
    entriesUrl: p.entriesUrl ? new URL(p.entriesUrl, manifestUrl).href : undefined,
  }));
}

export async function downloadWebPack(
  manifestUrl: string,
  packId: string,
  onProgress?: (percent: number) => void,
): Promise<PackInfo> {
  const packs = await fetchWebRemotePacks(manifestUrl);
  const pack = packs.find((p) => p.id === packId);
  if (!pack) throw new Error(`Không thấy gói ${packId} trong manifest.`);
  if (!pack.entriesUrl)
    throw new Error("Gói này chưa có bản entries JSON cho PWA.");
  const resp = await fetch(pack.entriesUrl);
  if (!resp.ok) throw new Error(`Tải gói trả lỗi HTTP ${resp.status}`);
  const total = Number(resp.headers.get("content-length")) || pack.sizeBytes || 0;
  let buf: ArrayBuffer;
  if (resp.body && onProgress) {
    onProgress(0);
    const reader = resp.body.getReader();
    const chunks: Uint8Array[] = [];
    let received = 0;
    let lastPct = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        chunks.push(value);
        received += value.byteLength;
        if (total > 0) {
          const pct = Math.min(99, Math.round((received * 100) / total));
          if (pct !== lastPct) {
            lastPct = pct;
            onProgress(pct);
          }
        }
      }
    }
    const merged = new Uint8Array(received);
    let offset = 0;
    for (const chunk of chunks) {
      merged.set(chunk, offset);
      offset += chunk.byteLength;
    }
    buf = merged.buffer;
    onProgress(99);
  } else {
    buf = await resp.arrayBuffer();
  }
  if (pack.entriesSha256) {
    const actual = await sha256Hex(buf);
    if (actual !== pack.entriesSha256.toLowerCase())
      throw new Error("SHA-256 của gói không khớp manifest, đã huỷ cài.");
  }
  let text: string;
  if (pack.entriesUrl.endsWith(".gz")) {
    const stream = new Blob([buf])
      .stream()
      .pipeThrough(new DecompressionStream("gzip"));
    text = await new Response(stream).text();
  } else {
    text = new TextDecoder().decode(buf);
  }
  const parsed = JSON.parse(text) as {
    entries?: WebEntry[];
  };
  const entries = parsed.entries ?? [];
  if (!entries.length) throw new Error("Gói tải về không có mục từ nào.");
  const info: PackInfo = {
    id: pack.id,
    name: pack.name,
    langPair: pack.langPair,
    version: pack.version,
    entryCount: entries.length,
    sizeBytes: buf.byteLength,
  };
  await saveWebPack({ info, entries });
  return info;
}
