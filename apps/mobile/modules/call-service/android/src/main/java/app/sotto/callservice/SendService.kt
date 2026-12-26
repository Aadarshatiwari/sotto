package app.sotto.callservice

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import com.facebook.react.bridge.Arguments
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import com.facebook.react.HeadlessJsTaskService
import com.facebook.react.jstasks.HeadlessJsTaskConfig

/**
 * Lets what was being sent finish after the person leaves the app. Android freezes apps in the background, and React Native stops
 * its timers there; a foreground service with a JavaScript task prevents both. It ends by itself as soon as everything is sent.
 */
class SendService : HeadlessJsTaskService() {
  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    if (Build.VERSION.SDK_INT >= 26) getSystemService(NotificationManager::class.java).createNotificationChannel(NotificationChannel(CHANNEL, "Sending", NotificationManager.IMPORTANCE_LOW).apply { setShowBadge(false) })
    val open = packageManager.getLaunchIntentForPackage(packageName)?.let { PendingIntent.getActivity(this, 2, it, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT) }
    // Says nothing about what is sent, or to whom.
    val note = NotificationCompat.Builder(this, CHANNEL).setSmallIcon(android.R.drawable.stat_sys_upload).setContentTitle("Sotto").setContentText("Sending…").setProgress(0, 0, true)
      .setOngoing(true).setSilent(true).setVisibility(NotificationCompat.VISIBILITY_PRIVATE).setContentIntent(open).build()
    try { ServiceCompat.startForeground(this, 9, note, if (Build.VERSION.SDK_INT >= 29) ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC else 0) } catch (_: Exception) { stopSelf(); return START_NOT_STICKY }
    super.onStartCommand(intent, flags, startId)
    return START_NOT_STICKY // what is left goes out the next time the app opens
  }
  override fun getTaskConfig(intent: Intent?) = HeadlessJsTaskConfig("send", Arguments.createMap(), 0, true)
  /** Android 15 and later limit how long this may run in a day. */
  override fun onTimeout(startId: Int, fgsType: Int) { stopSelf() }
  companion object { const val CHANNEL = "sending" }
}
