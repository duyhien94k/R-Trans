package vn.local.tu_dien_offline

import android.content.Context
import android.speech.tts.TextToSpeech
import android.webkit.JavascriptInterface
import android.webkit.WebView
import java.util.Locale
import org.json.JSONObject

/**
 * Cầu nối TTS native cho giao diện web (window.AndroidTts).
 *
 * Chỉ đọc khi engine thật sự có Voice của đúng ngôn ngữ yêu cầu
 * (en-GB, en-US, zh-CN, ja-JP, ko-KR, vi-VN). Một số máy (vd ROM Trung
 * Quốc) thiếu giọng Việt/Nhật/Hàn nhưng setLanguage vẫn báo thành công
 * rồi đọc bằng giọng mặc định sai ngôn ngữ, hoặc im lặng. Vì vậy phải
 * kiểm tra danh sách Voice và voice đang chọn, thiếu thì trả
 * "MISSING_VOICE" để giao diện đọc online đúng ngôn ngữ thay thế.
 */
class TtsBridge(
  context: Context,
  private val webViewProvider: () -> WebView? = { null },
) {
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
          val result = speakNow(text, locale)
          if (result == MISSING_VOICE) notifyMissingVoice(text, locale)
        }
      } else {
        initFailed = true
        pending?.let { (text, locale) ->
          pending = null
          notifyMissingVoice(text, locale)
        }
      }
    }
  }

  @JavascriptInterface
  fun speak(text: String, localeTag: String): String {
    if (text.isBlank()) return ""
    if (initFailed) return MISSING_VOICE
    if (!ready) {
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

  /** Báo giao diện đọc online khi câu xếp hàng lúc khởi tạo thiếu giọng. */
  private fun notifyMissingVoice(text: String, localeTag: String) {
    val webView = webViewProvider() ?: return
    val payload = JSONObject()
      .put("text", text)
      .put("locale", localeTag)
      .toString()
    webView.post {
      webView.evaluateJavascript(
        "window.__rtransTtsMissing && window.__rtransTtsMissing($payload)",
        null,
      )
    }
  }

  private fun speakNow(text: String, localeTag: String): String {
    val engine = tts ?: return MISSING_VOICE
    val locale = Locale.forLanguageTag(localeTag)

    // Kiểm tra Voice thật của engine: không có voice nào cùng ngôn ngữ
    // thì coi như thiếu giọng, dù setLanguage báo gì đi nữa.
    val voices = try {
      engine.voices
    } catch (_: Exception) {
      null
    }
    if (!voices.isNullOrEmpty()) {
      val matching = voices.filter { it.locale.language == locale.language }
      if (matching.isEmpty()) return MISSING_VOICE
      val chosen = matching.firstOrNull {
        it.locale.country.equals(locale.country, ignoreCase = true)
      } ?: matching.first()
      try {
        engine.voice = chosen
      } catch (_: Exception) {
        return MISSING_VOICE
      }
    } else {
      var available = engine.isLanguageAvailable(locale)
      if (available < TextToSpeech.LANG_AVAILABLE) {
        available = engine.isLanguageAvailable(Locale(locale.language))
      }
      if (available < TextToSpeech.LANG_AVAILABLE) return MISSING_VOICE
      var result = engine.setLanguage(locale)
      if (result < TextToSpeech.LANG_AVAILABLE) {
        result = engine.setLanguage(Locale(locale.language))
      }
      if (result < TextToSpeech.LANG_AVAILABLE) return MISSING_VOICE
      // Engine báo được nhưng voice đang chọn lại khác ngôn ngữ: thiếu giọng.
      val current = try {
        engine.voice
      } catch (_: Exception) {
        null
      }
      if (current != null && current.locale.language != locale.language) {
        return MISSING_VOICE
      }
    }

    engine.stop()
    val spoken = engine.speak(text, TextToSpeech.QUEUE_FLUSH, null, "rtrans-tts")
    return if (spoken == TextToSpeech.SUCCESS) "" else MISSING_VOICE
  }

  companion object {
    const val MISSING_VOICE = "MISSING_VOICE"
  }
}
