package vn.local.tu_dien_offline

import android.content.Context
import android.content.Intent
import java.io.File
import java.io.PrintWriter
import java.io.StringWriter

/**
 * Ghi lỗi khởi động ra filesDir/startup-error.txt kèm versionName hiện tại.
 * BootActivity (thuần Android, không nạp native lib) đọc file này ở lần mở
 * sau và hiện ErrorActivity để người dùng chụp màn hình báo lỗi thật,
 * thay vì app văng im lặng về màn hình chính.
 */
object StartupError {
  private const val FILE_NAME = "startup-error.txt"

  fun file(context: Context): File = File(context.filesDir, FILE_NAME)

  fun versionName(context: Context): String = try {
    context.packageManager.getPackageInfo(context.packageName, 0).versionName ?: "?"
  } catch (_: Exception) {
    "?"
  }

  fun write(context: Context, detail: String) {
    try {
      file(context).writeText("versionName=${versionName(context)}\n$detail")
    } catch (_: Exception) {
    }
  }

  fun write(context: Context, throwable: Throwable) {
    val sw = StringWriter()
    throwable.printStackTrace(PrintWriter(sw))
    write(context, sw.toString())
  }

  /** Lỗi của đúng phiên bản đang cài; lỗi bản cũ thì xoá và bỏ qua. */
  fun pending(context: Context): String? {
    val f = file(context)
    if (!f.exists()) return null
    val text = try {
      f.readText()
    } catch (_: Exception) {
      return null
    }
    val first = text.lineSequence().firstOrNull().orEmpty()
    if (first != "versionName=${versionName(context)}") {
      try {
        f.delete()
      } catch (_: Exception) {
      }
      return null
    }
    return text
  }

  fun clear(context: Context) {
    try {
      file(context).delete()
    } catch (_: Exception) {
    }
  }

  fun show(context: Context) {
    val intent = Intent(context, ErrorActivity::class.java)
      .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TASK)
    context.startActivity(intent)
  }
}
