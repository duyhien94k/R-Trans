package vn.local.tu_dien_offline

import android.app.Activity
import android.content.Intent
import android.os.Bundle
import android.view.ViewGroup
import android.widget.Button
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView

/**
 * Màn hình lỗi khởi động thuần Android, không phụ thuộc native lib/WebView.
 * Hiện chi tiết lỗi lần mở trước để chụp màn hình gửi lại chẩn đoán.
 */
class ErrorActivity : Activity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    val detail = StartupError.pending(this) ?: "Không có chi tiết lỗi."

    val title = TextView(this).apply {
      text = "Từ Điển Offline không khởi động được"
      textSize = 20f
      setPadding(48, 48, 48, 16)
    }
    val body = TextView(this).apply {
      text = "Chụp màn hình này gửi lại để sửa đúng lỗi:\n\n$detail"
      textSize = 13f
      setTextIsSelectable(true)
      setPadding(48, 16, 48, 16)
    }
    val retry = Button(this).apply {
      text = "Xoá lỗi và mở lại app"
      setOnClickListener {
        StartupError.clear(this@ErrorActivity)
        startActivity(Intent(this@ErrorActivity, MainActivity::class.java))
        finish()
      }
    }
    val close = Button(this).apply {
      text = "Đóng"
      setOnClickListener { finish() }
    }
    val buttons = LinearLayout(this).apply {
      orientation = LinearLayout.HORIZONTAL
      setPadding(32, 16, 32, 48)
      addView(retry, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
      addView(close, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
    }
    val column = LinearLayout(this).apply {
      orientation = LinearLayout.VERTICAL
      addView(title)
      addView(
        ScrollView(this@ErrorActivity).apply { addView(body) },
        LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f),
      )
      addView(buttons)
    }
    setContentView(column)
  }
}
