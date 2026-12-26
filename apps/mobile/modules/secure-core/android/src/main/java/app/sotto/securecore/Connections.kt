package app.sotto.securecore

import com.facebook.react.modules.network.OkHttpClientProvider
import okhttp3.Call
import okhttp3.Connection
import okhttp3.ConnectionPool
import okhttp3.Dispatcher
import okhttp3.EventListener
import java.net.HttpURLConnection
import java.util.Collections
import java.util.WeakHashMap
import java.util.concurrent.TimeUnit

/**
 * The connections the app has open. After a change of network the old ones are dead but look alive, and requests would
 * keep going into them until they time out. Closing them makes the next request open a new one straight away.
 * There is no disk cache here on purpose: answers of the server must not be stored.
 */
object Connections {
  private val pool = ConnectionPool()
  private val dispatcher = Dispatcher()
  private val open = Collections.synchronizedMap(WeakHashMap<Connection, Boolean>())
  private val moving = Collections.synchronizedSet(HashSet<HttpURLConnection>())
  private val watch = object : EventListener() { override fun connectionAcquired(call: Call, connection: Connection) { open[connection] = true } }

  /** Must run before anything makes a request: React Native and Expo then build their clients from this. */
  fun install() = OkHttpClientProvider.setOkHttpClientFactory {
    OkHttpClientProvider.createClientBuilder().connectionPool(pool).dispatcher(dispatcher).eventListener(watch)
      .connectTimeout(10, TimeUnit.SECONDS).pingInterval(25, TimeUnit.SECONDS).build()
  }
  fun track(c: HttpURLConnection) { moving.add(c) }
  fun forget(c: HttpURLConnection) { moving.remove(c) }

  /** [files] also stops photos and videos on their way; they continue where they were on the next try. */
  fun renew(files: Boolean) {
    dispatcher.cancelAll()
    val old = synchronized(open) { open.keys.toList().also { open.clear() } }
    for (c in old) try { c.socket().close() } catch (_: Exception) {}
    pool.evictAll()
    if (files) for (c in synchronized(moving) { moving.toList() }) try { c.disconnect() } catch (_: Exception) {}
  }
}
