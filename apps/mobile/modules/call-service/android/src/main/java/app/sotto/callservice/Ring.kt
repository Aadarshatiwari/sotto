package app.sotto.callservice

import android.app.Activity
import android.app.Application
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.Bundle
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat

private const val ID = 8
const val ANSWER = "app.sotto.ANSWER"

/** Shows an incoming call. A short service keeps the app awake while it rings; if Android refuses it, the notification alone must do. */
object Ringing {
  @Volatile var on = false
  /** Only a call may appear over the lock screen, never a chat. */
  @Volatile private var overLock = false
  private var screen: Activity? = null
  var act: (String) -> Unit = {}

  fun start(context: Context) {
    on = true; lockScreen(true)
    try { ContextCompat.startForegroundService(context, Intent(context, RingService::class.java)) } catch (_: Exception) { context.getSystemService(NotificationManager::class.java).notify(ID, note(context)) }
  }
  fun stop(context: Context) {
    on = false
    // Stopping a service before it has shown its notification counts as a crash. One that is still starting sees `on` and stops itself.
    if (RingService.shown) context.stopService(Intent(context, RingService::class.java))
    context.getSystemService(NotificationManager::class.java).cancel(ID)
  }
  fun lockScreen(allow: Boolean) { overLock = allow; screen?.let { a -> a.runOnUiThread { apply(a) } } }
  private fun apply(a: Activity) { if (Build.VERSION.SDK_INT >= 27) { a.setShowWhenLocked(overLock); a.setTurnScreenOn(overLock) } }

  fun note(context: Context): Notification {
    // The channel is silent because the app plays the ringtone, and stops it when the call is answered or given up.
    if (Build.VERSION.SDK_INT >= 26) context.getSystemService(NotificationManager::class.java)
      .createNotificationChannel(NotificationChannel("calls", "Incoming calls", NotificationManager.IMPORTANCE_HIGH).apply { setSound(null, null); enableVibration(false) })
    val flags = PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
    fun open(code: Int, what: String?) = context.packageManager.getLaunchIntentForPackage(context.packageName)?.let { if (what != null) it.action = what; PendingIntent.getActivity(context, code, it, flags) }
    val decline = PendingIntent.getBroadcast(context, 4, Intent(context, DeclineReceiver::class.java), flags)
    // No name, not even here.
    return NotificationCompat.Builder(context, "calls").setSmallIcon(android.R.drawable.stat_sys_phone_call).setContentTitle("Sotto").setContentText("Incoming call").setPriority(NotificationCompat.PRIORITY_HIGH)
      .setCategory(NotificationCompat.CATEGORY_CALL).setVisibility(NotificationCompat.VISIBILITY_PRIVATE).setOngoing(true).setTimeoutAfter(60_000)
      .setContentIntent(open(1, null)).setFullScreenIntent(open(5, null), true).addAction(0, "Decline", decline).addAction(0, "Answer", open(3, ANSWER)).build()
  }
  fun opened(intent: Intent?) { if (intent?.action == ANSWER) { intent.action = Intent.ACTION_MAIN; if (on) act("answer") } }

  private var watching = false
  fun watch(app: Application) {
    if (watching) return; watching = true
    app.registerActivityLifecycleCallbacks(object : Application.ActivityLifecycleCallbacks {
      private fun ours(a: Activity) = a.componentName.className == app.packageManager.getLaunchIntentForPackage(app.packageName)?.component?.className
      override fun onActivityCreated(a: Activity, state: Bundle?) { if (ours(a)) { screen = a; apply(a) } }
      override fun onActivityResumed(a: Activity) { if (ours(a)) { screen = a; apply(a); opened(a.intent) } }
      override fun onActivityDestroyed(a: Activity) { if (screen === a) screen = null }
      override fun onActivityStarted(a: Activity) {}
      override fun onActivityPaused(a: Activity) {}
      override fun onActivityStopped(a: Activity) {}
      override fun onActivitySaveInstanceState(a: Activity, state: Bundle) {}
    })
  }
}

class RingService : Service() {
  override fun onBind(intent: Intent?) = null
  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    try { ServiceCompat.startForeground(this, ID, Ringing.note(this), if (Build.VERSION.SDK_INT >= 34) ServiceInfo.FOREGROUND_SERVICE_TYPE_SHORT_SERVICE else 0); shown = true } catch (_: Exception) { stopSelf(); return START_NOT_STICKY }
    if (!Ringing.on) stopSelf()
    return START_NOT_STICKY
  }
  override fun onTimeout(startId: Int) { stopSelf() }
  override fun onDestroy() { shown = false; super.onDestroy() }
  companion object { @Volatile var shown = false }
}

class DeclineReceiver : BroadcastReceiver() { override fun onReceive(context: Context, intent: Intent) { Ringing.act("decline") } }
