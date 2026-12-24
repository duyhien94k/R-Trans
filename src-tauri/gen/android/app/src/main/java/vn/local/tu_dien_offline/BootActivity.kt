package vn.local.tu_dien_offline

import android.app.Activity
import android.content.Intent
import android.os.Bundle

/**
 * Activity khởi động thuần Android (không kế thừa TauriActivity, không nạp
 * native lib). Nếu lần mở trước crash và đã ghi startup-error.txt của đúng
 * phiên bản này thì hiện ErrorActivity; ngược lại chuyển thẳng sang
 * MainActivity. Nhờ vậy lỗi khởi động luôn chụp màn hình được.
 */
class BootActivity : Activity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    if (StartupError.pending(this) != null) {
      startActivity(Intent(this, ErrorActivity::class.java))
    } else {
      val next = Intent(this, MainActivity::class.java)
      intent?.extras?.let { next.putExtras(it) }
      startActivity(next)
    }
    finish()
  }
}
