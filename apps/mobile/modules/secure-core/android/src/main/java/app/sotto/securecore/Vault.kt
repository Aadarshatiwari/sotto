package app.sotto.securecore

import android.content.ContentValues
import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.security.keystore.StrongBoxUnavailableException
import net.zetetic.database.sqlcipher.SQLiteDatabase
import org.signal.libsignal.protocol.*
import org.signal.libsignal.protocol.ecc.ECKeyPair
import org.signal.libsignal.protocol.ecc.ECPublicKey
import org.signal.libsignal.protocol.fingerprint.NumericFingerprintGenerator
import org.signal.libsignal.protocol.kem.KEMKeyPair
import org.signal.libsignal.protocol.kem.KEMKeyType
import org.signal.libsignal.protocol.kem.KEMPublicKey
import org.signal.libsignal.protocol.message.CiphertextMessage
import org.signal.libsignal.protocol.message.PreKeySignalMessage
import org.signal.libsignal.protocol.message.SignalMessage
import org.signal.libsignal.protocol.state.*
import org.signal.libsignal.protocol.util.KeyHelper
import java.io.File
import java.security.KeyStore
import java.security.MessageDigest
import java.security.SecureRandom
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

class IdentityChangedException : Exception("identity_changed")
class NoSessionYetException(why: String = "", cause: Throwable? = null) : Exception("no_session $why", cause)

data class PublicPreKey(val keyId: Int, val publicKey: ByteArray, val signature: ByteArray?)
data class PublicKeys(val signed: PublicPreKey, val lastResort: PublicPreKey, val ec: List<PublicPreKey>, val kyber: List<PublicPreKey>)
data class Outgoing(val type: Int, val body: ByteArray, val toDevice: String)
data class PeerIdentity(val known: Boolean, val verified: Boolean, val changed: Boolean)
data class SafetyNumber(val digits: String, val qr: ByteArray)

/**
 * Private keys and Signal protocol state, in a SQLCipher database whose key is wrapped by Android Keystore.
 * Nothing here returns a private key. Every change to a session commits together with the message it produced.
 */
class Vault(private val dir: File, private val alias: String) : SignalProtocolStore, AutoCloseable {
  private val db: SQLiteDatabase
  private val random = SecureRandom()

  init {
    dir.mkdirs()
    val key = loadOrCreateKey()
    // x'..' tells SQLCipher this is a raw 256-bit key, not a passphrase.
    val raw = ("x'" + key.joinToString("") { "%02x".format(it) } + "'").toByteArray(Charsets.US_ASCII)
    key.fill(0)
    db = SQLiteDatabase.openOrCreateDatabase(File(dir, "vault.db").path, raw, null, null, null)
    val cipher = db.rawQuery("PRAGMA cipher_version", null).use { if (it.moveToFirst()) it.getString(0) else null }
    check(!cipher.isNullOrEmpty()) { "SQLCipher is not active" }
    db.rawQuery("PRAGMA synchronous = FULL", null).use { it.moveToFirst() }
    db.rawQuery("PRAGMA secure_delete = ON", null).use { it.moveToFirst() }
    for (sql in SCHEMA) db.execSQL(sql)
  }

  override fun close() = db.close()

  // ---- Key wrapping ----
  private fun loadOrCreateKey(): ByteArray {
    val file = File(dir, "vault.key")
    val ks = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
    if (file.exists()) {
      val wrapped = file.readBytes()
      val k = ks.getKey(alias, null) as? SecretKey ?: throw IllegalStateException("vault key missing")
      val c = Cipher.getInstance("AES/GCM/NoPadding")
      c.init(Cipher.DECRYPT_MODE, k, GCMParameterSpec(128, wrapped, 0, 12))
      return c.doFinal(wrapped, 12, wrapped.size - 12)
    }
    check(!File(dir, "vault.db").exists()) { "vault key file missing" }
    val key = ByteArray(32).also(random::nextBytes)
    val c = Cipher.getInstance("AES/GCM/NoPadding")
    c.init(Cipher.ENCRYPT_MODE, createWrappingKey())
    val tmp = File(dir, "vault.key.tmp")
    tmp.outputStream().use { it.write(c.iv); it.write(c.doFinal(key)); it.fd.sync() }
    check(tmp.renameTo(file)) { "could not save vault key" }
    return key
  }
  private fun createWrappingKey(): SecretKey {
    fun make(strongBox: Boolean): SecretKey = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").run {
      init(KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
        .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
        .setKeySize(256).apply { if (strongBox) setIsStrongBoxBacked(true) }.build())
      generateKey()
    }
    if (android.os.Build.VERSION.SDK_INT >= 28) try { return make(true) } catch (_: StrongBoxUnavailableException) {}
    return make(false)
  }

  // ---- Small helpers ----
  private inline fun <T> tx(block: () -> T): T {
    db.beginTransaction()
    try { val r = block(); db.setTransactionSuccessful(); return r } finally { db.endTransaction() }
  }
  private fun blob(sql: String, vararg args: Any?): ByteArray? = db.rawQuery(sql, *args).use { if (it.moveToFirst()) it.getBlob(0) else null }
  private fun blobs(sql: String, vararg args: Any?): List<ByteArray> = db.rawQuery(sql, *args).use { c -> buildList { while (c.moveToNext()) add(c.getBlob(0)) } }
  private fun count(sql: String, vararg args: Any?): Int = db.rawQuery(sql, *args).use { it.moveToFirst(); it.getInt(0) }
  private fun put(table: String, vararg v: Pair<String, Any?>) {
    val cv = ContentValues()
    for ((k, x) in v) when (x) { null -> cv.putNull(k); is ByteArray -> cv.put(k, x); is Int -> cv.put(k, x); is Long -> cv.put(k, x); is String -> cv.put(k, x); else -> error("type") }
    db.insertWithOnConflict(table, null, cv, SQLiteDatabase.CONFLICT_REPLACE)
  }
  fun getSecret(k: String): String? = blob("SELECT v FROM kv WHERE k = ?", "s:$k")?.toString(Charsets.UTF_8)
  fun setSecret(k: String, v: String?) { if (v == null) db.execSQL("DELETE FROM kv WHERE k = ?", arrayOf("s:$k")) else put("kv", "k" to "s:$k", "v" to v.toByteArray()) }
  /** Random key for the message database, created once. */
  fun messageDbKey(): String = getSecret("message_db_key") ?: ByteArray(32).also(random::nextBytes).joinToString("") { "%02x".format(it) }.also { setSecret("message_db_key", it) }

  // ---- Our identity and prekeys ----
  fun hasIdentity() = blob("SELECT v FROM kv WHERE k = 'identity'") != null
  fun createIdentity() = tx {
    if (!hasIdentity()) {
      put("kv", "k" to "identity", "v" to IdentityKeyPair.generate().serialize())
      put("kv", "k" to "registration", "v" to KeyHelper.generateRegistrationId(false).toString().toByteArray())
      put("kv", "k" to "next_key", "v" to (1 + random.nextInt(1_000_000)).toString().toByteArray())
    }
  }
  override fun getIdentityKeyPair(): IdentityKeyPair = IdentityKeyPair(blob("SELECT v FROM kv WHERE k = 'identity'") ?: error("no identity"))
  override fun getLocalRegistrationId(): Int = String(blob("SELECT v FROM kv WHERE k = 'registration'") ?: error("no identity")).toInt()
  private fun local() = SignalProtocolAddress(getSecret("account_id") ?: error("no account"), DEVICE)
  private fun addr(peer: String) = SignalProtocolAddress(peer, DEVICE)
  // libsignal 0.110 orders these two constructors differently: the builder takes (remote, local), the cipher (local, remote).
  // Both arguments have the same type, so the compiler cannot catch a mix-up. Check again on every upgrade.
  private fun builder(peer: String) = SessionBuilder(this, addr(peer), local())
  private fun cipher(peer: String) = SessionCipher(this, local(), addr(peer))

  /** Creates new keys, stores the private halves and returns the public ones for upload. */
  fun generateKeys(n: Int): PublicKeys = tx {
    require(n in 0..100)
    val me = identityKeyPair.privateKey
    val now = System.currentTimeMillis()
    var next = String(blob("SELECT v FROM kv WHERE k = 'next_key'")!!).toInt()
    fun id(): Int { val v = next; next = if (next >= 0xfffffe) 1 else next + 1; return v }
    fun kyber(last: Boolean): PublicPreKey {
      val kp = KEMKeyPair.generate(KEMKeyType.KYBER_1024); val pub = kp.publicKey.serialize(); val sig = me.calculateSignature(pub); val i = id()
      put("prekey", "kind" to "kyber", "id" to i, "record" to KyberPreKeyRecord(i, now, kp, sig).serialize(), "created" to now, "last_resort" to if (last) 1 else 0)
      return PublicPreKey(i, pub, sig)
    }
    val sp = ECKeyPair.generate(); val spPub = sp.publicKey.serialize(); val spSig = me.calculateSignature(spPub); val spId = id()
    storeSignedPreKey(spId, SignedPreKeyRecord(spId, now, sp, spSig))
    val ec = List(n) { val k = ECKeyPair.generate(); val i = id(); storePreKey(i, PreKeyRecord(i, k)); PublicPreKey(i, k.publicKey.serialize(), null) }
    val out = PublicKeys(PublicPreKey(spId, spPub, spSig), kyber(true), ec, List(n) { kyber(false) })
    put("kv", "k" to "next_key", "v" to next.toString().toByteArray())
    put("kv", "k" to "keys_at", "v" to now.toString().toByteArray())
    // Replaced long-lived keys stay for 30 days so that delayed first messages still open, then go for forward secrecy.
    val old = now - RETAIN_MS
    db.execSQL("DELETE FROM prekey WHERE (kind = 'signed' OR last_resort = 1) AND created < ? AND id NOT IN (?, ?)", arrayOf<Any>(old, spId, out.lastResort.keyId))
    db.execSQL("DELETE FROM used_base WHERE created < ?", arrayOf<Any>(old))
    out
  }
  fun keysAgeMs(): Long = System.currentTimeMillis() - (blob("SELECT v FROM kv WHERE k = 'keys_at'")?.let { String(it).toLong() } ?: 0L)

  // ---- Sessions ----
  /** Starts a session from a server bundle. A different identity key than before is recorded and refused. */
  fun startSession(peer: String, device: String, registrationId: Int, identity: ByteArray, signed: PublicPreKey, ec: PublicPreKey?, kyber: PublicPreKey) {
    val key = IdentityKey(identity)
    val known = getIdentity(addr(peer))
    if (known != null && known != key) {
      tx { saveIdentity(addr(peer), key); deleteSession(addr(peer)); db.execSQL("DELETE FROM outbox WHERE peer = ?", arrayOf(peer)) }
      throw IdentityChangedException()
    }
    if (peer(peer).changed) throw IdentityChangedException()
    tx {
      val b = PreKeyBundle(registrationId, DEVICE, ec?.keyId ?: PreKeyBundle.NULL_PRE_KEY_ID, ec?.let { ECPublicKey(it.publicKey) },
        signed.keyId, ECPublicKey(signed.publicKey), signed.signature!!, key, kyber.keyId, KEMPublicKey(kyber.publicKey), kyber.signature!!)
      builder(peer).process(b)
      put("peer_device", "peer" to peer, "device" to device)
    }
  }
  fun hasSession(peer: String) = containsSession(addr(peer))

  /** Encrypts once per message id. Asking again returns the same bytes, so a retry never advances the ratchet. */
  fun encrypt(peer: String, msgId: String, text: ByteArray): Outgoing = tx {
    if (peer(peer).changed) throw IdentityChangedException()
    pending(peer, msgId)?.let { return@tx it }
    if (!containsSession(addr(peer))) throw NoSessionYetException("none stored")
    val m = try { cipher(peer).encrypt(pad(text)) } catch (e: NoSessionException) { throw NoSessionYetException("unusable", e) }
    val type = when (m.type) { CiphertextMessage.WHISPER_TYPE -> 2; CiphertextMessage.PREKEY_TYPE -> 3; else -> error("unexpected type") }
    val device = db.rawQuery("SELECT device FROM peer_device WHERE peer = ?", peer).use { if (it.moveToFirst()) it.getString(0) else throw NoSessionYetException("no device") }
    put("outbox", "peer" to peer, "msg_id" to msgId, "device" to device, "type" to type, "body" to m.serialize())
    Outgoing(type, m.serialize(), device)
  }
  private fun pending(peer: String, msgId: String): Outgoing? = db.rawQuery("SELECT type, body, device FROM outbox WHERE peer = ? AND msg_id = ?", peer, msgId)
    .use { if (it.moveToFirst()) Outgoing(it.getInt(0), it.getBlob(1), it.getString(2)) else null }
  fun sent(peer: String, msgId: String) = db.execSQL("DELETE FROM outbox WHERE peer = ? AND msg_id = ?", arrayOf(peer, msgId))
  /** The peer has a new phone: nothing encrypted for the old one can be delivered. */
  fun forgetDevice(peer: String) = tx { db.execSQL("DELETE FROM outbox WHERE peer = ?", arrayOf(peer)); deleteSession(addr(peer)) }

  /**
   * Decrypts an envelope and stores the result in the inbox in the same transaction as the ratchet step.
   * Calling again before [received] returns the stored copy. Any failure rolls everything back.
   */
  fun decrypt(envId: String, peer: String, device: String, type: Int, body: ByteArray): ByteArray = tx {
    blob("SELECT content FROM inbox WHERE env_id = ?", envId)?.let { return@tx it }
    val c = cipher(peer)
    val text = unpad(when (type) { 3 -> c.decrypt(PreKeySignalMessage(body)); 2 -> c.decrypt(SignalMessage(body)); else -> throw InvalidMessageException("type") })
    put("inbox", "env_id" to envId, "content" to text)
    put("peer_device", "peer" to peer, "device" to device)
    text
  }
  fun received(envId: String) = db.execSQL("DELETE FROM inbox WHERE env_id = ?", arrayOf(envId))

  // ---- Peer identities ----
  fun peer(peer: String): PeerIdentity = db.rawQuery("SELECT verified, changed FROM peer_identity WHERE peer = ?", peer)
    .use { if (it.moveToFirst()) PeerIdentity(true, it.getInt(0) == 1, it.getInt(1) == 1) else PeerIdentity(false, false, false) }
  /** [shown] is the safety number the person saw. If the key changed again since then, nothing is approved. */
  fun acceptIdentity(peer: String, shown: String) = tx { stillShown(peer, shown); db.execSQL("UPDATE peer_identity SET changed = 0 WHERE peer = ?", arrayOf(peer)) }
  private fun stillShown(peer: String, shown: String) { if (safetyNumber(peer).digits != shown) throw IdentityChangedException() }
  fun setVerified(peer: String, v: Boolean, shown: String) = tx { stillShown(peer, shown); db.execSQL("UPDATE peer_identity SET verified = ?, changed = CASE WHEN ? THEN 0 ELSE changed END WHERE peer = ?", arrayOf<Any>(if (v) 1 else 0, if (v) 1 else 0, peer)) }
  private fun fingerprint(peer: String) = NumericFingerprintGenerator(5200).createFor(2, local().name.toByteArray(), identityKeyPair.publicKey, peer.toByteArray(), getIdentity(addr(peer)) ?: throw NoSessionYetException())
  fun safetyNumber(peer: String): SafetyNumber = fingerprint(peer).let { SafetyNumber(it.displayableFingerprint.displayText, it.scannableFingerprint.serialized) }
  fun matchesQr(peer: String, scanned: ByteArray): Boolean = try { fingerprint(peer).scannableFingerprint.compareTo(scanned) } catch (e: NoSessionYetException) { throw e } catch (_: Exception) { false }

  override fun getIdentity(a: SignalProtocolAddress): IdentityKey? = blob("SELECT identity FROM peer_identity WHERE peer = ?", a.name)?.let { IdentityKey(it) }
  override fun saveIdentity(a: SignalProtocolAddress, key: IdentityKey): IdentityKeyStore.IdentityChange {
    val old = getIdentity(a)
    if (old == key) return IdentityKeyStore.IdentityChange.NEW_OR_UNCHANGED
    put("peer_identity", "peer" to a.name, "identity" to key.serialize(), "verified" to 0, "changed" to if (old == null) 0 else 1)
    return if (old == null) IdentityKeyStore.IdentityChange.NEW_OR_UNCHANGED else IdentityKeyStore.IdentityChange.REPLACED_EXISTING
  }
  /** Receiving under a new key is allowed and flagged. Sending needs a known key with no unaccepted change. */
  override fun isTrustedIdentity(a: SignalProtocolAddress, key: IdentityKey, d: IdentityKeyStore.Direction): Boolean =
    d == IdentityKeyStore.Direction.RECEIVING || getIdentity(a).let { it == null || (it == key && !peer(a.name).changed) }

  // ---- libsignal storage callbacks ----
  override fun loadPreKey(id: Int) = PreKeyRecord(blob("SELECT record FROM prekey WHERE kind = 'ec' AND id = ?", id) ?: throw InvalidKeyIdException("no prekey"))
  override fun storePreKey(id: Int, r: PreKeyRecord) = put("prekey", "kind" to "ec", "id" to id, "record" to r.serialize(), "created" to System.currentTimeMillis(), "last_resort" to 0)
  override fun containsPreKey(id: Int) = count("SELECT count(*) FROM prekey WHERE kind = 'ec' AND id = ?", id) > 0
  override fun removePreKey(id: Int) = db.execSQL("DELETE FROM prekey WHERE kind = 'ec' AND id = ?", arrayOf<Any>(id))
  override fun loadSignedPreKey(id: Int) = SignedPreKeyRecord(blob("SELECT record FROM prekey WHERE kind = 'signed' AND id = ?", id) ?: throw InvalidKeyIdException("no signed prekey"))
  override fun loadSignedPreKeys() = blobs("SELECT record FROM prekey WHERE kind = 'signed'").map { SignedPreKeyRecord(it) }
  override fun storeSignedPreKey(id: Int, r: SignedPreKeyRecord) = put("prekey", "kind" to "signed", "id" to id, "record" to r.serialize(), "created" to System.currentTimeMillis(), "last_resort" to 0)
  override fun containsSignedPreKey(id: Int) = count("SELECT count(*) FROM prekey WHERE kind = 'signed' AND id = ?", id) > 0
  override fun removeSignedPreKey(id: Int) = db.execSQL("DELETE FROM prekey WHERE kind = 'signed' AND id = ?", arrayOf<Any>(id))
  override fun loadKyberPreKey(id: Int) = KyberPreKeyRecord(blob("SELECT record FROM prekey WHERE kind = 'kyber' AND id = ?", id) ?: throw InvalidKeyIdException("no kyber prekey"))
  override fun loadKyberPreKeys() = blobs("SELECT record FROM prekey WHERE kind = 'kyber'").map { KyberPreKeyRecord(it) }
  override fun storeKyberPreKey(id: Int, r: KyberPreKeyRecord) = put("prekey", "kind" to "kyber", "id" to id, "record" to r.serialize(), "created" to System.currentTimeMillis(), "last_resort" to 0)
  override fun containsKyberPreKey(id: Int) = count("SELECT count(*) FROM prekey WHERE kind = 'kyber' AND id = ?", id) > 0
  override fun markKyberPreKeyUsed(id: Int, signedId: Int, baseKey: ECPublicKey) {
    if (count("SELECT count(*) FROM prekey WHERE kind = 'kyber' AND id = ? AND last_resort = 1", id) == 0) {
      db.execSQL("DELETE FROM prekey WHERE kind = 'kyber' AND id = ?", arrayOf<Any>(id)); return
    }
    // A last-resort key is reusable, so the same first message must not be accepted twice with it.
    if (count("SELECT count(*) FROM used_base WHERE kyber = ? AND signed = ? AND base = ?", id, signedId, baseKey.serialize()) > 0) throw ReusedBaseKeyException()
    put("used_base", "kyber" to id, "signed" to signedId, "base" to baseKey.serialize(), "created" to System.currentTimeMillis())
  }
  override fun loadSession(a: SignalProtocolAddress): SessionRecord? = blob("SELECT record FROM session WHERE peer = ?", a.name)?.let { SessionRecord(it) }
  override fun loadExistingSessions(l: List<SignalProtocolAddress>) = l.map { loadSession(it) ?: throw NoSessionException("no session") }
  override fun getSubDeviceSessions(name: String): List<Int> = emptyList()
  override fun storeSession(a: SignalProtocolAddress, r: SessionRecord) = put("session", "peer" to a.name, "record" to r.serialize())
  override fun containsSession(a: SignalProtocolAddress) = loadSession(a)?.hasSenderChain() ?: false
  override fun deleteSession(a: SignalProtocolAddress) = db.execSQL("DELETE FROM session WHERE peer = ?", arrayOf(a.name))
  override fun deleteAllSessions(name: String) = db.execSQL("DELETE FROM session WHERE peer = ?", arrayOf(name))
  // Groups are not in version 1.
  override fun storeSenderKey(a: SignalProtocolAddress, id: java.util.UUID, r: org.signal.libsignal.protocol.groups.state.SenderKeyRecord) = throw UnsupportedOperationException()
  override fun loadSenderKey(a: SignalProtocolAddress, id: java.util.UUID) = throw UnsupportedOperationException()

  companion object {
    const val DEVICE = 1
    private const val RETAIN_MS = 30L * 86_400_000
    private const val BLOCK = 160
    init { System.loadLibrary("sqlcipher") }

    /** Hides the exact length: 0x80, then zeros up to a multiple of 160 bytes. */
    fun pad(b: ByteArray): ByteArray = b.copyOf((b.size / BLOCK + 1) * BLOCK).also { it[b.size] = 0x80.toByte() }
    fun unpad(b: ByteArray): ByteArray {
      var i = b.size - 1
      while (i >= 0 && b[i] == 0.toByte()) i--
      if (i < 0 || b[i] != 0x80.toByte()) throw InvalidMessageException("padding")
      return b.copyOf(i)
    }
    fun destroy(dir: File, alias: String) {
      // The key goes first: once it is gone the database is unreadable even if file deletion is interrupted.
      KeyStore.getInstance("AndroidKeyStore").apply { load(null); if (containsAlias(alias)) deleteEntry(alias) }
      dir.deleteRecursively()
    }
    private val SCHEMA = listOf(
      "CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v BLOB NOT NULL)",
      "CREATE TABLE IF NOT EXISTS prekey (kind TEXT, id INTEGER, record BLOB NOT NULL, created INTEGER NOT NULL, last_resort INTEGER NOT NULL, PRIMARY KEY (kind, id))",
      "CREATE TABLE IF NOT EXISTS used_base (kyber INTEGER, signed INTEGER, base BLOB, created INTEGER NOT NULL, PRIMARY KEY (kyber, signed, base))",
      "CREATE TABLE IF NOT EXISTS session (peer TEXT PRIMARY KEY, record BLOB NOT NULL)",
      "CREATE TABLE IF NOT EXISTS peer_identity (peer TEXT PRIMARY KEY, identity BLOB NOT NULL, verified INTEGER NOT NULL, changed INTEGER NOT NULL)",
      "CREATE TABLE IF NOT EXISTS peer_device (peer TEXT PRIMARY KEY, device TEXT NOT NULL)",
      "CREATE TABLE IF NOT EXISTS outbox (peer TEXT, msg_id TEXT, device TEXT NOT NULL, type INTEGER NOT NULL, body BLOB NOT NULL, PRIMARY KEY (peer, msg_id))",
      "CREATE TABLE IF NOT EXISTS inbox (env_id TEXT PRIMARY KEY, content BLOB NOT NULL)",
    )
  }
}
