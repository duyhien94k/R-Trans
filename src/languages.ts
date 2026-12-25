// Danh mục ngôn ngữ của Từ Điển Offline.
// Mỗi nhóm tra hai chiều với tiếng Việt (vd Trung = zh-vi + vi-zh).
// Tiếng Anh tách riêng Anh-Anh (en-GB) và Anh-Mỹ (en-US) vì chính tả,
// phát âm và một phần từ vựng khác nhau (colour/color, flat/apartment...).

export type LanguageCode =
  | "all"
  | "en-GB"
  | "en-US"
  | "zh"
  | "ja"
  | "ko";

export interface LanguageOption {
  code: LanguageCode;
  label: string;
  flag: string;
  /** Locale đọc phát âm (TTS) cho từ thuộc ngôn ngữ này. */
  locale: string;
  tryWords: string[];
  /** Nguồn dữ liệu đầy đủ dự kiến cho gói offline (xem DATA_SOURCES.md). */
  sourceNote: string;
}

export const LANGUAGE_OPTIONS: LanguageOption[] = [
  {
    code: "all",
    flag: "🌐",
    label: "Tất cả",
    locale: "vi-VN",
    tryWords: ["tu dien", "colour", "color", "ni hao", "jisho", "sajeon"],
    sourceNote: "",
  },
  {
    code: "en-GB",
    flag: "🇬🇧",
    label: "Anh-Anh",
    locale: "en-GB",
    tryWords: ["colour", "organise", "flat", "lorry", "holiday", "màu sắc"],
    sourceNote: "FVDP/VNEDICT + lớp biến thể Anh-Anh (Wiktionary)",
  },
  {
    code: "en-US",
    flag: "🇺🇸",
    label: "Anh-Mỹ",
    locale: "en-US",
    tryWords: ["dictionary", "color", "computer", "may lanh", "thank you"],
    sourceNote: "FVDP (GPL) / VNEDICT (CC BY) + phát âm Anh-Mỹ",
  },
  {
    code: "zh",
    flag: "🇨🇳",
    label: "Trung",
    locale: "zh-CN",
    tryWords: ["你好", "ni hao", "词典", "cidian", "谢谢", "xie xie"],
    sourceNote: "CVDICT (CC BY-SA) + CC-CEDICT: giản/phồn thể + pinyin",
  },
  {
    code: "ja",
    flag: "🇯🇵",
    label: "Nhật",
    locale: "ja-JP",
    tryWords: ["辞書", "jisho", "ありがとう", "arigatou", "水", "mizu"],
    sourceNote: "JMdict/KANJIDIC (EDRDG, CC BY-SA) + nghĩa Việt",
  },
  {
    code: "ko",
    flag: "🇰🇷",
    label: "Hàn",
    locale: "ko-KR",
    tryWords: ["사전", "sajeon", "안녕하세요", "감사합니다", "물"],
    sourceNote: "Basic Korean Dictionary / KRDICT (CC BY-SA 2.0 KR)",
  },
];

export function isLanguageCode(value: string | null): value is LanguageCode {
  return LANGUAGE_OPTIONS.some((o) => o.code === value);
}

const PAIR_LABELS: Record<string, string> = {
  multi: "Đa ngôn ngữ",
  "en-GB-vi": "Anh-Anh → Việt",
  "vi-en-GB": "Việt → Anh-Anh",
  "en-US-vi": "Anh-Mỹ → Việt",
  "vi-en-US": "Việt → Anh-Mỹ",
  "en-vi": "Anh → Việt",
  "vi-en": "Việt → Anh",
  "zh-vi": "Trung → Việt",
  "vi-zh": "Việt → Trung",
  "ja-vi": "Nhật → Việt",
  "vi-ja": "Việt → Nhật",
  "ko-vi": "Hàn → Việt",
  "vi-ko": "Việt → Hàn",
  "vi-vi": "Việt → Việt",
};

export function langPairLabel(langPair: string): string {
  return PAIR_LABELS[langPair] ?? langPair;
}

/** Một mục từ có thuộc nhóm ngôn ngữ đang chọn không (cả hai chiều). */
export function matchesLanguage(langPair: string, code: LanguageCode): boolean {
  if (code === "all") return true;
  return langPair === `${code}-vi` || langPair === `vi-${code}`;
}

/** Locale TTS theo ngôn ngữ của từ đầu mục (phía trái của cặp). */
export function sourceLocale(langPair: string): string {
  if (langPair.startsWith("vi-")) return "vi-VN";
  const option = LANGUAGE_OPTIONS.find(
    (o) => o.code !== "all" && langPair.startsWith(`${o.code}-`),
  );
  if (option) return option.locale;
  if (langPair.startsWith("en-")) return "en-US";
  return "vi-VN";
}
