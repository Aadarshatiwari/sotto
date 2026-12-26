package app.sotto.callservice

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/** Android silences the microphone of an app in the background unless a service like this runs. */
class CallService : Service() {
  override fun onBind(intent: Intent?) = null
  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    val manager = getSystemService(NotificationManager::class.java)
    if (Build.VERSION.SDK_INT >= 26) manager.createNotificationChannel(NotificationChannel(CHANNEL, "Ongoing call", NotificationManager.IMPORTANCE_LOW))
    val open = packageManager.getLaunchIntentForPackage(packageName)?.let { PendingIntent.getActivity(this, 0, it, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT) }
    // Says nothing about who the call is with.
    val note = NotificationCompat.Builder(this, CHANNEL).setSmallIcon(android.R.drawable.stat_sys_phone_call).setContentTitle("Sotto").setContentText("Call in progress")
      .setOngoing(true).setCategory(NotificationCompat.CATEGORY_CALL).setVisibility(NotificationCompat.VISIBILITY_PRIVATE).setContentIntent(open).build()
    var type = 0
    if (Build.VERSION.SDK_INT >= 30) { type = ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE; if (intent?.getBooleanExtra("video", false) == true) type = type or ServiceInfo.FOREGROUND_SERVICE_TYPE_CAMERA }
    try { ServiceCompat.startForeground(this, 7, note, type) } catch (_: Exception) { stopSelf() }
    return START_NOT_STICKY
  }
  companion object { const val CHANNEL = "ongoing-call" }
}

class CallServiceModule : Module() {
  @Volatile private var unsent = false
  private val context get() = appContext.reactContext ?: throw CodedException("ERR_CONTEXT", "ERR_CONTEXT", null)
  override fun definition() = ModuleDefinition {
    Name("CallService")
    AsyncFunction("start") { video: Boolean -> ContextCompat.startForegroundService(context, Intent(context, CallService::class.java).putExtra("video", video)); Unit }
    Function("unsent") { on: Boolean -> unsent = on }
    // Android allows this only while the app is still leaving the screen. Asking JavaScript first would already be too late.
    OnActivityEntersBackground { if (unsent) try { ContextCompat.startForegroundService(context, Intent(context, SendService::class.java)) } catch (_: Exception) { /* it continues when the app opens again */ } }
    Events("onAction")
    OnCreate { Ringing.act = { what -> sendEvent("onAction", mapOf("what" to what)) }; (context.applicationContext as? android.app.Application)?.let { Ringing.watch(it) } }
    OnNewIntent { Ringing.opened(it) }
    AsyncFunction("ring") { on: Boolean -> if (on) Ringing.start(context) else Ringing.stop(context) }
    Function("overLock") { on: Boolean -> Ringing.lockScreen(on) }
    AsyncFunction("stop") { context.stopService(Intent(context, CallService::class.java)); Unit }
  }
}
