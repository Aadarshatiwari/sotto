package app.sotto.securecore

import android.content.Context
import android.graphics.Bitmap
import android.media.MediaMetadataRetriever
import android.net.Uri
import android.util.Base64
import androidx.annotation.OptIn
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.MimeTypes
import androidx.media3.common.util.UnstableApi
import androidx.media3.container.MdtaMetadataEntry
import androidx.media3.container.Mp4LocationData
import androidx.media3.effect.Presentation
import androidx.media3.transformer.*
import java.io.ByteArrayOutputStream
import java.io.File

/** Re-encodes to 720p H.264 and drops location and other descriptive metadata. */
@OptIn(UnstableApi::class)
object Video {
  fun compress(context: Context, src: File, dst: File, done: (Result<Map<String, Any?>>) -> Unit) {
    val muxer = InAppMp4Muxer.Factory { entries -> entries.removeAll { it is Mp4LocationData || it is MdtaMetadataEntry } }
    val t = Transformer.Builder(context).setVideoMimeType(MimeTypes.VIDEO_H264).setAudioMimeType(MimeTypes.AUDIO_AAC).setMuxerFactory(muxer)
      .addListener(object : Transformer.Listener {
        override fun onCompleted(c: Composition, r: ExportResult) = done(runCatching { info(dst) })
        override fun onError(c: Composition, r: ExportResult, e: ExportException) { dst.delete(); done(Result.failure(e)) }
      }).build()
    val height = MediaMetadataRetriever().run { try { setDataSource(src.path); listOf(MediaMetadataRetriever.METADATA_KEY_VIDEO_HEIGHT, MediaMetadataRetriever.METADATA_KEY_VIDEO_WIDTH).mapNotNull { extractMetadata(it)?.toInt() }.min() } finally { release() } }
    val item = EditedMediaItem.Builder(MediaItem.Builder().setUri(Uri.fromFile(src)).setMediaMetadata(MediaMetadata.EMPTY).build())
      .setEffects(Effects(emptyList(), listOf(Presentation.createForShortSide(minOf(720, height))))).build()
    t.start(item, dst.path)
  }
  private fun info(f: File): Map<String, Any?> = MediaMetadataRetriever().run {
    try {
      setDataSource(f.path)
      check(extractMetadata(MediaMetadataRetriever.METADATA_KEY_LOCATION) == null) { "location survived" }
      fun n(k: Int) = extractMetadata(k)?.toIntOrNull() ?: 0
      val turned = n(MediaMetadataRetriever.METADATA_KEY_VIDEO_ROTATION) % 180 != 0
      val w = n(MediaMetadataRetriever.METADATA_KEY_VIDEO_WIDTH); val h = n(MediaMetadataRetriever.METADATA_KEY_VIDEO_HEIGHT)
      val thumb = getFrameAtTime(0)?.let { b -> val k = 160f / maxOf(b.width, b.height); val s = Bitmap.createScaledBitmap(b, maxOf(1, (b.width * k).toInt()), maxOf(1, (b.height * k).toInt()), true)
        ByteArrayOutputStream().also { s.compress(Bitmap.CompressFormat.JPEG, 50, it) }.toByteArray().let { Base64.encodeToString(it, Base64.NO_WRAP) } }
      mapOf("width" to (if (turned) h else w), "height" to (if (turned) w else h), "durationMs" to n(MediaMetadataRetriever.METADATA_KEY_DURATION), "thumb" to thumb)
    } finally { release() }
  }
}
