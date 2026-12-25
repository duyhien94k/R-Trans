import { useCallback, useEffect, useMemo, useState } from "react";
import { Check, Copy, Download, Layers, Plus, Trash2, Volume2, X } from "lucide-react";
import {
  flashcardApi,
  translateApi,
  type FavoriteItem,
  type Flashcard,
  type WordbookItem,
} from "./api";
import { langPairLabel, sourceLocale } from "./languages";
import { speakText } from "./tts";

function dueLabel(card: Flashcard): string {
  const now = Math.floor(Date.now() / 1000);
  if (card.dueAt <= now) return "Đến hạn ôn";
  const days = Math.ceil((card.dueAt - now) / 86400);
  return days <= 1 ? "Ôn ngày mai" : `Ôn sau ${days} ngày`;
}

function downloadText(filename: string, text: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export default function FlashcardTab({
  flash,
  favorites,
  onOpenFavorite,
  refreshSignal,
}: {
  flash: (msg: string) => void;
  favorites: FavoriteItem[];
  onOpenFavorite: (packId: string, entryId: number) => void;
  refreshSignal: number;
}) {
  const [cards, setCards] = useState<Flashcard[]>([]);
  const [wordbook, setWordbook] = useState<WordbookItem[]>([]);
  const [flipped, setFlipped] = useState(false);
  const [queueIds, setQueueIds] = useState<number[]>([]);
  const [manualFront, setManualFront] = useState("");
  const [manualBack, setManualBack] = useState("");

  const refresh = useCallback(async () => {
    const [c, w] = await Promise.all([flashcardApi.list(), translateApi.listWordbook()]);
    setCards(c);
    setWordbook(w);
  }, []);

  useEffect(() => {
    refresh().catch((e) => flash(String(e)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refresh, refreshSignal]);

  const due = useMemo(
    () => cards.filter((c) => c.dueAt <= Math.floor(Date.now() / 1000)),
    [cards],
  );
  const current = cards.find((c) => c.id === queueIds[0]) ?? null;

  const startReview = () => {
    setQueueIds(due.map((c) => c.id));
    setFlipped(false);
  };

  const answer = async (remembered: boolean) => {
    if (!current) return;
    await flashcardApi.review(current.id, remembered);
    setQueueIds((q) => (remembered ? q.slice(1) : [...q.slice(1), current.id]));
    setFlipped(false);
    refresh().catch(() => {});
  };

  const addManual = async () => {
    if (!manualFront.trim() || !manualBack.trim()) return;
    await flashcardApi.add({
      front: manualFront.trim(),
      back: manualBack.trim(),
      phonetic: "",
      langPair: "",
      example: "",
    });
    setManualFront("");
    setManualBack("");
    flash("Đã thêm thẻ flashcard.");
    refresh().catch(() => {});
  };

  const addFromWordbook = async (item: WordbookItem) => {
    await flashcardApi.add({
      front: item.sourceText,
      back: item.translated,
      phonetic: "",
      langPair: `${item.sourceLang}-${item.targetLang}`,
      example: "",
    });
    flash("Đã thêm vào flashcard.");
    refresh().catch(() => {});
  };

  const csv = () =>
    [
      "front,back,phonetic,lang_pair,example",
      ...cards.map((c) =>
        [c.front, c.back, c.phonetic, c.langPair, c.example]
          .map((v) => `"${v.replace(/"/g, '""')}"`)
          .join(","),
      ),
    ].join("\n");
  const ankiTsv = () =>
    cards
      .map((c) =>
        [c.front, [c.phonetic, c.back, c.example].filter(Boolean).join("<br>")]
          .map((v) => v.replace(/\t/g, " "))
          .join("\t"),
      )
      .join("\n");

  return (
    <main className="space-y-3">
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-[#111a33]">
        <div className="flex flex-wrap items-center gap-2">
          <Layers className="text-blue-700 dark:text-sky-300" size={22} />
          <h2 className="flex-1 text-lg font-bold">Flashcard ôn tập</h2>
          <span className="rounded-full bg-blue-50 px-2.5 py-1 text-xs font-semibold text-blue-800 dark:bg-slate-800 dark:text-sky-200">
            {cards.length} thẻ · {due.length} đến hạn
          </span>
        </div>

        {current ? (
          <div className="mt-4">
            <button
              onClick={() => setFlipped(!flipped)}
              className="flex min-h-44 w-full flex-col items-center justify-center rounded-2xl border-2 border-blue-100 bg-blue-50/60 px-4 py-6 text-center dark:border-slate-700 dark:bg-slate-900"
              aria-label="Lật thẻ"
            >
              {!flipped ? (
                <>
                  <span className="break-words text-3xl font-bold">{current.front}</span>
                  {current.phonetic && (
                    <span className="mt-1 text-slate-500 dark:text-slate-400">{current.phonetic}</span>
                  )}
                  <span className="mt-4 text-sm text-slate-500 dark:text-slate-400">
                    Chạm để lật xem nghĩa · còn {queueIds.length} thẻ
                  </span>
                </>
              ) : (
                <>
                  <span className="whitespace-pre-wrap text-xl font-semibold leading-relaxed">
                    {current.back}
                  </span>
                  {current.example && (
                    <span className="mt-2 text-sm text-slate-500 dark:text-slate-400">
                      {current.example}
                    </span>
                  )}
                </>
              )}
            </button>
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                className="flex items-center gap-1.5 rounded-xl bg-slate-100 px-3 py-2 text-sm font-medium dark:bg-slate-800"
                onClick={() =>
                  speakText(current.front, sourceLocale(current.langPair || "en-US-vi"), flash)
                }
              >
                <Volume2 size={15} /> Nghe đọc
              </button>
              <span className="flex-1" />
              <button
                className="flex items-center gap-1.5 rounded-xl bg-red-600 px-4 py-2 font-medium text-white"
                onClick={() => answer(false)}
              >
                <X size={16} /> Chưa nhớ
              </button>
              <button
                className="flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 font-medium text-white"
                onClick={() => answer(true)}
              >
                <Check size={16} /> Đã nhớ
              </button>
            </div>
            <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
              Đã nhớ: ôn lại sau 1 · 3 · 7 · 14 · 30 · 60 ngày theo bậc. Chưa nhớ: ôn lại sau 10 phút.
            </p>
          </div>
        ) : cards.length === 0 ? (
          <p className="mt-3 text-sm text-slate-500 dark:text-slate-400">
            Chưa có thẻ nào. Mở một từ trong Từ điển rồi bấm “Thêm vào Flashcard”, hoặc thêm
            từ sổ từ/yêu thích bên dưới, hoặc tự tạo thẻ.
          </p>
        ) : due.length === 0 ? (
          <p className="mt-3 text-sm text-slate-500 dark:text-slate-400">
            Hôm nay đã ôn xong. Thẻ tiếp theo: {cards[0] ? dueLabel(cards[0]).toLowerCase() : "—"}.
          </p>
        ) : (
          <button
            onClick={startReview}
            className="mt-4 w-full rounded-xl bg-blue-700 px-4 py-3 font-semibold text-white hover:bg-blue-800"
          >
            Ôn {due.length} thẻ đến hạn
          </button>
        )}

        {cards.length > 0 && (
          <div className="mt-4 flex flex-wrap gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
            <button
              className="flex items-center gap-1.5 rounded-xl bg-slate-100 px-3 py-2 text-sm font-medium dark:bg-slate-800"
              onClick={() => downloadText("r-trans-flashcards.csv", csv(), "text/csv;charset=utf-8")}
            >
              <Download size={15} /> Xuất CSV
            </button>
            <button
              className="flex items-center gap-1.5 rounded-xl bg-slate-100 px-3 py-2 text-sm font-medium dark:bg-slate-800"
              onClick={() =>
                downloadText("r-trans-anki.tsv", ankiTsv(), "text/tab-separated-values;charset=utf-8")
              }
            >
              <Download size={15} /> Xuất Anki (TSV)
            </button>
            <button
              className="flex items-center gap-1.5 rounded-xl bg-slate-100 px-3 py-2 text-sm font-medium dark:bg-slate-800"
              onClick={async () => {
                await navigator.clipboard.writeText(ankiTsv()).catch(() => {});
                flash("Đã sao chép TSV — dán vào Anki hoặc bảng tính.");
              }}
            >
              <Copy size={15} /> Sao chép TSV
            </button>
          </div>
        )}
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-[#111a33]">
        <h3 className="font-bold">Tự tạo thẻ</h3>
        <div className="mt-2 grid gap-2 sm:grid-cols-2">
          <input
            value={manualFront}
            onChange={(e) => setManualFront(e.target.value)}
            placeholder="Mặt trước (từ/cụm từ)"
            className="rounded-xl border border-slate-300 bg-white px-3 py-2 outline-none focus:border-blue-600 dark:border-slate-700 dark:bg-slate-900"
          />
          <input
            value={manualBack}
            onChange={(e) => setManualBack(e.target.value)}
            placeholder="Mặt sau (nghĩa)"
            className="rounded-xl border border-slate-300 bg-white px-3 py-2 outline-none focus:border-blue-600 dark:border-slate-700 dark:bg-slate-900"
          />
        </div>
        <button
          onClick={addManual}
          disabled={!manualFront.trim() || !manualBack.trim()}
          className="mt-2 flex items-center gap-1.5 rounded-xl bg-blue-700 px-4 py-2 font-medium text-white disabled:opacity-50"
        >
          <Plus size={16} /> Thêm thẻ
        </button>
      </section>

      {(wordbook.length > 0 || favorites.length > 0) && (
        <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-[#111a33]">
          <h3 className="font-bold">Thêm từ sổ từ & yêu thích</h3>
          {wordbook.length > 0 && (
            <ul className="mt-2 divide-y divide-slate-100 dark:divide-slate-800">
              {wordbook.slice(0, 10).map((item) => (
                <li key={item.id} className="flex items-center gap-2 py-2">
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold">{item.sourceText}</p>
                    <p className="truncate text-sm text-slate-500 dark:text-slate-400">{item.translated}</p>
                  </div>
                  <button
                    onClick={() => addFromWordbook(item)}
                    className="flex shrink-0 items-center gap-1 rounded-lg bg-blue-50 px-2.5 py-1.5 text-sm font-medium text-blue-800 dark:bg-slate-800 dark:text-sky-200"
                  >
                    <Plus size={14} /> Flashcard
                  </button>
                </li>
              ))}
            </ul>
          )}
          {favorites.length > 0 && (
            <div className="mt-3 flex flex-wrap gap-1.5">
              {favorites.map((f) => (
                <button
                  key={`${f.packId}-${f.entryId}`}
                  onClick={() => onOpenFavorite(f.packId, f.entryId)}
                  className="rounded-full bg-amber-50 px-3 py-1 text-sm text-amber-900 hover:bg-amber-100 dark:bg-slate-800 dark:text-amber-200"
                  title="Mở từ để thêm vào flashcard"
                >
                  ★ {f.headword}
                </button>
              ))}
            </div>
          )}
        </section>
      )}

      {cards.length > 0 && (
        <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-[#111a33]">
          <h3 className="font-bold">Tất cả thẻ ({cards.length})</h3>
          <ul className="mt-2 divide-y divide-slate-100 dark:divide-slate-800">
            {cards.map((c) => (
              <li key={c.id} className="flex items-center gap-2 py-2.5">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold">
                    {c.front}{" "}
                    {c.phonetic && <span className="text-sm font-normal text-slate-400">{c.phonetic}</span>}
                  </p>
                  <p className="truncate text-sm text-slate-500 dark:text-slate-400">{c.back}</p>
                  <p className="text-xs text-slate-400">
                    {c.langPair ? `${langPairLabel(c.langPair)} · ` : ""}
                    Bậc {c.level} · {dueLabel(c)}
                    {c.lapses ? ` · quên ${c.lapses} lần` : ""}
                  </p>
                </div>
                <button
                  className="rounded-lg p-2 text-red-600 hover:bg-red-50 dark:hover:bg-slate-800"
                  onClick={async () => {
                    await flashcardApi.remove(c.id);
                    refresh().catch(() => {});
                  }}
                  aria-label={`Xoá thẻ ${c.front}`}
                >
                  <Trash2 size={16} />
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </main>
  );
}
