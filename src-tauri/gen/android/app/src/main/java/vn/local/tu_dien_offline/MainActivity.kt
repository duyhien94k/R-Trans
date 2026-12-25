package vn.local.tu_dien_offline

import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.provider.Settings
import android.webkit.WebView
import androidx.activity.enableEdgeToEdge
import java.io.File

class MainActivity : TauriActivity() {
  // TTS native: WebView Android thường không có speechSynthesis nên nút
  // loa không ra tiếng. Gắn cầu nối AndroidTts (TextToSpeech) để giao
  // diện gọi đọc phát âm theo locale. Tạo sớm để sẵn sàng khi bấm loa.
  @Volatile private var appWebView: WebView? = null
  private val ttsBridge by lazy { TtsBridge(this) { appWebView } }

  override fun onWebViewCreate(webView: WebView) {
    super.onWebViewCreate(webView)
    appWebView = webView
    webView.addJavascriptInterface(ttsBridge, "AndroidTts")
    webView.addJavascriptInterface(
      object {
        @android.webkit.JavascriptInterface
        fun sync(enabled: Boolean) {
          runOnUiThread {
            try {
              File(filesDir, "bubble_enabled.txt").writeText(if (enabled) "1" else "0")
            } catch (_: Exception) {
            }
            overlayPermissionRequested = false
            syncBubbleService()
          }
        }
      },
      "AndroidBubble",
    )
  }

  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    handleSharedText(intent)
    handleOpenTab(intent)
    try {
      super.onCreate(savedInstanceState)
    } catch (t: Throwable) {
      // Không văng về màn hình chính: ghi lỗi + hiện ErrorActivity thuần
      // để chụp màn hình báo lại (vd UnsatisfiedLinkError nạp native lib).
      StartupError.write(this, t)
      StartupError.show(this)
      finish()
    }
  }

  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    setIntent(intent)
    handleSharedText(intent)
    handleOpenTab(intent)
  }

  override fun onResume() {
    super.onResume()
    syncBubbleService()
  }

  private fun handleOpenTab(intent: Intent?) {
    val tab = intent?.getStringExtra("open_tab") ?: return
    if (tab.isBlank()) return
    appWebView?.post {
      appWebView?.evaluateJavascript(
        "window.__rtransOpenTab && window.__rtransOpenTab(${org.json.JSONObject.quote(tab)})",
        null,
      )
    }
  }

  /**
   * P4: nhận văn bản từ menu chọn chữ (PROCESS_TEXT) hoặc chia sẻ (SEND),
   * ghi vào pending_shared.txt trong filesDir để phía Rust/giao diện đọc
   * (command get_pending_shared_text) rồi mở tab Dịch.
   */
  private fun handleSharedText(intent: Intent?) {
    if (intent == null) return
    val text = when (intent.action) {
      Intent.ACTION_PROCESS_TEXT ->
        intent.getCharSequenceExtra(Intent.EXTRA_PROCESS_TEXT)?.toString()
      Intent.ACTION_SEND ->
        if (intent.type == "text/plain") intent.getStringExtra(Intent.EXTRA_TEXT) else null
      else -> null
    }
    if (!text.isNullOrBlank()) {
      try {
        File(filesDir, "pending_shared.txt").writeText(text)
      } catch (_: Exception) {
        // Không ghi được thì bỏ qua, app vẫn mở bình thường.
      }
    }
  }

  /**
   * P4: bong bóng nổi mặc định tắt. Giao diện ghi cờ bubble_enabled.txt và gọi
   * AndroidBubble.sync(enabled) để xin quyền overlay hoặc bật/tắt ngay lập tức.
   */
  private fun syncBubbleService() {
    val enabled = try {
      File(filesDir, "bubble_enabled.txt").readText().trim() == "1"
    } catch (_: Exception) {
      false
    }
    if (!enabled) {
      stopService(Intent(this, BubbleService::class.java))
      return
    }
    if (Settings.canDrawOverlays(this)) {
      startService(Intent(this, BubbleService::class.java))
    } else if (!overlayPermissionRequested) {
      overlayPermissionRequested = true
      try {
        startActivity(
          Intent(
            Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
            Uri.parse("package:$packageName"),
          ),
        )
      } catch (_: Exception) {
        // Máy không có màn hình cấp quyền overlay: bỏ qua, bong bóng không hiện.
      }
    }
  }

  companion object {
    private var overlayPermissionRequested = false
  }
}
