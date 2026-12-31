package app.sotto.emojifont

import android.app.Application
import android.content.Context
import android.graphics.Typeface
import android.graphics.fonts.Font
import android.graphics.fonts.FontFamily
import android.os.Build
import android.util.Log
import androidx.emoji2.text.DefaultEmojiCompatConfig
import androidx.emoji2.text.EmojiCompat
import com.facebook.react.common.assets.ReactFontManager
import expo.modules.core.interfaces.ApplicationLifecycleListener
import expo.modules.core.interfaces.Package

/**
 * Gives the app's typeface Sotto's own emoji, so they look the same on every phone. Android looks for a character in Figtree first,
 * then here, and then in the phone's own fonts. That covers all text, also while typing.
 *
 * Google's EmojiCompat would paint its own emoji over these, so the manifest stops it from starting by itself.
 * Before Android 10 a typeface can't be extended like this. There EmojiCompat is started, as it would have been.
 */
class EmojiFontPackage : Package {
  override fun createApplicationLifecycleListeners(context: Context): List<ApplicationLifecycleListener> = listOf(object : ApplicationLifecycleListener {
    override fun onCreate(application: Application) {
      if (Build.VERSION.SDK_INT < 29) { DefaultEmojiCompatConfig.create(application)?.let { EmojiCompat.init(it) }; return }
      try {
        val res = application.resources
        fun font(name: String, weight: Int) = Font.Builder(res, res.getIdentifier(name, "font", application.packageName)).setWeight(weight).build()
        val text = FontFamily.Builder(font("figtree_400regular", 400)).addFont(font("figtree_500medium", 500)).addFont(font("figtree_600semi_bold", 600)).addFont(font("figtree_700bold", 700)).build()
        val emoji = FontFamily.Builder(Font.Builder(res, R.font.sotto_emoji).build()).build()
        ReactFontManager.getInstance().addCustomFont("Figtree", Typeface.CustomFallbackBuilder(text).addCustomFallback(emoji).setSystemFallback("sans-serif").build())
      } catch (e: Exception) { Log.w("Sotto", "own emoji not loaded, the phone's are used", e) }
    }
  })
}
