import { useCallback, useEffect, useState } from "react";
import { Download, FileUp, Trash2, Volume2 } from "lucide-react";
import {
  isTauri,
  voiceApi,
  voiceZipUrl,
  VOICE_MANIFEST_URL,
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
  const [busy, setBusy] = useState<string | null>(null);

  const reload = useCallback(async () => {
    try {
      setPacks(await voiceApi.list());
    } catch {
      setPacks([]);
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  const download = async (pack: VoicePackInfo) => {
    setBusy(pack.id);
    flash(`Đang tải ${pack.name} (${formatMB(pack.sizeBytes)}), kiểm SHA-256…`);
    try {
      await voiceApi.download(pack.id);
      flash(`Đã cài ${pack.name}. Tắt mạng vẫn nghe được.`);
      await reload();
    } catch (e) {
      flash(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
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
      flash(`Đã nhập ${installed.name} từ file zip. Tắt mạng vẫn nghe được.`);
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
              <div className="flex flex-wrap items-center gap-2">
                <span className="min-w-0 flex-1 font-medium">{pack.name}</span>
                <span className="text-sm text-slate-500 dark:text-slate-400">
                  {formatMB(pack.sizeBytes)}
                </span>
                {pack.installed ? (
                  <>
                    <span className="rounded-full bg-emerald-100 px-2 py-1 text-xs font-semibold text-emerald-800 dark:bg-emerald-900 dark:text-emerald-200">
                      Đã cài
                    </span>
                    <button
                      className="flex items-center gap-1 rounded-lg bg-white px-2.5 py-1.5 text-sm font-medium text-red-600 dark:bg-slate-900"
                      disabled={busy === pack.id}
                      onClick={() => void remove(pack)}
                    >
                      <Trash2 size={15} /> Xoá
                    </button>
                  </>
                ) : (
                  <button
                    className="flex items-center gap-1 rounded-lg bg-blue-600 px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-60"
                    disabled={busy === pack.id}
                    onClick={() => void download(pack)}
                  >
                    <Download size={15} />
                    {busy === pack.id ? "Đang tải…" : "Tải giọng"}
                  </button>
                )}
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
