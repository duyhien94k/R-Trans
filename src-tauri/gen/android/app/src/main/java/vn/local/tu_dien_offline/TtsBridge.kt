package vn.local.tu_dien_offline

import android.content.Context
import android.speech.tts.TextToSpeech
import android.webkit.JavascriptInterface
import java.util.Locale

/**
 * Cầu nối TTS native cho giao diện web (window.AndroidTts).
 *
 * WebView của Tauri trên Android thường không có speechSynthesis nên nút
 * loa trong app bấm không ra tiếng. Cầu nối này dùng TextToSpeech của
 * Android, chọn giọng theo locale giao diện truyền vào
 * (en-GB, en-US, zh-CN, ja-JP, ko-KR, vi-VN).
 *
 * speak() trả "" nếu đọc được (hoặc đang chờ khởi tạo), hoặc thông báo
 * lỗi tiếng Việt để giao diện hiện cho người dùng.
 */
class TtsBridge(context: Context) {
  @Volatile private var tts: TextToSpeech? = null
  @Volatile private var ready = false
  @Volatile private var initFailed = false
  @Volatile private var pending: Pair<String, String>? = null

  init {
    tts = TextToSpeech(context.applicationContext) { status ->
      if (status == TextToSpeech.SUCCESS) {
        ready = true
        pending?.let { (text, locale) ->
          pending = null
          speakNow(text, locale)
        }
      } else {
        initFailed = true
        pending = null
      }
    }
  }

  @JavascriptInterface
  fun speak(text: String, localeTag: String): String {
    if (text.isBlank()) return ""
    if (initFailed) {
      return "Không khởi tạo được bộ đọc phát âm của Android. " +
        "Hãy kiểm tra Cài đặt → Hỗ trợ tiếp cận → Đầu ra chuyển văn bản thành giọng nói."
    }
    if (!ready) {
      // TextToSpeech khởi tạo bất đồng bộ: xếp hàng câu đọc đầu tiên.
      pending = text to localeTag
      return ""
    }
    return speakNow(text, localeTag)
  }

  @JavascriptInterface
  fun stop() {
    pending = null
    tts?.stop()
  }

  private fun speakNow(text: String, localeTag: String): String {
    val engine = tts ?: return "Bộ đọc phát âm chưa sẵn sàng, thử lại sau giây lát."
    val locale = Locale.forLanguageTag(localeTag)
    var result = engine.setLanguage(locale)
    if (result == TextToSpeech.LANG_MISSING_DATA ||
      result == TextToSpeech.LANG_NOT_SUPPORTED
    ) {
      // Thiếu đúng biến thể vùng (vd en-GB) thì thử giọng chung của ngôn ngữ.
      result = engine.setLanguage(Locale(locale.language))
    }
    if (result == TextToSpeech.LANG_MISSING_DATA ||
      result == TextToSpeech.LANG_NOT_SUPPORTED
    ) {
      return "Máy chưa có dữ liệu giọng đọc cho $localeTag. " +
        "Hãy cài thêm giọng trong Cài đặt → Hỗ trợ tiếp cận → " +
        "Đầu ra chuyển văn bản thành giọng nói, rồi thử lại."
    }
    engine.stop()
    val spoken = engine.speak(text, TextToSpeech.QUEUE_FLUSH, null, "rtrans-tts")
    return if (spoken == TextToSpeech.SUCCESS) {
      ""
    } else {
      "Không đọc được phát âm, thử lại sau giây lát."
    }
  }
}
