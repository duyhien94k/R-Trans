package vn.local.tu_dien_offline

import android.app.Service
import android.content.Intent
import android.graphics.Color
import android.graphics.PixelFormat
import android.os.Build
import android.os.IBinder
import android.view.Gravity
import android.view.MotionEvent
import android.view.WindowManager
import android.widget.TextView
import java.io.File
import kotlin.math.abs

/**
 * P4: bong bóng nổi "Dịch" tùy chọn (mặc định tắt, cần quyền overlay).
 * Chạm: mở app vào tab Dịch. Kéo: di chuyển. Nhấn giữ: tắt bong bóng.
 * Không dùng Accessibility, không đọc nội dung app khác.
 */
class BubbleService : Service() {
  private var windowManager: WindowManager? = null
  private var bubble: TextView? = null
  private var params: WindowManager.LayoutParams? = null

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onCreate() {
    super.onCreate()
    windowManager = getSystemService(WINDOW_SERVICE) as WindowManager
    val density = resources.displayMetrics.density
    val size = (56 * density).toInt()
    val view = TextView(this).apply {
      text = "Dịch"
      setTextColor(Color.WHITE)
      textSize = 14f
      gravity = Gravity.CENTER
      setBackgroundColor(Color.rgb(5, 150, 105))
    }
    bubble = view
    val type = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
    } else {
      @Suppress("DEPRECATION")
      WindowManager.LayoutParams.TYPE_PHONE
    }
    val layoutParams = WindowManager.LayoutParams(
      size,
      size,
      type,
      WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE,
      PixelFormat.TRANSLUCENT,
    ).apply {
      gravity = Gravity.TOP or Gravity.START
      x = 24
      y = 240
    }
    params = layoutParams

    var downX = 0f
    var downY = 0f
    var startX = 0
    var startY = 0
    var moved = false
    view.setOnTouchListener { _, event ->
      when (event.action) {
        MotionEvent.ACTION_DOWN -> {
          downX = event.rawX
          downY = event.rawY
          startX = layoutParams.x
          startY = layoutParams.y
          moved = false
          true
        }
        MotionEvent.ACTION_MOVE -> {
          val dx = event.rawX - downX
          val dy = event.rawY - downY
          if (abs(dx) > 12 || abs(dy) > 12) moved = true
          layoutParams.x = startX + dx.toInt()
          layoutParams.y = startY + dy.toInt()
          windowManager?.updateViewLayout(view, layoutParams)
          true
        }
        MotionEvent.ACTION_UP -> {
          if (!moved) openApp()
          true
        }
        else -> false
      }
    }
    view.setOnLongClickListener {
      try {
        File(filesDir, "bubble_enabled.txt").writeText("0")
      } catch (_: Exception) {
      }
      stopSelf()
      true
    }
    try {
      windowManager?.addView(view, layoutParams)
    } catch (_: Exception) {
      stopSelf()
    }
  }

  private fun openApp() {
    val intent = Intent(this, MainActivity::class.java).apply {
      addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
    }
    startActivity(intent)
  }

  override fun onDestroy() {
    bubble?.let { view ->
      try {
        windowManager?.removeView(view)
      } catch (_: Exception) {
      }
    }
    bubble = null
    super.onDestroy()
  }
}
