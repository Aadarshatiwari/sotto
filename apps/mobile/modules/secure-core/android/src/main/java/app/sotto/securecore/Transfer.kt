package app.sotto.securecore

import java.io.File
import java.io.IOException
import java.io.RandomAccessFile
import java.net.HttpURLConnection
import java.net.URL

class TransferException : IOException("transfer failed")

/** Moves ciphertext to and from storage in small pieces, straight between disk and socket. */
object Transfer {
  private fun open(url: String) = (URL(url).openConnection() as HttpURLConnection).apply { connectTimeout = 15_000; readTimeout = 30_000; instanceFollowRedirects = false }

  fun uploadPart(src: File, offset: Long, length: Int, url: String): String = net {
    val c = open(url)
    try {
      c.requestMethod = "PUT"; c.doOutput = true; c.setFixedLengthStreamingMode(length)
      RandomAccessFile(src, "r").use { f ->
        f.seek(offset); val b = ByteArray(64 * 1024); var left = length
        c.outputStream.use { o -> while (left > 0) { val n = f.read(b, 0, minOf(left, b.size)); if (n < 0) throw TransferException(); o.write(b, 0, n); left -= n } }
      }
      if (c.responseCode !in 200..299) throw TransferException()
      c.getHeaderField("ETag") ?: throw TransferException()
    } finally { c.disconnect() }
  }

  /** Continues from a partial file if there is one. Never writes more than [expected] bytes. */
  fun download(url: String, dst: File, expected: Long) = net {
    val part = File(dst.path + ".part")
    if (part.length() > expected) part.delete()
    if (part.length() < expected) {
      val c = open(url)
      try {
        val have = part.length()
        if (have > 0) c.setRequestProperty("Range", "bytes=$have-")
        val append = when (c.responseCode) { 200 -> false; 206 -> true; else -> throw TransferException() }
        var total = if (append) have else 0L
        java.io.FileOutputStream(part, append).use { o ->
          val b = ByteArray(64 * 1024)
          c.inputStream.use { i -> while (true) { val n = i.read(b); if (n < 0) break; total += n; if (total > expected) { part.delete(); throw TransferException() }; o.write(b, 0, n) } }
          o.fd.sync()
        }
      } finally { c.disconnect() }
    }
    if (part.length() != expected || !part.renameTo(dst)) throw TransferException()
  }
  private inline fun <T> net(f: () -> T): T = try { f() } catch (e: TransferException) { throw e } catch (e: IOException) { throw TransferException() }
}
