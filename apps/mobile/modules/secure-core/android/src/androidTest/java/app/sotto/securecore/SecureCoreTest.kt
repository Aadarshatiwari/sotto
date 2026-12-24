package app.sotto.securecore

import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.After
import org.junit.Assert.*
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.signal.libsignal.protocol.DuplicateMessageException
import org.signal.libsignal.protocol.InvalidMessageException
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.File
import java.util.Random
import java.util.UUID

@RunWith(AndroidJUnit4::class)
class SecureCoreTest {
  private val root = File(InstrumentationRegistry.getInstrumentation().targetContext.noBackupFilesDir, "t" + UUID.randomUUID())
  private val aliases = mutableListOf<String>()
  private lateinit var a: Vault
  private lateinit var b: Vault

  private fun open(n: String): Vault { val al = "test.${root.name}.$n"; if (al !in aliases) aliases += al; return Vault(File(root, n), al) }
  private fun fresh(n: String, account: String = n) = open(n).apply { createIdentity(); setSecret("account_id", account) }
  private fun connect(from: Vault, to: Vault, peer: String, n: Int = 1) {
    val k = to.generateKeys(n)
    from.startSession(peer, "dev-$peer", to.localRegistrationId, to.identityKeyPair.publicKey.serialize(), k.signed, k.ec.firstOrNull(), k.kyber.firstOrNull() ?: k.lastResort)
  }
  private var n = 0
  private fun Vault.enc(peer: String, s: String) = encrypt(peer, "m${n++}", s.toByteArray())
  private fun Vault.dec(peer: String, m: Outgoing, env: String = "e${n++}") = String(decrypt(env, peer, "dev-$peer", m.type, m.body))

  @Before fun setUp() { a = fresh("a"); b = fresh("b"); connect(a, b, "b") }
  @After fun tearDown() { a.close(); b.close(); aliases.forEach { Vault.destroy(File(root, it.substringAfterLast('.')), it) }; root.deleteRecursively() }

  @Test fun conversationBothWays() {
    assertEquals("hello", b.dec("a", a.enc("b", "hello")))
    assertEquals("hi", a.dec("b", b.enc("a", "hi")))
    assertEquals(2, a.enc("b", "x").type)
  }
  @Test fun outOfOrderAndReplay() {
    val m = List(4) { a.enc("b", "$it") }
    assertEquals("3", b.dec("a", m[3])); assertEquals("0", b.dec("a", m[0]))
    assertThrows(DuplicateMessageException::class.java) { b.dec("a", m[3]) }
    assertEquals("2", b.dec("a", m[2])); assertEquals("1", b.dec("a", m[1]))
  }
  @Test fun tamperingIsRejectedAndHarmless() {
    b.dec("a", a.enc("b", "first")); a.dec("b", b.enc("a", "reply"))
    val m = a.enc("b", "intact")
    for (i in listOf(0, 1, m.body.size / 2, m.body.size - 1)) {
      val bad = m.body.clone().also { it[i] = (it[i].toInt() xor 1).toByte() }
      assertThrows(Exception::class.java) { b.dec("a", Outgoing(m.type, bad, m.toDevice)) }
    }
    assertEquals("intact", b.dec("a", m))
  }
  @Test fun crashAfterDecryptDoesNotLoseTheMessage() {
    val m = a.enc("b", "keep me")
    assertEquals("keep me", b.dec("a", m, "env1"))
    b.close(); b = open("b") // the process died before the app saved the message
    assertEquals("keep me", b.dec("a", m, "env1"))
    b.received("env1")
    assertThrows(DuplicateMessageException::class.java) { b.dec("a", m, "env1") }
  }
  @Test fun retrySendsIdenticalBytes() {
    val x = a.encrypt("b", "same", "t".toByteArray())
    a.close(); a = open("a")
    assertArrayEquals(x.body, a.encrypt("b", "same", "t".toByteArray()).body)
    a.sent("b", "same")
    assertFalse(x.body.contentEquals(a.encrypt("b", "same", "t".toByteArray()).body))
  }
  @Test fun changedKeyBlocksSendingUntilAccepted() {
    b.dec("a", a.enc("b", "x")); a.setVerified("b", true, a.safetyNumber("b").digits); val seen = a.safetyNumber("b").digits
    val b2 = fresh("b2", "b")
    try {
      assertThrows(IdentityChangedException::class.java) { connect(a, b2, "b") }
      assertTrue(a.peer("b").changed); assertFalse(a.peer("b").verified)
      assertThrows(IdentityChangedException::class.java) { a.enc("b", "no") }
      assertThrows(IdentityChangedException::class.java) { connect(a, b2, "b") }
      // Approving the number that was on screen before the change must not approve the new key.
      assertThrows(IdentityChangedException::class.java) { a.acceptIdentity("b", seen) }
      assertThrows(IdentityChangedException::class.java) { a.setVerified("b", true, seen) }
      assertTrue(a.peer("b").changed)
      a.acceptIdentity("b", a.safetyNumber("b").digits); connect(a, b2, "b")
      assertEquals("yes", b2.dec("a", a.enc("b", "yes")))
    } finally { b2.close() }
  }
  @Test fun incomingFromNewKeyIsFlaggedAndPausesReplies() {
    b.dec("a", a.enc("b", "x"))
    val a2 = fresh("a2", "a")
    try {
      connect(a2, b, "b")
      assertEquals("new phone", b.dec("a", a2.enc("b", "new phone")))
      assertTrue(b.peer("a").changed)
      assertThrows(IdentityChangedException::class.java) { b.enc("a", "reply") }
    } finally { a2.close() }
  }
  @Test fun noSessionMeansNoSend() { assertThrows(NoSessionYetException::class.java) { a.enc("stranger", "x") } }
  @Test fun forgedPrekeySignatureIsRefused() {
    val c = fresh("c"); val k = c.generateKeys(1); val other = b.generateKeys(1)
    assertThrows(Exception::class.java) { a.startSession("c", "d", c.localRegistrationId, c.identityKeyPair.publicKey.serialize(), other.signed, k.ec[0], k.kyber[0]) }
    assertThrows(Exception::class.java) { a.startSession("c", "d", c.localRegistrationId, c.identityKeyPair.publicKey.serialize(), k.signed, k.ec[0], other.kyber[0]) }
    assertFalse(a.hasSession("c")); c.close()
  }
  @Test fun oneTimeKeysAreConsumedAndLastResortCannotBeReplayed() {
    val c = fresh("c"); connect(c, b, "b", 0)
    val m = c.enc("b", "first"); assertEquals(3, m.type)
    assertEquals("first", b.dec("c", m))
    b.forgetDevice("c") // even with the session gone, the same first message is refused
    assertThrows(Exception::class.java) { b.dec("c", m) }
    c.close()
  }
  @Test fun safetyNumbersMatchAndDetectSubstitution() {
    b.dec("a", a.enc("b", "x"))
    assertEquals(a.safetyNumber("b").digits, b.safetyNumber("a").digits)
    assertEquals(60, a.safetyNumber("b").digits.length)
    assertTrue(a.matchesQr("b", b.safetyNumber("a").qr))
    val m = fresh("m", "a"); connect(m, b, "b")
    assertFalse(a.matchesQr("b", m.safetyNumber("b").qr) && m.safetyNumber("b").digits == a.safetyNumber("b").digits)
    assertFalse(a.matchesQr("b", byteArrayOf(1, 2, 3))); m.close()
  }
  @Test fun vaultFilesAreEncrypted() {
    a.setSecret("marker", "FINDME-PLAINTEXT"); a.enc("b", "x"); a.close()
    val files = File(root, "a").listFiles()!!
    assertTrue(files.any { it.name == "vault.db" && it.length() > 4096 })
    for (f in files) { val t = String(f.readBytes(), Charsets.ISO_8859_1); assertFalse(f.name, t.contains("FINDME")); assertFalse(f.name, t.startsWith("SQLite format 3")); assertFalse(f.name, t.contains("CREATE TABLE")) }
    a = open("a"); assertEquals("FINDME-PLAINTEXT", a.getSecret("marker"))
  }
  @Test fun paddingHidesLengthAndRoundTrips() {
    for (l in listOf(0, 1, 159, 160, 161, 5000)) { val x = ByteArray(l) { 0 }; assertEquals(0, Vault.pad(x).size % 160); assertArrayEquals(x, Vault.unpad(Vault.pad(x))) }
    assertEquals(a.enc("b", "a").body.size, a.enc("b", "a".repeat(100)).body.size)
    assertThrows(InvalidMessageException::class.java) { Vault.unpad(ByteArray(160)) }
  }

  // ---- Files ----
  private fun roundTrip(size: Int) {
    val data = ByteArray(size).also { Random(size.toLong()).nextBytes(it) }; val f = File(root, "f$size")
    val e = FileCrypto.encrypt(ByteArrayInputStream(data), f)
    assertEquals(f.length(), e.cipherSize); assertEquals(size.toLong(), e.size); assertTrue(FileCrypto.verify(f, e.sha256))
    assertArrayEquals(data, ByteArrayOutputStream().also { FileCrypto.decrypt(f, e.key, it) }.toByteArray())
  }
  @Test fun filesOfEverySizeRoundTrip() { for (s in listOf(0, 1, 65535, 65536, 65537, 131072, 1_000_000)) roundTrip(s) }
  @Test fun damagedFilesAreRejected() {
    val c = 65536 + 17; val f = File(root, "x")
    val e = FileCrypto.encrypt(ByteArrayInputStream(ByteArray(200_000) { 7 }), f); val good = f.readBytes()
    fun bad(why: String, b: ByteArray, key: ByteArray = e.key) {
      f.writeBytes(b); val out = File(root, "out")
      assertThrows(why, TamperedFileException::class.java) { FileCrypto.decryptToFile(f, key, out) }
      assertFalse(out.exists()); assertFalse(File(out.path + ".part").exists())
      if (key === e.key) assertFalse(why, FileCrypto.verify(f, e.sha256))
    }
    for (i in listOf(0, 30, good.size / 2, good.size - 1)) bad("flip $i", good.clone().also { it[i] = (it[i].toInt() xor 1).toByte() })
    bad("truncated at a chunk", good.copyOf(24 + c)); bad("truncated", good.copyOf(good.size - 5)); bad("empty", ByteArray(0)); bad("extended", good + 0)
    bad("reordered", good.copyOf(24) + good.copyOfRange(24 + c, 24 + 2 * c) + good.copyOfRange(24, 24 + c) + good.copyOfRange(24 + 2 * c, good.size))
    bad("wrong key", good, ByteArray(32))
  }
  @Test fun largeFileUsesConstantMemory() {
    val total = 100L * 1024 * 1024; val f = File(root, "big")
    val src = object : java.io.InputStream() { var left = total; override fun read() = if (left-- > 0) 1 else -1
      override fun read(b: ByteArray, o: Int, l: Int): Int { if (left <= 0) return -1; val k = minOf(l.toLong(), left).toInt(); left -= k; return k } }
    val rt = Runtime.getRuntime(); rt.gc(); val before = rt.totalMemory() - rt.freeMemory()
    var peak = 0L; val e = FileCrypto.encrypt(src, f)
    var seen = 0L
    FileCrypto.decrypt(f, e.key, object : java.io.OutputStream() { override fun write(b: Int) {} ; override fun write(b: ByteArray, o: Int, l: Int) { seen += l; if (seen % (8 shl 20) == 0L) { rt.gc(); peak = maxOf(peak, rt.totalMemory() - rt.freeMemory()) } } })
    assertEquals(total, seen); assertTrue("grew ${(peak - before) shr 20} MB", peak - before < 20L shl 20)
  }
  @Test fun downloadsResumeAndWrongSizesFailForGood() {
    val part = File(root, "d.part"); val data = ByteArray(100_000) { it.toByte() }
    Transfer.receive(200, 100_000, { ByteArrayInputStream(data) }, part, 100_000); assertArrayEquals(data, part.readBytes())
    part.writeBytes(data.copyOf(40_000)); Transfer.receive(206, 60_000, { ByteArrayInputStream(data.copyOfRange(40_000, 100_000)) }, part, 100_000); assertArrayEquals(data, part.readBytes())
    part.delete(); assertThrows(TamperedFileException::class.java) { Transfer.receive(200, 100_000, { throw AssertionError("must not read") }, part, 50) }
    assertThrows(TamperedFileException::class.java) { Transfer.receive(200, -1, { ByteArrayInputStream(data) }, part, 50) }; assertFalse(part.exists())
    assertThrows(TransferException::class.java) { Transfer.receive(503, 0, { ByteArrayInputStream(data) }, part, 50) }
  }
  @Test fun eachFileGetsItsOwnKey() {
    val x = FileCrypto.encrypt(ByteArrayInputStream(ByteArray(10)), File(root, "1")); val y = FileCrypto.encrypt(ByteArrayInputStream(ByteArray(10)), File(root, "2"))
    assertFalse(x.key.contentEquals(y.key)); assertFalse(x.sha256.contentEquals(y.sha256))
  }
}
