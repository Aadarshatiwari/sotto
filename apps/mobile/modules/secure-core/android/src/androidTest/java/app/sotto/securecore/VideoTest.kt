package app.sotto.securecore

import androidx.test.platform.app.InstrumentationRegistry
import org.junit.Assert.*
import org.junit.Test
import java.io.File
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

class VideoTest {
  private val app = InstrumentationRegistry.getInstrumentation()
  /** A real screen recording: two frames, no sound, and two extra metadata tracks. */
  @Test fun shortRecordingWithExtraTracksConverts() {
    val src = File(app.targetContext.cacheDir, "in.mp4"); val dst = File(app.targetContext.cacheDir, "out.mp4"); dst.delete()
    app.context.assets.open("short-screen-recording.mp4").use { i -> src.outputStream().use { i.copyTo(it) } }
    val done = CountDownLatch(1); var out: Result<Map<String, Any?>>? = null
    app.runOnMainSync { Video.compress(app.targetContext, src, dst) { out = it; done.countDown() } }
    assertTrue("timed out", done.await(40, TimeUnit.SECONDS))
    val r = out!!.getOrThrow()
    assertTrue(dst.length() > 0); assertTrue((r["width"] as Int) > 0); assertNotNull(r["thumb"]); assertFalse(String(dst.readBytes(), Charsets.ISO_8859_1).contains("mett"))
    src.delete(); dst.delete()
  }
}
