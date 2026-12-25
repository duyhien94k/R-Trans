import { useEffect, useState } from "react";
import { Layers, Star, Volume2 } from "lucide-react";
import type { EntryDetail } from "./api";
import { langPairLabel, sourceLocale } from "./languages";
import { speakText } from "./tts";

type DetailTab = "definition" | "examples" | "synonyms" | "related";

function Chips({
  title,
  items,
  onPick,
}: {
  title: string;
  items: string[];
  onPick: (word: string) => void;
}) {
  if (!items.length) return null;
  return (
    <div className="mt-4">
      <h3 className="text-sm font-bold">{title}</h3>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {items.map((item) => (
          <button
            key={item}
            onClick={() => onPick(item.replace(/\s*\([^)]*\)\s*$/, ""))}
            className="rounded-full bg-blue-50 px-3 py-1 text-sm text-blue-800 hover:bg-blue-100 dark:bg-slate-800 dark:text-sky-200 dark:hover:bg-slate-700"
          >
            {item}
          </button>
        ))}
      </div>
    </div>
  );
}

export default function WordDetail({
  detail,
  flash,
  onToggleFavorite,
  onAddFlashcard,
  onSearchWord,
}: {
  detail: EntryDetail;
  flash: (msg: string) => void;
  onToggleFavorite: () => void;
  onAddFlashcard: (detail: EntryDetail) => void;
  onSearchWord: (word: string) => void;
}) {
  const [tab, setTab] = useState<DetailTab>("definition");
  useEffect(() => {
    setTab("definition");
  }, [detail.packId, detail.entryId]);
  const tabs: { id: DetailTab; label: string }[] = [
    { id: "definition", label: "Định nghĩa" },
    { id: "examples", label: "Ví dụ" },
    { id: "synonyms", label: "Đồng nghĩa" },
    { id: "related", label: "Liên quan" },
  ];
  const hasRelated =
    detail.synonyms.length + detail.antonyms.length + detail.wordFamily.length +
      detail.phrases.length + detail.aliases.length >
    0;

  return (
    <article className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-[#111a33]">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="break-words text-2xl font-bold leading-tight">{detail.headword}</h2>
            <button
              className="rounded-full p-1.5 text-blue-700 hover:bg-blue-50 dark:text-sky-300 dark:hover:bg-slate-800"
              onClick={() => speakText(detail.headword, sourceLocale(detail.langPair), flash)}
              aria-label="Đọc phát âm"
              title="Đọc phát âm"
            >
              <Volume2 size={19} />
            </button>
            {detail.pos && (
              <span className="rounded-md bg-blue-50 px-2 py-0.5 text-xs font-medium text-blue-800 dark:bg-slate-800 dark:text-sky-200">
                {detail.pos}
              </span>
            )}
          </div>
          <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
            {[detail.phonetic, langPairLabel(detail.langPair)].filter(Boolean).join(" · ")}
          </p>
          {detail.aliases.length > 0 && (
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
              Dạng khác / cách đọc: {detail.aliases.join(" · ")}
            </p>
          )}
        </div>
        <button
          className="flex shrink-0 items-center gap-1 rounded-lg px-2 py-1.5 text-sm font-medium hover:bg-slate-100 dark:hover:bg-slate-800"
          onClick={onToggleFavorite}
          aria-label={detail.isFavorite ? "Bỏ yêu thích" : "Thêm yêu thích"}
        >
          <Star
            size={18}
            className={detail.isFavorite ? "fill-amber-400 text-amber-400" : "text-slate-500"}
          />
          <span className="hidden sm:inline">{detail.isFavorite ? "Đã thích" : "Yêu thích"}</span>
        </button>
      </div>

      <div className="mt-3 flex gap-4 overflow-x-auto border-b border-slate-200 dark:border-slate-800" role="tablist">
        {tabs.map(({ id, label }) => (
          <button
            key={id}
            role="tab"
            aria-selected={tab === id}
            onClick={() => setTab(id)}
            className={`shrink-0 border-b-2 pb-2 text-sm font-medium ${
              tab === id
                ? "border-blue-700 text-blue-700 dark:border-sky-400 dark:text-sky-300"
                : "border-transparent text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-100"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === "definition" && (
        <div className="mt-3">
          {detail.pos && <p className="mb-2 font-semibold">{detail.pos}</p>}
          <ol className="list-decimal space-y-2 pl-5">
            {detail.meanings.map((m, i) => (
              <li key={i} className="leading-relaxed">
                {m}
                {detail.examples[i] && (
                  <span className="mt-0.5 block text-sm text-slate-500 dark:text-slate-400">
                    {detail.examples[i]}
                  </span>
                )}
              </li>
            ))}
          </ol>
          <Chips title="Từ đồng nghĩa" items={detail.synonyms} onPick={onSearchWord} />
        </div>
      )}

      {tab === "examples" && (
        <div className="mt-3">
          {detail.examples.length ? (
            <ul className="space-y-2">
              {detail.examples.map((ex, i) => (
                <li key={i} className="rounded-xl bg-slate-50 px-3 py-2 leading-relaxed dark:bg-slate-900">
                  {ex}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Gói dữ liệu chưa có ví dụ cho mục từ này.
            </p>
          )}
        </div>
      )}

      {tab === "synonyms" && (
        <div className="mt-1">
          <Chips title="Đồng nghĩa" items={detail.synonyms} onPick={onSearchWord} />
          <Chips title="Trái nghĩa" items={detail.antonyms} onPick={onSearchWord} />
          {!detail.synonyms.length && !detail.antonyms.length && (
            <p className="mt-3 text-sm text-slate-500 dark:text-slate-400">
              Gói dữ liệu chưa có đồng nghĩa/trái nghĩa cho mục từ này.
            </p>
          )}
        </div>
      )}

      {tab === "related" && (
        <div className="mt-1">
          <Chips title="Họ từ" items={detail.wordFamily} onPick={onSearchWord} />
          <Chips title="Cụm từ & thành ngữ" items={detail.phrases} onPick={onSearchWord} />
          <Chips title="Dạng khác / cách đọc" items={detail.aliases} onPick={onSearchWord} />
          {!hasRelated && (
            <p className="mt-3 text-sm text-slate-500 dark:text-slate-400">
              Gói dữ liệu chưa có thông tin liên quan cho mục từ này.
            </p>
          )}
        </div>
      )}

      <button
        onClick={() => onAddFlashcard(detail)}
        className="mt-5 flex w-full items-center gap-3 rounded-2xl bg-blue-50 px-4 py-3 text-left hover:bg-blue-100 dark:bg-slate-800 dark:hover:bg-slate-700"
      >
        <Layers className="shrink-0 text-blue-700 dark:text-sky-300" size={26} />
        <span className="min-w-0 flex-1">
          <span className="block font-bold">Thêm vào Flashcard ôn tập</span>
          <span className="block text-sm text-slate-500 dark:text-slate-400">
            Ôn lặp lại theo lịch: 1 · 3 · 7 · 14 · 30 · 60 ngày
          </span>
        </span>
        <span aria-hidden className="text-xl text-slate-400">›</span>
      </button>
    </article>
  );
}
