package vn.local.tu_dien_offline

import android.app.Application
import android.os.Process
import kotlin.system.exitProcess

/**
 * Lớp bắt lỗi sớm nhất: mọi exception Java/JNI chưa bắt (kể cả lỗi xảy ra
 * sau MainActivity.onCreate, vd trong ProcessLifecycleObserver gọi Rust
 * run()) đều được ghi ra startup-error.txt và mở ErrorActivity thuần,
 * thay vì văng về màn hình chính không dấu vết.
 * Lưu ý: crash native thuần (SIGSEGV/SIGABRT trong .so) không qua được
 * handler này — phía Rust có panic hook ghi cùng file đó.
 */
class App : Application() {
  override fun onCreate() {
    super.onCreate()
    val previous = Thread.getDefaultUncaughtExceptionHandler()
    Thread.setDefaultUncaughtExceptionHandler { thread, throwable ->
      try {
        StartupError.write(this, throwable)
        StartupError.show(this)
      } catch (_: Exception) {
        previous?.uncaughtException(thread, throwable)
      }
      Process.killProcess(Process.myPid())
      exitProcess(1)
    }
  }
}
