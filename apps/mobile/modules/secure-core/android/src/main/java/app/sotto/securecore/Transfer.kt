package app.sotto.securecore

import java.io.File
import java.io.IOException
import java.io.RandomAccessFile
import java.net.HttpURLConnection
import java.net.URL

class TransferException : IOException("transfer failed")

/** Moves ciphertext to and from storage in small pieces, straight between disk and socket. */
object Transfer {
  private fun open(url: String) = (URL(url).openConnection() as HttpURLConnection).apply { connectTimeout = 15_000; readTimeout = 30_000; instanceFollowRedirects = false; Connections.track(this) }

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
    } finally { Connections.forget(c); c.disconnect() }
  }

  /** Continues from a partial file if there is one. Never writes more than [expected] bytes. */
  fun download(url: String, dst: File, expected: Long) = net {
    val part = File(dst.path + ".part")
    if (part.length() > expected) part.delete()
    if (part.length() < expected) {
      val c = open(url)
      try {
        if (part.length() > 0) c.setRequestProperty("Range", "bytes=${part.length()}-")
        receive(c.responseCode, c.contentLengthLong, { c.inputStream }, part, expected)
      } finally { Connections.forget(c); c.disconnect() }
    }
    if (part.length() != expected || !part.renameTo(dst)) throw TransferException()
  }
  /**
   * Saves a response into [part]. The expected size comes from the sender, who may be lying: a real mismatch is permanent
   * and must not look like a network problem, or it would be fetched again forever.
   */
  internal fun receive(status: Int, length: Long, body: () -> java.io.InputStream, part: File, expected: Long) {
    val append = when (status) { 200 -> false; 206 -> true; 416 -> { part.delete(); throw TamperedFileException() }; else -> throw TransferException() }
    var total = if (append) part.length() else 0L
    if (length >= 0 && total + length != expected) { part.delete(); throw TamperedFileException() }
    java.io.FileOutputStream(part, append).use { o ->
      val b = ByteArray(64 * 1024)
      body().use { i -> while (true) { val n = i.read(b); if (n < 0) break; total += n; if (total > expected) { part.delete(); throw TamperedFileException() }; o.write(b, 0, n) } }
      o.fd.sync()
    }
  }
  private inline fun <T> net(f: () -> T): T = try { f() } catch (e: TransferException) { throw e } catch (e: TamperedFileException) { throw e } catch (e: IOException) { throw TransferException() }
}
