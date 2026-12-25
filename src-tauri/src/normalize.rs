//! Chuẩn hoá để tìm kiếm không dấu: "từ điển" -> "tu dien", "Điện" -> "dien".
//! Cũng xử lý các chữ Latin không tách dấu bằng NFD (ß, æ, œ, ø, ł...)
//! để tra không cần gõ đúng ký tự đặc biệt.
use unicode_normalization::{char::is_combining_mark, UnicodeNormalization};

pub fn normalize(text: &str) -> String {
    let mut replaced = String::with_capacity(text.len());
    for c in text.chars() {
        match c {
            'đ' | 'Đ' => replaced.push('d'),
            'ß' | 'ẞ' => replaced.push_str("ss"),
            'æ' | 'Æ' => replaced.push_str("ae"),
            'œ' | 'Œ' => replaced.push_str("oe"),
            'ø' | 'Ø' => replaced.push('o'),
            'ł' | 'Ł' => replaced.push('l'),
            'þ' | 'Þ' => replaced.push_str("th"),
            'ð' | 'Ð' => replaced.push('d'),
            other => replaced.push(other),
        }
    }
    // NFD tách cả âm tiết Hangul thành jamo -> NFC ghép lại sau khi bỏ dấu,
    // để "사전" giữ nguyên dạng ghép (khớp với dữ liệu đóng gói bằng Python/TS).
    let stripped: String = replaced
        .nfd()
        .filter(|c| !is_combining_mark(*c))
        .nfc()
        .collect();
    stripped
        .to_lowercase()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

/// Escape ký tự đặc biệt của LIKE (dùng kèm `ESCAPE '\'`).
pub fn escape_like(text: &str) -> String {
    text.replace('\\', "\\\\")
        .replace('%', "\\%")
        .replace('_', "\\_")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn strips_vietnamese_diacritics() {
        assert_eq!(normalize("từ điển"), "tu dien");
        assert_eq!(normalize("Điện Thoại"), "dien thoai");
        assert_eq!(normalize("  Máy   LẠNH "), "may lanh");
        assert_eq!(normalize("dictionary"), "dictionary");
    }

    #[test]
    fn strips_latin_diacritics() {
        assert_eq!(normalize("café"), "cafe");
        assert_eq!(normalize("naïve"), "naive");
        assert_eq!(normalize("façade"), "facade");
    }

    #[test]
    fn keeps_cjk_scripts() {
        assert_eq!(normalize("你好"), "你好");
        assert_eq!(normalize("辞書"), "辞書");
        assert_eq!(normalize("사전"), "사전");
        assert_eq!(normalize("nǐ hǎo"), "ni hao");
    }
}
