package io.github.nep1er.vector

import android.app.Activity
import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

@InvokeArg
internal class WriteKeyArgs {
    lateinit var key: String
}

@TauriPlugin
class VectorVault(activity: Activity) : Plugin(activity) {
    private val preferences = activity.getSharedPreferences("vector.vault", Context.MODE_PRIVATE)
    private val alias = "vector.offline-session"
    private val record = "sealed-key-v1"

    private fun keystore() = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }

    @Command
    fun readKey(invoke: Invoke) {
        try {
            val stored = preferences.getString(record, null)
            val wrapper = keystore().getKey(alias, null) as? SecretKey
            val response = JSObject()
            if (stored != null && wrapper != null) {
                val sealed = Base64.decode(stored, Base64.NO_WRAP)
                require(sealed.size == 60)
                val cipher = Cipher.getInstance("AES/GCM/NoPadding")
                cipher.init(Cipher.DECRYPT_MODE, wrapper, GCMParameterSpec(128, sealed.copyOfRange(0, 12)))
                val key = cipher.doFinal(sealed, 12, sealed.size - 12)
                try {
                    response.put("key", Base64.encodeToString(key, Base64.NO_WRAP))
                } finally {
                    key.fill(0)
                }
            }
            invoke.resolve(response)
        } catch (_: Exception) {
            invoke.reject("Could not read the Vector offline key")
        }
    }

    @Command
    fun writeKey(invoke: Invoke) {
        try {
            val key = Base64.decode(invoke.parseArgs(WriteKeyArgs::class.java).key, Base64.NO_WRAP)
            try {
                require(key.size == 32)
                keystore().deleteEntry(alias)
                val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
                generator.init(
                    KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                        .setKeySize(256)
                        .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                        .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                        .build()
                )
                val cipher = Cipher.getInstance("AES/GCM/NoPadding")
                cipher.init(Cipher.ENCRYPT_MODE, generator.generateKey())
                val sealed = cipher.iv + cipher.doFinal(key)
                require(sealed.size == 60)
                check(preferences.edit().putString(record, Base64.encodeToString(sealed, Base64.NO_WRAP)).commit())
            } finally {
                key.fill(0)
            }
            invoke.resolve()
        } catch (_: Exception) {
            invoke.reject("Could not protect the Vector offline key")
        }
    }

    @Command
    fun clearKey(invoke: Invoke) {
        try {
            keystore().deleteEntry(alias)
            check(preferences.edit().remove(record).commit())
            invoke.resolve()
        } catch (_: Exception) {
            invoke.reject("Could not clear the Vector offline key")
        }
    }
}
