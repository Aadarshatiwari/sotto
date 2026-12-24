package app.sotto.securecore

import com.goterl.lazysodium.LazySodiumAndroid
import com.goterl.lazysodium.SodiumAndroid
import com.goterl.lazysodium.interfaces.SecretStream
import java.io.DataInputStream
import java.io.File
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream
import java.security.MessageDigest

class TamperedFileException : IOException("file failed verification")
data class EncryptedFile(val key: ByteArray, val sha256: ByteArray, val cipherSize: Long, val size: Long)

/** Files in 64 KiB chunks with libsodium's secretstream (XChaCha20-Poly1305). Constant memory at any file size. */
object FileCrypto {
  private const val CHUNK = 64 * 1024
  private const val OVERHEAD = SecretStream.ABYTES
  private const val HEADER = SecretStream.HEADERBYTES
  private val sodium: SecretStream.Native by lazy { LazySodiumAndroid(SodiumAndroid()) }

  fun encrypt(input: InputStream, dst: File): EncryptedFile {
    val key = ByteArray(SecretStream.KEYBYTES).also { sodium.cryptoSecretStreamKeygen(it) }
    val sha = MessageDigest.getInstance("SHA-256")
    var size = 0L; var cipherSize = 0L
    try {
      dst.outputStream().use { raw ->
        fun write(b: ByteArray, n: Int) { raw.write(b, 0, n); sha.update(b, 0, n); cipherSize += n }
        val state = SecretStream.State(); val header = ByteArray(HEADER)
        check(sodium.cryptoSecretStreamInitPush(state, header, key))
        write(header, HEADER)
        var cur = ByteArray(CHUNK); var next = ByteArray(CHUNK); val out = ByteArray(CHUNK + OVERHEAD)
        var n = fill(input, cur)
        while (true) {
          val m = if (n == CHUNK) fill(input, next) else 0
          val last = m == 0
          check(sodium.cryptoSecretStreamPush(state, out, cur, n.toLong(), if (last) SecretStream.TAG_FINAL else SecretStream.TAG_MESSAGE))
          write(out, n + OVERHEAD); size += n
          if (last) break
          val t = cur; cur = next; next = t; n = m
        }
        cur.fill(0); next.fill(0)
        raw.fd.sync()
      }
    } catch (e: Throwable) { dst.delete(); throw e }
    return EncryptedFile(key, sha.digest(), cipherSize, size)
  }

  /** Checks the hash of the whole ciphertext, reading it in pieces. */
  fun verify(src: File, sha256: ByteArray): Boolean {
    val d = MessageDigest.getInstance("SHA-256"); val b = ByteArray(CHUNK)
    src.inputStream().use { while (true) { val n = it.read(b); if (n < 0) break; d.update(b, 0, n) } }
    return MessageDigest.isEqual(d.digest(), sha256)
  }

  /** Each chunk is authenticated before it is written. A missing, extra, moved or altered chunk throws. */
  fun decrypt(src: File, key: ByteArray, out: OutputStream) {
    if (key.size != SecretStream.KEYBYTES) throw TamperedFileException()
    src.inputStream().buffered(CHUNK + OVERHEAD).use { input ->
      val header = ByteArray(HEADER)
      if (fill(input, header) != HEADER) throw TamperedFileException()
      val state = SecretStream.State()
      if (!sodium.cryptoSecretStreamInitPull(state, header, key)) throw TamperedFileException()
      val buf = ByteArray(CHUNK + OVERHEAD); val plain = ByteArray(CHUNK); val tag = ByteArray(1)
      while (true) {
        val n = fill(input, buf)
        if (n < OVERHEAD || !sodium.cryptoSecretStreamPull(state, plain, tag, buf, n.toLong())) throw TamperedFileException()
        out.write(plain, 0, n - OVERHEAD)
        if (tag[0] == SecretStream.TAG_FINAL) { if (input.read() != -1) throw TamperedFileException(); break }
      }
      plain.fill(0)
    }
  }
  fun decryptToFile(src: File, key: ByteArray, dst: File) {
    val tmp = File(dst.path + ".part")
    try {
      tmp.outputStream().use { decrypt(src, key, it) }
      if (!tmp.renameTo(dst)) throw IOException("rename failed")
    } catch (e: Throwable) { tmp.delete(); throw e }
  }
  private fun fill(i: InputStream, b: ByteArray): Int { var n = 0; while (n < b.size) { val r = i.read(b, n, b.size - n); if (r < 0) break; n += r }; return n }
}
