package io.github.nep1er.vector

import android.app.Instrumentation
import android.content.Context
import android.content.Intent
import android.util.Base64
import android.view.View
import androidx.core.graphics.Insets
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import app.tauri.plugin.Invoke
import com.fasterxml.jackson.databind.ObjectMapper
import org.json.JSONObject
import org.junit.After
import org.junit.AfterClass
import org.junit.Assert.*
import org.junit.Before
import org.junit.BeforeClass
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class VectorAndroidTest {
    companion object {
        private val instrumentation: Instrumentation = InstrumentationRegistry.getInstrumentation()
        private lateinit var activity: MainActivity

        @BeforeClass
        @JvmStatic
        fun launchApp() {
            val intent = Intent(instrumentation.targetContext, MainActivity::class.java)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            // Tauri ends its native runtime when the last activity is destroyed.
            // Keep one activity alive until the instrumented run has written coverage.
            activity = instrumentation.startActivitySync(intent) as MainActivity
        }

        @AfterClass
        @JvmStatic
        fun backgroundApp() {
            if (::activity.isInitialized) {
                instrumentation.runOnMainSync { activity.moveTaskToBack(true) }
                instrumentation.waitForIdleSync()
            }
        }
    }

    private lateinit var vault: VectorVault
    private val mapper = ObjectMapper()

    @Before
    fun clearPreviousKey() {
        vault = VectorVault(activity)
        assertEquals(1L, call(vault::clearKey).first)
    }

    @After
    fun clearTestKey() {
        if (::vault.isInitialized) call(vault::clearKey)
    }

    private fun call(command: (Invoke) -> Unit, args: JSONObject = JSONObject()): Pair<Long, String> {
        var result: Pair<Long, String>? = null
        val invoke = Invoke(0, "test", 1, 2, { callback, data -> result = callback to data }, args.toString(), mapper)
        command(invoke)
        return checkNotNull(result)
    }

    @Test
    fun keyIsWrappedWithAndroidKeystoreAndRemovedOnLogout() {
        val key = Base64.encodeToString(ByteArray(32) { it.toByte() }, Base64.NO_WRAP)
        val (_, empty) = call(vault::readKey)
        assertFalse(JSONObject(empty).has("key"))
        assertEquals(1L, call(vault::writeKey, JSONObject().put("key", key)).first)
        val sealed = activity.getSharedPreferences("vector.vault", Context.MODE_PRIVATE)
            .getString("sealed-key-v1", null)
        assertNotNull(sealed)
        assertNotEquals(key, sealed)
        val (readStatus, saved) = call(VectorVault(activity)::readKey)
        assertEquals(1L, readStatus)
        assertEquals(key, JSONObject(saved).getString("key"))
        assertEquals(1L, call(vault::clearKey).first)
        assertFalse(JSONObject(call(vault::readKey).second).has("key"))
    }

    @Test
    fun rejectsInvalidKeyAndTamperedRecord() {
        val short = Base64.encodeToString(ByteArray(31), Base64.NO_WRAP)
        val (badKey, writeError) = call(vault::writeKey, JSONObject().put("key", short))
        assertEquals(2L, badKey)
        assertEquals("Could not protect the Vector offline key", JSONObject(writeError).getString("message"))

        val key = Base64.encodeToString(ByteArray(32), Base64.NO_WRAP)
        assertEquals(1L, call(vault::writeKey, JSONObject().put("key", key)).first)
        val preferences = activity.getSharedPreferences("vector.vault", Context.MODE_PRIVATE)
        val sealed = Base64.decode(preferences.getString("sealed-key-v1", null), Base64.NO_WRAP)
        sealed[12] = (sealed[12].toInt() xor 1).toByte()
        assertTrue(preferences.edit().putString("sealed-key-v1", Base64.encodeToString(sealed, Base64.NO_WRAP)).commit())
        val (badRecord, readError) = call(vault::readKey)
        assertEquals(2L, badRecord)
        assertEquals("Could not read the Vector offline key", JSONObject(readError).getString("message"))
    }

    @Test
    fun layoutReservesSpaceForSystemBarsAndTheKeyboard() {
        instrumentation.runOnMainSync {
            val content = activity.findViewById<View>(android.R.id.content)
            val bars = WindowInsetsCompat.Type.systemBars()
            val ime = WindowInsetsCompat.Type.ime()
            for ((keyboard, expectedBottom) in listOf(160 to 160, 0 to 36)) {
                val insets = WindowInsetsCompat.Builder()
                    .setInsets(bars, Insets.of(4, 28, 8, 36))
                    .setInsets(ime, Insets.of(0, 0, 0, keyboard))
                    .build()
                assertTrue(ViewCompat.dispatchApplyWindowInsets(content, insets).isConsumed)
                assertEquals(4, content.paddingLeft)
                assertEquals(28, content.paddingTop)
                assertEquals(8, content.paddingRight)
                assertEquals(expectedBottom, content.paddingBottom)
            }
        }
    }
}
