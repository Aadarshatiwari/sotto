package app.sotto.securecore

import android.net.Uri
import android.util.Base64
import android.view.WindowManager
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import org.signal.libsignal.protocol.DuplicateMessageException
import java.io.ByteArrayOutputStream
import java.io.File

/** Errors reach JavaScript as a short code only, never with details from the crypto layer. */
class SecureCoreException(code: String) : CodedException(code, code, null)

class SecureCoreModule : Module() {
  init { Connections.install() }
  private val lock = Any()
  private var open: Vault? = null
  private val context get() = appContext.reactContext ?: throw SecureCoreException("ERR_CONTEXT")
  private val dir get() = File(context.noBackupFilesDir, "vault")

  private fun <T> vault(block: (Vault) -> T): T = guard { synchronized(lock) { block(open ?: Vault(dir, ALIAS).also { open = it }) } }
  private fun <T> guard(block: () -> T): T = try { block() } catch (e: SecureCoreException) { throw e } catch (e: IdentityChangedException) { throw SecureCoreException("ERR_IDENTITY_CHANGED") }
    catch (e: NoSessionYetException) { throw SecureCoreException("ERR_NO_SESSION") } catch (e: TamperedFileException) { throw SecureCoreException("ERR_TAMPERED") }
    catch (e: TransferException) { throw SecureCoreException("ERR_NETWORK") }
    catch (e: Throwable) { throw SecureCoreException("ERR_CRYPTO") }

  /** Only files inside the app's private storage may be read or written by path. */
  private fun own(uri: String): File {
    val f = File(Uri.parse(uri).path ?: throw SecureCoreException("ERR_PATH")).canonicalFile
    val roots = listOf(context.filesDir, context.cacheDir, context.noBackupFilesDir).map { it.canonicalPath + File.separator }
    if (roots.none { f.path.startsWith(it) } || f.path.startsWith(dir.canonicalPath)) throw SecureCoreException("ERR_PATH")
    return f
  }

  override fun definition() = ModuleDefinition {
    Name("SecureCore")

    AsyncFunction("renewConnections") { files: Boolean -> Connections.renew(files) }
    AsyncFunction("hasIdentity") { vault { it.hasIdentity() } }
    AsyncFunction("createIdentity") { vault { v -> v.createIdentity(); mapOf("registrationId" to v.localRegistrationId, "identityKey" to b64(v.identityKeyPair.publicKey.serialize())) } }
    AsyncFunction("generateKeys") { n: Int -> vault { v -> v.generateKeys(n).let { mapOf("signedPreKey" to map(it.signed), "lastResortKyber" to map(it.lastResort), "preKeys" to it.ec.map(::map), "kyberPreKeys" to it.kyber.map(::map)) } } }
    AsyncFunction("keysAgeMs") { vault { it.keysAgeMs().toDouble() } }
    AsyncFunction("getSecret") { k: String -> vault { it.getSecret(k) } }
    AsyncFunction("setSecret") { k: String, v: String? -> vault { it.setSecret(k, v) } }
    AsyncFunction("messageDbKey") { vault { it.messageDbKey() } }

    AsyncFunction("startSession") { b: Map<String, Any?> -> vault { v ->
      v.startSession(b["accountId"] as String, b["deviceId"] as String, (b["registrationId"] as Number).toInt(), un(b["identityKey"] as String), pre(b["signedPreKey"])!!, pre(b["preKey"]), pre(b["kyberPreKey"])!!)
    } }
    AsyncFunction("hasSession") { p: String -> vault { it.hasSession(p) } }
    AsyncFunction("encrypt") { p: String, id: String, text: String -> vault { v -> v.encrypt(p, id, text.toByteArray()).let { mapOf("type" to it.type, "ciphertext" to b64(it.body), "toDevice" to it.toDevice) } } }
    AsyncFunction("sent") { p: String, id: String -> vault { it.sent(p, id) } }
    AsyncFunction("forgetDevice") { p: String -> vault { it.forgetDevice(p) } }
    AsyncFunction("decrypt") { env: String, p: String, device: String, type: Int, body: String ->
      vault { v -> try { mapOf("status" to "ok", "text" to String(v.decrypt(env, p, device, type, un(body)))) } catch (_: DuplicateMessageException) { mapOf("status" to "duplicate") }
        catch (e: Exception) { if (e is org.signal.libsignal.protocol.ReusedBaseKeyException) mapOf("status" to "duplicate") else if (e.javaClass.name.startsWith("org.signal.libsignal") || e is IllegalArgumentException) mapOf("status" to "failed") else throw e } }
    }
    AsyncFunction("received") { env: String -> vault { it.received(env) } }
    AsyncFunction("peer") { p: String -> vault { v -> v.peer(p).let { mapOf("known" to it.known, "verified" to it.verified, "changed" to it.changed) } } }
    AsyncFunction("acceptIdentity") { p: String, shown: String -> vault { it.acceptIdentity(p, shown) } }
    AsyncFunction("setVerified") { p: String, x: Boolean, shown: String -> vault { it.setVerified(p, x, shown) } }
    AsyncFunction("safetyNumber") { p: String -> vault { v -> v.safetyNumber(p).let { mapOf("digits" to it.digits, "qr" to b64(it.qr)) } } }
    AsyncFunction("matchesQr") { p: String, qr: String -> vault { v -> v.matchesQr(p, try { un(qr) } catch (_: IllegalArgumentException) { ByteArray(0) }) } }

    AsyncFunction("encryptFile") { src: String, dst: String -> guard { own(src).inputStream().use { FileCrypto.encrypt(it, own(dst)) }.let { mapOf("key" to b64(it.key), "sha256" to b64(it.sha256), "cipherSize" to it.cipherSize.toDouble(), "size" to it.size.toDouble()) } } }
    AsyncFunction("verifyFile") { src: String, sha: String -> guard { FileCrypto.verify(own(src), un(sha)) } }
    AsyncFunction("decryptFile") { src: String, key: String, dst: String -> guard { FileCrypto.decryptToFile(own(src), un(key), own(dst)) } }
    AsyncFunction("decryptToBase64") { src: String, key: String -> guard {
      val f = own(src); if (f.length() > 16L * 1024 * 1024) throw SecureCoreException("ERR_TOO_LARGE")
      b64(ByteArrayOutputStream().also { FileCrypto.decrypt(f, un(key), it) }.toByteArray())
    } }
    AsyncFunction("fileBase64") { src: String, offset: Double, length: Int -> guard { own(src).let { f -> java.io.RandomAccessFile(f, "r").use { r -> r.seek(offset.toLong()); val b = ByteArray(minOf(length.toLong(), f.length() - offset.toLong()).toInt()); r.readFully(b); b64(b) } } } }

    AsyncFunction("uploadPart") { src: String, offset: Double, length: Int, url: String -> guard { Transfer.uploadPart(own(src), offset.toLong(), length, url) } }
    AsyncFunction("download") { url: String, dst: String, expected: Double -> guard { Transfer.download(url, own(dst), expected.toLong()) } }
    AsyncFunction("compressVideo") { src: String, dst: String, promise: Promise ->
      try { Video.compress(context, own(src), own(dst)) { r -> r.fold({ promise.resolve(it) }, { promise.reject(SecureCoreException("ERR_VIDEO")) }) } } catch (e: Throwable) { promise.reject(SecureCoreException("ERR_VIDEO")) }
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("hideInRecents") { on: Boolean ->
      appContext.currentActivity?.window?.let { if (on) it.addFlags(WindowManager.LayoutParams.FLAG_SECURE) else it.clearFlags(WindowManager.LayoutParams.FLAG_SECURE) }
    }.runOnQueue(Queues.MAIN)
    AsyncFunction("wipe") { guard { synchronized(lock) { open?.close(); open = null; Vault.destroy(dir, ALIAS) } } }
  }

  private fun b64(b: ByteArray): String = Base64.encodeToString(b, Base64.NO_WRAP)
  private fun un(s: String): ByteArray = Base64.decode(s, Base64.DEFAULT)
  private fun map(k: PublicPreKey) = buildMap { put("keyId", k.keyId); put("publicKey", b64(k.publicKey)); k.signature?.let { put("signature", b64(it)) } }
  private fun pre(x: Any?): PublicPreKey? = (x as? Map<*, *>)?.let { PublicPreKey((it["keyId"] as Number).toInt(), un(it["publicKey"] as String), (it["signature"] as? String)?.let(::un)) }

  companion object { private const val ALIAS = "sotto.vault.v1" }
}
