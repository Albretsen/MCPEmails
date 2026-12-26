package expo.modules.airpreview

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

// What the app leaves for its notifications and its widget, which run without
// it. Private to the app, and sealed with a key that never leaves this phone.
object SharedState {
  private const val PREVIEW_KEY = "preview-key-v1"
  private const val WIDGET = "widget-v1"
  private const val WRITTEN = "widget-v1-written"
  private const val ALIAS = "mcpemails.shared.v1"

  /** Opens the subject the server sealed for this phone. Only there while the person has that turned on. */
  fun previewKey(context: Context): ByteArray? = read(context, PREVIEW_KEY)
  fun setPreviewKey(context: Context, key: ByteArray?): Boolean {
    val shown = previewKey(context) != null
    // The widget shows subjects for as long as there is a key.
    return write(context, PREVIEW_KEY, key).also { if (shown != (it && key != null)) WaitingWidget.refresh(context) }
  }

  /** What the widget shows. No session, token or message text. Null when nobody is signed in. */
  fun widget(context: Context): String? = read(context, WIDGET)?.decodeToString()
  fun setWidget(context: Context, json: String?) {
    write(context, WIDGET, json?.encodeToByteArray())
    stored(context).edit().putLong(WRITTEN, System.currentTimeMillis()).commit()
    WaitingWidget.refresh(context)
  }
  /** The last time the app or a notification wrote it. */
  fun widgetWritten(context: Context): Long = stored(context).getLong(WRITTEN, 0)

  private fun stored(context: Context) = context.getSharedPreferences("shared-state", Context.MODE_PRIVATE)

  private fun cipher(name: String, mode: Int, iv: ByteArray? = null) = Cipher.getInstance("AES/GCM/NoPadding").apply {
    if (iv == null) init(mode, wrapping()) else init(mode, wrapping(), GCMParameterSpec(128, iv))
    // One value can't be put in the place of the other.
    updateAAD(name.encodeToByteArray())
  }

  private fun wrapping(): SecretKey {
    val keys = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
    return keys.getKey(ALIAS, null) as? SecretKey
      ?: KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").apply {
        init(KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
          .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
          .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
          .setKeySize(256).build())
      }.generateKey()
  }

  @Synchronized private fun read(context: Context, name: String): ByteArray? {
    val sealed = stored(context).getString(name, null) ?: return null
    return runCatching {
      val bytes = Base64.decode(sealed, Base64.NO_WRAP)
      cipher(name, Cipher.DECRYPT_MODE, bytes.copyOf(12)).doFinal(bytes, 12, bytes.size - 12)
    }.getOrNull()
  }

  @Synchronized private fun write(context: Context, name: String, value: ByteArray?): Boolean {
    val sealed = value?.let {
      runCatching {
        val cipher = cipher(name, Cipher.ENCRYPT_MODE)
        Base64.encodeToString(cipher.iv + cipher.doFinal(it), Base64.NO_WRAP)
      }.getOrNull()
    }
    // What can't be sealed is not kept, and neither is what was there before.
    val saved = stored(context).edit().run { if (sealed == null) remove(name) else putString(name, sealed) }.commit()
    return saved && (value == null || sealed != null)
  }
}
