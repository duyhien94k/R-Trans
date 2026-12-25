import { useCallback, useEffect, useState } from "react";
import { Download, FileUp, Trash2, Volume2 } from "lucide-react";
import {
  isTauri,
  voiceApi,
  voiceZipUrl,
  VOICE_ENGINE_ZIP_URL,
  VOICE_MANIFEST_URL,
  type VoiceEngineInfo,
  type VoicePackInfo,
} from "./api";

function formatMB(bytes: number): string {
  return `${(bytes / 1024 / 1024).toLocaleString("vi-VN", {
    maximumFractionDigits: 1,
  })} MB`;
}

/** Gói giọng nói offline tải riêng như gói từ điển (Cá nhân/Cài đặt). */
export function VoicePacks({ flash }: { flash: (message: string) => void }) {
  const [packs, setPacks] = useState<VoicePackInfo[]>([]);
  const [engine, setEngine] = useState<VoiceEngineInfo | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [progress, setProgress] = useState<Record<string, number>>({});

  const reload = useCallback(async () => {
    try {
      setPacks(await voiceApi.list());
      setEngine(await voiceApi.engine());
    } catch {
      setPacks([]);
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  useEffect(() => {
    if (!isTauri) return;
    let unlisten: (() => void) | undefined;
    void import("@tauri-apps/api/event")
      .then(({ listen }) =>
        listen<{ id: string; percent: number }>("voice-download-progress", (event) => {
          const { id, percent } = event.payload;
          setProgress((prev) => ({ ...prev, [id]: percent }));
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

  const download = async (pack: VoicePackInfo) => {
    setBusy(pack.id);
    setProgress((prev) => ({ ...prev, [pack.id]: 0 }));
    flash(`Đang tải ${pack.name} (${formatMB(pack.sizeBytes)}), kiểm SHA-256…`);
    try {
      const installed = await voiceApi.download(pack.id);
      flash(
        installed.engineInstalled
          ? `Đã cài ${pack.name}. Tắt mạng vẫn nghe được.`
          : `Đã cài ${pack.name}, nhưng chưa tải được bộ máy đọc giọng. Bấm Tải bộ máy ở trên.`,
      );
      await reload();
    } catch (e) {
      flash(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
      setProgress((prev) => {
        const next = { ...prev };
        delete next[pack.id];
        return next;
      });
    }
  };

  const importZip = async () => {
    try {
      const { open } = await import("@tauri-apps/plugin-dialog");
      const selected = await open({
        multiple: false,
        filters: [{ name: "Gói giọng nói R-Trans", extensions: ["zip"] }],
      });
      if (typeof selected !== "string") return;
      setBusy("import");
      const installed = await voiceApi.importZip(selected);
      flash(
        installed.engineInstalled
          ? `Đã nhập ${installed.name} từ file zip. Tắt mạng vẫn nghe được.`
          : `Đã nhập ${installed.name}, nhưng chưa có bộ máy đọc giọng. Tải bộ máy ở trên hoặc nhập zip bộ máy.`,
      );
      await reload();
    } catch (e) {
      flash(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  const downloadEngine = async () => {
    setBusy("engine");
    setProgress((prev) => ({ ...prev, engine: 0 }));
    flash("Đang tải bộ máy đọc giọng offline, kiểm SHA-256…");
    try {
      await voiceApi.downloadEngine();
      flash("Đã cài bộ máy đọc giọng. Tắt mạng vẫn nghe được.");
      await reload();
    } catch (e) {
      flash(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
      setProgress((prev) => {
        const next = { ...prev };
        delete next.engine;
        return next;
      });
    }
  };

  const removeEngine = async () => {
    if (!window.confirm("Xoá bộ máy đọc giọng khỏi máy? Gói giọng đã tải vẫn giữ, nhưng đọc offline cần tải lại bộ máy."))
      return;
    setBusy("engine");
    try {
      await voiceApi.removeEngine();
      flash("Đã xoá bộ máy đọc giọng.");
      await reload();
    } catch (e) {
      flash(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  const remove = async (pack: VoicePackInfo) => {
    if (!window.confirm(`Xoá ${pack.name} khỏi máy?`)) return;
    setBusy(pack.id);
    try {
      await voiceApi.remove(pack.id);
      flash(`Đã xoá ${pack.name}.`);
      await reload();
    } catch (e) {
      flash(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-[#111a33]">
      <h3 className="flex items-center gap-2 font-bold">
        <Volume2 size={18} /> Gói giọng nói offline
      </h3>
      <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
        Tải riêng từng ngôn ngữ như gói từ điển, kiểm SHA-256. Thứ tự đọc: gói
        giọng offline đã cài → giọng hệ thống đúng ngôn ngữ → đọc online dự
        phòng. Cũng tải thủ công từng gói dạng file zip bằng trình duyệt rồi
        nhập vào app, danh mục gói ở{" "}
        <a
          className="font-medium text-blue-600 underline dark:text-blue-400"
          href={VOICE_MANIFEST_URL}
          target="_blank"
          rel="noreferrer"
        >
          voices-manifest.json
        </a>
        .
      </p>
      {isTauri && engine?.needed && (
        <div className="mt-3 rounded-xl bg-blue-50 p-3 dark:bg-blue-950/40">
          <div className="flex items-center gap-2">
            <div className="min-w-0 flex-1">
              <p className="truncate font-medium">
                {engine.name} v{engine.version}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {formatMB(engine.sizeBytes)}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              {engine.installed ? (
                <>
                  <span className="whitespace-nowrap rounded-full bg-emerald-100 px-2 py-1 text-xs font-semibold text-emerald-800 dark:bg-emerald-900 dark:text-emerald-200">
                    Đã cài
                  </span>
                  <button
                    className="flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg bg-white px-2.5 py-1.5 text-sm font-medium text-red-600 dark:bg-slate-900"
                    disabled={busy === "engine"}
                    onClick={() => void removeEngine()}
                  >
                    <Trash2 size={15} /> Xoá
                  </button>
                </>
              ) : (
                <button
                  className={`relative flex w-[128px] shrink-0 items-center justify-center overflow-hidden whitespace-nowrap rounded-lg px-2 py-1.5 text-sm font-semibold tabular-nums text-white disabled:cursor-wait ${
                    busy === "engine" ? "bg-blue-300 dark:bg-blue-950" : "bg-blue-600"
                  }`}
                  disabled={busy === "engine"}
                  onClick={() => void downloadEngine()}
                >
                  {busy === "engine" && (
                    <span
                      className="absolute inset-y-0 left-0 bg-blue-600 transition-all duration-150 ease-out"
                      style={{ width: `${Math.max(4, progress.engine ?? 0)}%` }}
                      aria-hidden
                    />
                  )}
                  <span className="relative z-10 flex items-center gap-1">
                    <Download size={14} className="shrink-0" />
                    {busy === "engine"
                      ? (progress.engine ?? 0) >= 99
                        ? "Đang cài…"
                        : `Đang tải ${progress.engine ?? 0}%`
                      : "Tải bộ máy"}
                  </span>
                </button>
              )}
            </div>
          </div>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            APK không đóng sẵn thư viện giọng cho nhẹ; bộ máy tải một lần,
            lần đầu tải gói giọng app tự tải kèm. Nguồn: {engine.source} ·
            Giấy phép: {engine.license} ·{" "}
            <a
              className="font-medium text-blue-600 underline dark:text-blue-400"
              href={VOICE_ENGINE_ZIP_URL}
              target="_blank"
              rel="noreferrer"
            >
              Tải zip thủ công
            </a>{" "}
            rồi nhập bằng nút dưới.
          </p>
        </div>
      )}
      {isTauri && (
        <button
          className="mt-2 flex items-center gap-1.5 rounded-lg border border-blue-600 px-3 py-1.5 text-sm font-semibold text-blue-700 disabled:opacity-60 dark:text-blue-300"
          disabled={busy !== null}
          onClick={() => void importZip()}
        >
          <FileUp size={15} />
          {busy === "import" ? "Đang nhập…" : "Nhập gói giọng từ file zip"}
        </button>
      )}
      {!isTauri ? (
        <p className="mt-2 text-sm text-amber-700 dark:text-amber-300">
          Bản PWA chưa chạy được gói giọng offline (chưa tích hợp sherpa-onnx
          WebAssembly); PWA dùng giọng trình duyệt, thiếu giọng thì đọc online.
          Gói giọng offline dùng trong app Android/PC.
        </p>
      ) : (
        <ul className="mt-3 space-y-2">
          {packs.map((pack) => (
            <li
              key={pack.id}
              className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800/60"
            >
              <div className="flex items-center gap-2">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{pack.name}</p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {formatMB(pack.sizeBytes)}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  {pack.installed ? (
                    <>
                      <span className="whitespace-nowrap rounded-full bg-emerald-100 px-2 py-1 text-xs font-semibold text-emerald-800 dark:bg-emerald-900 dark:text-emerald-200">
                        Đã cài
                      </span>
                      <button
                        className="flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg bg-white px-2.5 py-1.5 text-sm font-medium text-red-600 dark:bg-slate-900"
                        disabled={busy === pack.id}
                        onClick={() => void remove(pack)}
                      >
                        <Trash2 size={15} /> Xoá
                      </button>
                    </>
                  ) : (
                    <button
                      className={`relative flex w-[128px] shrink-0 items-center justify-center overflow-hidden whitespace-nowrap rounded-lg px-2 py-1.5 text-sm font-semibold tabular-nums text-white ${
                        busy === pack.id ? "bg-blue-300 dark:bg-blue-950" : "bg-blue-600"
                      }`}
                      disabled={busy === pack.id}
                      onClick={() => void download(pack)}
                    >
                      {busy === pack.id && (
                        <span
                          className="absolute inset-y-0 left-0 bg-blue-600 transition-all duration-150 ease-out"
                          style={{ width: `${Math.max(4, progress[pack.id] ?? 0)}%` }}
                          aria-hidden
                        />
                      )}
                      <span className="relative z-10 flex items-center gap-1">
                        <Download size={14} className="shrink-0" />
                        {busy === pack.id
                          ? (progress[pack.id] ?? 0) >= 99
                            ? "Đang cài…"
                            : `Đang tải ${progress[pack.id] ?? 0}%`
                          : "Tải giọng"}
                      </span>
                    </button>
                  )}
                </div>
              </div>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Nguồn: {pack.source} · Giấy phép: {pack.license} ·{" "}
                <a
                  className="font-medium text-blue-600 underline dark:text-blue-400"
                  href={voiceZipUrl(pack.id)}
                  target="_blank"
                  rel="noreferrer"
                >
                  Tải zip thủ công
                </a>
              </p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
