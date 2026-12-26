package app.sotto.callservice

import android.content.Context
import android.os.Handler
import android.os.Looper
import com.facebook.react.ReactApplication
import com.facebook.react.ReactInstanceEventListener
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.ReactContext
import com.facebook.react.jstasks.HeadlessJsTaskConfig
import com.facebook.react.jstasks.HeadlessJsTaskContext
import com.facebook.react.jstasks.HeadlessJsTaskEventListener
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

/**
 * Google's push service delivers an empty signal here. The app then fetches and decrypts what is waiting by itself, so Google learns
 * only that and when this phone was woken. Android keeps the process alive while this method runs, for at most 20 seconds.
 */
class WakeService : FirebaseMessagingService() {
  override fun onMessageReceived(message: RemoteMessage) {
    if (message.data["type"] != "wake") return
    val done = CountDownLatch(1)
    Handler(Looper.getMainLooper()).post { try { runTask(applicationContext, "wake") { done.countDown() } } catch (_: Exception) { done.countDown() } }
    done.await(18, TimeUnit.SECONDS)
  }
}

/** Starts the JavaScript side if it is not running, and runs a task in it. Main thread only. */
@Suppress("DEPRECATION")
private fun runTask(context: Context, name: String, done: () -> Unit) {
  val host = (context as ReactApplication).reactHost ?: return done()
  val begin = { react: ReactContext ->
    val tasks = HeadlessJsTaskContext.getInstance(react); var id = -1
    tasks.addTaskEventListener(object : HeadlessJsTaskEventListener {
      override fun onHeadlessJsTaskStart(taskId: Int) {}
      override fun onHeadlessJsTaskFinish(taskId: Int) { if (taskId == id) { Handler(Looper.getMainLooper()).post { tasks.removeTaskEventListener(this) }; done() } }
    })
    id = tasks.startTask(HeadlessJsTaskConfig(name, Arguments.createMap(), 0, true))
  }
  val ready = host.currentReactContext
  if (ready != null) return begin(ready)
  host.addReactInstanceEventListener(object : ReactInstanceEventListener {
    override fun onReactContextInitialized(context: ReactContext) { host.removeReactInstanceEventListener(this); begin(context) }
  })
  host.start()
}
