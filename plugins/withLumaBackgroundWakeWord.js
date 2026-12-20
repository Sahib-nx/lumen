const fs = require('node:fs');
const path = require('node:path');
const {
  AndroidConfig,
  withAndroidManifest,
  withDangerousMod,
  withMainApplication,
} = require('expo/config-plugins');

const STAGE_3_ADDED_PERMISSIONS = [
  'android.permission.RECORD_AUDIO',
  'android.permission.FOREGROUND_SERVICE',
  'android.permission.FOREGROUND_SERVICE_MICROPHONE',
  'android.permission.POST_NOTIFICATIONS',
  'android.permission.WAKE_LOCK',
  'android.permission.SYSTEM_ALERT_WINDOW',
];

const STILL_REMOVED_PERMISSIONS = [
  'android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK',
];

const STILL_REMOVED_SERVICES = [
  'com.margelo.nitro.wakeword.WakeWordForegroundService',
  'com.swmansion.audioapi.system.CentralizedForegroundService',
];

const LUMA_SERVICE_NAME = '.wakeword.LumaWakeWordForegroundService';
const LUMA_WAKE_ACTIVITY_NAME = '.wakeword.LumaWakeActivity';
const LUMA_PACKAGE_CLASS = 'com.sahib.lumen.wakeword.LumaWakeWordPackage()';
const PROGUARD_KEEP_RULE = '-keep class com.sahib.lumen.wakeword.** { *; }';

const MIC_ICON_XML = `<?xml version="1.0" encoding="utf-8"?>
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="24dp"
    android:height="24dp"
    android:viewportWidth="24"
    android:viewportHeight="24">
    <path
        android:fillColor="#FFFFFFFF"
        android:pathData="M12,14c1.66,0 3,-1.34 3,-3V5c0,-1.66 -1.34,-3 -3,-3S9,3.34 9,5v6c0,1.66 1.34,3 3,3zM17.3,11c0,3 -2.54,5.1 -5.3,5.1S6.7,14 6.7,11H5c0,3.41 2.72,6.23 6,6.72V21h2v-3.28c3.28,-0.49 6,-3.31 6,-6.72h-1.7z" />
</vector>
`;

const SERVICE_KT = `package com.sahib.lumen.wakeword

import android.Manifest
import android.app.ForegroundServiceStartNotAllowedException
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import android.util.Log
import androidx.annotation.Keep
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import com.sahib.lumen.MainActivity
import com.sahib.lumen.R
import java.util.concurrent.ConcurrentLinkedQueue

/**
 * Hardened microphone foreground service for optional background / screen-off
 * "Hey Luma" wake-word listening.
 *
 * Unlike the unguarded service bundled in react-native-nitro-wakeword@0.2.3, this:
 *  - Verifies RECORD_AUDIO permission before calling startForeground().
 *  - Catches API 34+ ForegroundServiceStartNotAllowedException / SecurityException cleanly.
 *  - Resolves start callbacks ONLY after startForeground() succeeds so AudioRecord opens safely.
 *  - Holds a bounded PARTIAL_WAKE_LOCK while active so screen-off listening stays responsive.
 *  - Displays a transparent persistent notification with a monochrome icon, tap-to-open,
 *    and a direct "Stop" action button that halts listening and notifies JS.
 */
@Keep
class LumaWakeWordForegroundService : Service() {
  data class StartOutcome(
    val ok: Boolean,
    val errorCode: String? = null,
    val message: String? = null,
  )

  companion object {
    const val CHANNEL_ID = "luma_wake_service"
    const val NOTIFICATION_ID = 0x4C554D
    const val ACTION_START = "com.sahib.lumen.wakeword.ACTION_START"
    const val ACTION_STOP = "com.sahib.lumen.wakeword.ACTION_STOP"
    const val EXTRA_TITLE = "title"
    const val EXTRA_TEXT = "text"

    private const val LOG_TAG = "LumaWakeWordFGS"
    private const val WAKE_LOCK_TAG = "Lumen:HeyLumaWakeWord"
    private const val MAX_WAKE_LOCK_MS = 12L * 60L * 60L * 1000L

    @Volatile
    var isRunning: Boolean = false
      private set

    private val pendingStartCallbacks = ConcurrentLinkedQueue<(StartOutcome) -> Unit>()

    private fun resolveStartCallbacks(outcome: StartOutcome) {
      while (true) {
        val cb = pendingStartCallbacks.poll() ?: break
        try {
          cb(outcome)
        } catch (_: Throwable) {
          // Ignore callback delivery issues
        }
      }
    }

    fun start(
      context: Context,
      title: String,
      text: String,
      onResult: (StartOutcome) -> Unit,
    ) {
      if (ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) !=
        PackageManager.PERMISSION_GRANTED
      ) {
        onResult(StartOutcome(false, "permission_denied", "Microphone permission is not granted."))
        return
      }
      if (isRunning) {
        onResult(StartOutcome(true))
        return
      }

      pendingStartCallbacks.add(onResult)
      val intent = Intent(context, LumaWakeWordForegroundService::class.java).apply {
        action = ACTION_START
        putExtra(EXTRA_TITLE, title)
        putExtra(EXTRA_TEXT, text)
      }

      try {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
          context.startForegroundService(intent)
        } else {
          context.startService(intent)
        }
      } catch (e: Exception) {
        val code = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S &&
          e is ForegroundServiceStartNotAllowedException
        ) {
          "background_restricted"
        } else if (e is SecurityException) {
          "permission_denied"
        } else {
          "start_failed"
        }
        Log.w(LOG_TAG, "Failed to initiate foreground service: \${e.message}")
        resolveStartCallbacks(StartOutcome(false, code, e.message ?: "Could not start background listening."))
      }
    }

    fun stop(context: Context) {
      try {
        context.stopService(Intent(context, LumaWakeWordForegroundService::class.java))
      } catch (_: Exception) {
        // Ignore if service was not running
      }
    }
  }

  private var wakeLock: PowerManager.WakeLock? = null

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    if (intent?.action == ACTION_STOP) {
      Log.i(LOG_TAG, "Stop action tapped from notification")
      isRunning = false
      releaseWakeLock()
      LumaWakeWordModule.clearWakeAlertNotification(this)
      stopForegroundCompat()
      stopSelf()
      LumaWakeWordModule.emitStopRequested("user_action")
      return START_NOT_STICKY
    }

    if (ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) !=
      PackageManager.PERMISSION_GRANTED
    ) {
      Log.w(LOG_TAG, "RECORD_AUDIO missing in onStartCommand; aborting FGS")
      isRunning = false
      releaseWakeLock()
      resolveStartCallbacks(StartOutcome(false, "permission_denied", "Microphone permission was revoked."))
      stopSelf()
      LumaWakeWordModule.emitStopRequested("permission_revoked")
      return START_NOT_STICKY
    }

    val title = intent?.getStringExtra(EXTRA_TITLE) ?: "Lumen is listening for \\"Hey Luma\\""
    val text = intent?.getStringExtra(EXTRA_TEXT) ?: "On-device only · No audio uploaded · Tap to open"
    val notification = buildNotification(title, text)

    try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
        startForeground(
          NOTIFICATION_ID,
          notification,
          ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE,
        )
      } else {
        startForeground(NOTIFICATION_ID, notification)
      }
      acquireWakeLock()
      isRunning = true
      Log.i(LOG_TAG, "Luma microphone foreground service active")
      resolveStartCallbacks(StartOutcome(true))
    } catch (e: Exception) {
      isRunning = false
      releaseWakeLock()
      val code = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S &&
        e is ForegroundServiceStartNotAllowedException
      ) {
        "background_restricted"
      } else if (e is SecurityException) {
        "permission_denied"
      } else {
        "start_failed"
      }
      Log.w(LOG_TAG, "startForeground failed: \${e.message}")
      resolveStartCallbacks(StartOutcome(false, code, e.message ?: "Foreground service could not start."))
      stopSelf()
      if (code == "permission_denied") {
        LumaWakeWordModule.emitStopRequested("permission_revoked")
      }
    }

    return START_NOT_STICKY
  }

  override fun onTimeout(startId: Int, fgsType: Int) {
    Log.w(LOG_TAG, "Foreground service timeout reached for type=\$fgsType")
    isRunning = false
    releaseWakeLock()
    stopForegroundCompat()
    stopSelf()
    LumaWakeWordModule.emitStopRequested("os_timeout")
  }

  override fun onTaskRemoved(rootIntent: Intent?) {
    Log.i(LOG_TAG, "Task removed; stopping background wake-word service cleanly")
    isRunning = false
    releaseWakeLock()
    LumaWakeWordModule.clearWakeAlertNotification(this)
    stopForegroundCompat()
    stopSelf()
    LumaWakeWordModule.emitStopRequested("task_removed")
    super.onTaskRemoved(rootIntent)
  }

  override fun onDestroy() {
    isRunning = false
    releaseWakeLock()
    resolveStartCallbacks(StartOutcome(false, "destroyed", "Background service stopped before ready."))
    super.onDestroy()
  }

  private fun stopForegroundCompat() {
    try {
      stopForeground(STOP_FOREGROUND_REMOVE)
    } catch (_: Exception) {
      // Ignore if not currently in foreground state
    }
  }

  private fun acquireWakeLock() {
    try {
      if (wakeLock?.isHeld == true) return
      val pm = getSystemService(Context.POWER_SERVICE) as? PowerManager ?: return
      wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, WAKE_LOCK_TAG).apply {
        setReferenceCounted(false)
        acquire(MAX_WAKE_LOCK_MS)
      }
    } catch (e: Exception) {
      Log.w(LOG_TAG, "Could not acquire PARTIAL_WAKE_LOCK: \${e.message}")
    }
  }

  private fun releaseWakeLock() {
    try {
      wakeLock?.let {
        if (it.isHeld) it.release()
      }
    } catch (_: Exception) {
      // Ignore release errors
    } finally {
      wakeLock = null
    }
  }

  private fun ensureChannel() {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
    val manager = getSystemService(NotificationManager::class.java) ?: return
    val channel = NotificationChannel(
      CHANNEL_ID,
      "Hey Luma background listening",
      NotificationManager.IMPORTANCE_LOW,
    ).apply {
      description = "Shown while Lumen listens locally on-device for \\"Hey Luma\\"."
      setShowBadge(false)
    }
    manager.createNotificationChannel(channel)
  }

  private fun buildNotification(title: String, text: String): Notification {
    ensureChannel()

    val openIntent = Intent(this, MainActivity::class.java).apply {
      flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
    }
    val openPendingIntent = PendingIntent.getActivity(
      this,
      101,
      openIntent,
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )

    val stopIntent = Intent(this, LumaWakeWordForegroundService::class.java).apply {
      action = ACTION_STOP
    }
    val stopPendingIntent = PendingIntent.getService(
      this,
      102,
      stopIntent,
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )

    return NotificationCompat.Builder(this, CHANNEL_ID)
      .setContentTitle(title)
      .setContentText(text)
      .setSmallIcon(R.drawable.ic_luma_mic_stat)
      .setOngoing(true)
      .setOnlyAlertOnce(true)
      .setPriority(NotificationCompat.PRIORITY_LOW)
      .setCategory(NotificationCompat.CATEGORY_SERVICE)
      .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
      .setContentIntent(openPendingIntent)
      .addAction(0, "Stop", stopPendingIntent)
      .build()
  }
}
`;

const MODULE_KT = `package com.sahib.lumen.wakeword

import android.Manifest
import android.app.KeyguardManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.provider.Settings
import androidx.annotation.Keep
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.modules.core.DeviceEventManagerModule
import com.sahib.lumen.MainActivity
import com.sahib.lumen.R
import java.lang.ref.WeakReference

@Keep
class LumaWakeWordModule(private val reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  companion object {
    const val MODULE_NAME = "LumaWakeWordModule"
    const val EVENT_STOPPED = "onLumaWakeWordStopped"
    const val ALERT_CHANNEL_ID = "luma_wake_alert"
    const val ALERT_NOTIFICATION_ID = 0x4C554E
    private const val START_TIMEOUT_MS = 3500L

    @Volatile
    private var activeContextRef: WeakReference<ReactApplicationContext>? = null

    fun emitStopRequested(reason: String) {
      val ctx = activeContextRef?.get() ?: return
      if (!ctx.hasActiveReactInstance()) return
      try {
        val payload = Arguments.createMap().apply {
          putString("reason", reason)
        }
        ctx.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
          .emit(EVENT_STOPPED, payload)
      } catch (_: Throwable) {
        // Ignore if JS runtime is unavailable
      }
    }

    fun clearWakeAlertNotification(context: Context) {
      try {
        val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
        manager?.cancel(ALERT_NOTIFICATION_ID)
      } catch (_: Exception) {
        // Ignore cancel errors
      }
    }
  }

  init {
    activeContextRef = WeakReference(reactContext)
  }

  override fun getName(): String = MODULE_NAME

  @ReactMethod
  fun startService(title: String?, text: String?, promise: Promise) {
    val resolvedTitle = title?.takeIf { it.isNotBlank() } ?: "Lumen is listening for \\"Hey Luma\\""
    val resolvedText = text?.takeIf { it.isNotBlank() } ?: "On-device only · No audio uploaded · Tap to open"
    var settled = false
    val lock = Any()
    val handler = Handler(Looper.getMainLooper())

    val finish = { outcome: LumaWakeWordForegroundService.StartOutcome ->
      synchronized(lock) {
        if (settled) return@synchronized
        settled = true
      }
      val map = Arguments.createMap().apply {
        putBoolean("ok", outcome.ok)
        outcome.errorCode?.let { putString("errorCode", it) }
        outcome.message?.let { putString("message", it) }
      }
      promise.resolve(map)
    }

    val timeoutRunnable = Runnable {
      LumaWakeWordForegroundService.stop(reactContext)
      finish(
        LumaWakeWordForegroundService.StartOutcome(
          ok = false,
          errorCode = "start_timeout",
          message = "Background listening service timed out while starting.",
        )
      )
    }
    handler.postDelayed(timeoutRunnable, START_TIMEOUT_MS)

    LumaWakeWordForegroundService.start(reactContext, resolvedTitle, resolvedText) { outcome ->
      handler.removeCallbacks(timeoutRunnable)
      finish(outcome)
    }
  }

  @ReactMethod
  fun stopService(promise: Promise) {
    clearWakeAlertNotification(reactContext)
    LumaWakeWordForegroundService.stop(reactContext)
    promise.resolve(true)
  }

  @ReactMethod
  fun isServiceRunning(promise: Promise) {
    promise.resolve(LumaWakeWordForegroundService.isRunning)
  }

  @ReactMethod
  fun showWakeDetectedNotification(title: String?, body: String?, promise: Promise) {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
      ContextCompat.checkSelfPermission(reactContext, Manifest.permission.POST_NOTIFICATIONS) !=
      PackageManager.PERMISSION_GRANTED
    ) {
      promise.resolve(false)
      return
    }

    val manager = reactContext.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
    if (manager == null) {
      promise.resolve(false)
      return
    }

    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      val channel = NotificationChannel(
        ALERT_CHANNEL_ID,
        "Hey Luma wake alerts",
        NotificationManager.IMPORTANCE_HIGH,
      ).apply {
        description = "Prompts you to open Luma when \\"Hey Luma\\" is heard in the background."
        lockscreenVisibility = android.app.Notification.VISIBILITY_PUBLIC
        enableVibration(true)
      }
      manager.createNotificationChannel(channel)
    }

    val launchIntent = Intent(
      Intent.ACTION_VIEW,
      Uri.parse("lumen://luma-voice"),
      reactContext,
      MainActivity::class.java,
    ).apply {
      flags = Intent.FLAG_ACTIVITY_NEW_TASK or
        Intent.FLAG_ACTIVITY_SINGLE_TOP or
        Intent.FLAG_ACTIVITY_CLEAR_TOP
    }

    val pendingIntent = PendingIntent.getActivity(
      reactContext,
      201,
      launchIntent,
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )

    val notification = NotificationCompat.Builder(reactContext, ALERT_CHANNEL_ID)
      .setContentTitle(title?.takeIf { it.isNotBlank() } ?: "Hey Luma heard you")
      .setContentText(body?.takeIf { it.isNotBlank() } ?: "Tap to start talking with Luma.")
      .setSmallIcon(R.drawable.ic_luma_mic_stat)
      .setPriority(NotificationCompat.PRIORITY_HIGH)
      .setCategory(NotificationCompat.CATEGORY_REMINDER)
      .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
      .setAutoCancel(true)
      .setTimeoutAfter(30_000L)
      .setContentIntent(pendingIntent)
      .build()

    manager.notify(ALERT_NOTIFICATION_ID, notification)
    promise.resolve(true)
  }

  @ReactMethod
  fun clearWakeDetectedNotification() {
    clearWakeAlertNotification(reactContext)
  }

  @ReactMethod
  fun isIgnoringBatteryOptimizations(promise: Promise) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) {
      promise.resolve(true)
      return
    }
    val pm = reactContext.getSystemService(Context.POWER_SERVICE) as? PowerManager
    promise.resolve(pm?.isIgnoringBatteryOptimizations(reactContext.packageName) ?: false)
  }

  @ReactMethod
  fun openBatteryOptimizationSettings(promise: Promise) {
    try {
      val intent = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
        Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS)
      } else {
        Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS).apply {
          data = Uri.parse("package:\${reactContext.packageName}")
        }
      }
      intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      reactContext.startActivity(intent)
      promise.resolve(true)
    } catch (_: Exception) {
      try {
        val fallback = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS).apply {
          data = Uri.parse("package:\${reactContext.packageName}")
          addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        reactContext.startActivity(fallback)
        promise.resolve(true)
      } catch (e: Exception) {
        promise.resolve(false)
      }
    }
  }

  @ReactMethod
  fun canDrawOverlays(promise: Promise) {
    val allowed = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
      Settings.canDrawOverlays(reactContext)
    } else {
      true
    }
    promise.resolve(allowed)
  }

  @ReactMethod
  fun openOverlayPermissionSettings(promise: Promise) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) {
      promise.resolve(true)
      return
    }
    try {
      val intent = Intent(
        Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
        Uri.parse("package:\${reactContext.packageName}"),
      ).apply {
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      }
      reactContext.startActivity(intent)
      promise.resolve(true)
    } catch (_: Exception) {
      try {
        val fallback = Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION).apply {
          addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        reactContext.startActivity(fallback)
        promise.resolve(true)
      } catch (_: Exception) {
        try {
          val details = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS).apply {
            data = Uri.parse("package:\${reactContext.packageName}")
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
          }
          reactContext.startActivity(details)
          promise.resolve(true)
        } catch (_: Exception) {
          promise.resolve(false)
        }
      }
    }
  }

  @ReactMethod
  fun isDeviceLocked(promise: Promise) {
    val km = reactContext.getSystemService(Context.KEYGUARD_SERVICE) as? KeyguardManager
    promise.resolve(km?.isKeyguardLocked ?: false)
  }

  @ReactMethod
  fun launchLumaVoiceScreen(wakeScreenOnLock: Boolean, promise: Promise) {
    val result = Arguments.createMap()
    val overlayAllowed = Build.VERSION.SDK_INT < Build.VERSION_CODES.M ||
      Settings.canDrawOverlays(reactContext)

    if (!overlayAllowed) {
      result.putBoolean("ok", false)
      result.putBoolean("launched", false)
      result.putString("reason", "overlay_permission_denied")
      promise.resolve(result)
      return
    }

    val km = reactContext.getSystemService(Context.KEYGUARD_SERVICE) as? KeyguardManager
    val pm = reactContext.getSystemService(Context.POWER_SERVICE) as? PowerManager
    val keyguardLocked = km?.isKeyguardLocked ?: false
    val interactive = pm?.isInteractive ?: true

    if (keyguardLocked || !interactive) {
      if (!wakeScreenOnLock) {
        result.putBoolean("ok", false)
        result.putBoolean("launched", false)
        result.putString("reason", "screen_locked_disabled")
        promise.resolve(result)
        return
      }
      if (LumaWakeActivity.isShowing) {
        result.putBoolean("ok", true)
        result.putBoolean("launched", true)
        result.putString("mode", "wake_activity_already_showing")
        promise.resolve(result)
        return
      }
      try {
        val wakeIntent = Intent(reactContext, LumaWakeActivity::class.java).apply {
          flags = Intent.FLAG_ACTIVITY_NEW_TASK or
            Intent.FLAG_ACTIVITY_CLEAR_TOP or
            Intent.FLAG_ACTIVITY_NO_USER_ACTION
        }
        reactContext.startActivity(wakeIntent)
        result.putBoolean("ok", true)
        result.putBoolean("launched", true)
        result.putString("mode", "wake_activity")
        promise.resolve(result)
      } catch (e: Exception) {
        result.putBoolean("ok", false)
        result.putBoolean("launched", false)
        result.putString("reason", "launch_blocked")
        result.putString("message", e.message ?: "Could not wake screen.")
        promise.resolve(result)
      }
      return
    }

    try {
      val launchIntent = Intent(
        Intent.ACTION_VIEW,
        Uri.parse("lumen://luma-voice"),
        reactContext,
        MainActivity::class.java,
      ).apply {
        flags = Intent.FLAG_ACTIVITY_NEW_TASK or
          Intent.FLAG_ACTIVITY_SINGLE_TOP or
          Intent.FLAG_ACTIVITY_CLEAR_TOP
      }
      reactContext.startActivity(launchIntent)
      result.putBoolean("ok", true)
      result.putBoolean("launched", true)
      result.putString("mode", "direct")
      promise.resolve(result)
    } catch (e: Exception) {
      result.putBoolean("ok", false)
      result.putBoolean("launched", false)
      result.putString("reason", "launch_blocked")
      result.putString("message", e.message ?: "Could not open Luma screen.")
      promise.resolve(result)
    }
  }

  @ReactMethod
  fun addListener(eventName: String) {
    // Required by React Native NativeEventEmitter
  }

  @ReactMethod
  fun removeListeners(count: Double) {
    // Required by React Native NativeEventEmitter
  }
}
`;

const PACKAGE_KT = `package com.sahib.lumen.wakeword

import androidx.annotation.Keep
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.uimanager.ViewManager

@Keep
class LumaWakeWordPackage : ReactPackage {
  override fun createNativeModules(reactContext: ReactApplicationContext): List<NativeModule> =
    listOf(LumaWakeWordModule(reactContext))

  override fun createViewManagers(reactContext: ReactApplicationContext): List<ViewManager<*, *>> =
    emptyList()
}
`;

const WAKE_ACTIVITY_KT = `package com.sahib.lumen.wakeword

import android.app.Activity
import android.app.KeyguardManager
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.graphics.Typeface
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.util.TypedValue
import android.view.Gravity
import android.view.WindowManager
import android.widget.LinearLayout
import android.widget.TextView
import androidx.annotation.Keep
import com.sahib.lumen.MainActivity

/**
 * Minimal, zero-financial-data Activity shown strictly to wake the screen and
 * invoke Android's standard keyguard unlock prompt when "Hey Luma" is heard
 * while the device is locked or the screen is off.
 *
 * Security invariants:
 *  - Never loads React Native or reads/displays any financial data.
 *  - MainActivity never receives static showWhenLocked manifest flags.
 *  - Immediately hands off to MainActivity (lumen://luma-voice) ONLY after
 *    keyguard dismissal succeeds, then finishes.
 *  - Auto-finishes after 15 s or on cancel/pause so the device re-locks cleanly.
 */
@Keep
class LumaWakeActivity : Activity() {
  companion object {
    @Volatile
    var isShowing: Boolean = false
      private set

    private const val AUTO_FINISH_TIMEOUT_MS = 15_000L
  }

  private val handler = Handler(Looper.getMainLooper())
  private val autoFinishRunnable = Runnable {
    if (!isFinishing) {
      finish()
    }
  }
  private var handedOff = false

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    isShowing = true
    applyWakeFlags()
    setContentView(buildMinimalView())
    handler.postDelayed(autoFinishRunnable, AUTO_FINISH_TIMEOUT_MS)
    requestUnlockOrOpenLuma()
  }

  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    applyWakeFlags()
    requestUnlockOrOpenLuma()
  }

  override fun onDestroy() {
    isShowing = false
    handler.removeCallbacks(autoFinishRunnable)
    super.onDestroy()
  }

  private fun applyWakeFlags() {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
      setShowWhenLocked(true)
      setTurnScreenOn(true)
    } else {
      @Suppress("DEPRECATION")
      window.addFlags(
        WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED or
          WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON
      )
    }
  }

  private fun buildMinimalView(): LinearLayout {
    val container = LinearLayout(this).apply {
      orientation = LinearLayout.VERTICAL
      gravity = Gravity.CENTER
      setBackgroundColor(Color.parseColor("#060310"))
      setPadding(64, 64, 64, 64)
    }

    val title = TextView(this).apply {
      text = "Hey Luma"
      setTextColor(Color.parseColor("#E9D5FF"))
      setTextSize(TypedValue.COMPLEX_UNIT_SP, 28f)
      typeface = Typeface.DEFAULT_BOLD
      gravity = Gravity.CENTER
    }

    val subtitle = TextView(this).apply {
      text = "Unlock your phone to start talking with Luma"
      setTextColor(Color.parseColor("#B8A5D6"))
      setTextSize(TypedValue.COMPLEX_UNIT_SP, 15f)
      gravity = Gravity.CENTER
      setPadding(0, 24, 0, 0)
    }

    container.addView(title)
    container.addView(subtitle)
    return container
  }

  private fun requestUnlockOrOpenLuma() {
    val km = getSystemService(Context.KEYGUARD_SERVICE) as? KeyguardManager
    if (km == null || !km.isKeyguardLocked) {
      openLumaVoiceAndFinish()
      return
    }
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      km.requestDismissKeyguard(
        this,
        object : KeyguardManager.KeyguardDismissCallback() {
          override fun onDismissSucceeded() {
            openLumaVoiceAndFinish()
          }

          override fun onDismissCancelled() {
            if (!isFinishing) {
              finish()
            }
          }

          override fun onDismissError() {
            if (!isFinishing) {
              finish()
            }
          }
        },
      )
    }
  }

  private fun openLumaVoiceAndFinish() {
    if (handedOff) return
    handedOff = true
    handler.removeCallbacks(autoFinishRunnable)
    LumaWakeWordModule.clearWakeAlertNotification(this)
    try {
      val launchIntent = Intent(
        Intent.ACTION_VIEW,
        Uri.parse("lumen://luma-voice"),
        this,
        MainActivity::class.java,
      ).apply {
        flags = Intent.FLAG_ACTIVITY_NEW_TASK or
          Intent.FLAG_ACTIVITY_SINGLE_TOP or
          Intent.FLAG_ACTIVITY_CLEAR_TOP
      }
      startActivity(launchIntent)
    } catch (_: Exception) {
      // Ignore launch errors; user can open Lumen manually
    }
    finish()
  }
}
`;

function ensureToolsNamespace(manifest) {
  manifest.manifest.$ = manifest.manifest.$ || {};
  if (!manifest.manifest.$['xmlns:tools']) {
    manifest.manifest.$['xmlns:tools'] = 'http://schemas.android.com/tools';
  }
}

function removePermissionWithToolsNode(manifest, permissionName) {
  manifest.manifest['uses-permission'] = manifest.manifest['uses-permission'] || [];
  const existing = manifest.manifest['uses-permission'].find(
    (entry) => entry?.$?.['android:name'] === permissionName
  );
  if (existing) {
    existing.$['tools:node'] = 'remove';
  } else {
    manifest.manifest['uses-permission'].push({
      $: {
        'android:name': permissionName,
        'tools:node': 'remove',
      },
    });
  }
}

function ensurePermissionPresent(manifest, permissionName) {
  manifest.manifest['uses-permission'] = manifest.manifest['uses-permission'] || [];
  const existing = manifest.manifest['uses-permission'].find(
    (entry) => entry?.$?.['android:name'] === permissionName
  );
  if (existing && existing.$['tools:node'] === 'remove') {
    delete existing.$['tools:node'];
  }
  if (!existing) {
    manifest.manifest['uses-permission'].push({
      $: {
        'android:name': permissionName,
      },
    });
  }
}

function removeServiceWithToolsNode(manifest, serviceName) {
  const app = AndroidConfig.Manifest.getMainApplicationOrThrow(manifest);
  app.service = Array.isArray(app.service) ? app.service : [];
  const existing = app.service.find((entry) => entry?.$?.['android:name'] === serviceName);
  if (existing) {
    existing.$['tools:node'] = 'remove';
  } else {
    app.service.push({
      $: {
        'android:name': serviceName,
        'tools:node': 'remove',
      },
    });
  }
}

function upsertLumaService(manifest) {
  const app = AndroidConfig.Manifest.getMainApplicationOrThrow(manifest);
  app.service = Array.isArray(app.service) ? app.service : [];
  const existing = app.service.find((entry) => entry?.$?.['android:name'] === LUMA_SERVICE_NAME);
  const serviceAttrs = {
    'android:name': LUMA_SERVICE_NAME,
    'android:exported': 'false',
    'android:foregroundServiceType': 'microphone',
    'android:stopWithTask': 'true',
  };
  if (existing) {
    existing.$ = serviceAttrs;
  } else {
    app.service.push({ $: serviceAttrs });
  }
}

function upsertLumaWakeActivity(manifest) {
  const app = AndroidConfig.Manifest.getMainApplicationOrThrow(manifest);
  app.activity = Array.isArray(app.activity) ? app.activity : [];
  const existing = app.activity.find(
    (entry) => entry?.$?.['android:name'] === LUMA_WAKE_ACTIVITY_NAME
  );
  const activityAttrs = {
    'android:name': LUMA_WAKE_ACTIVITY_NAME,
    'android:exported': 'false',
    'android:excludeFromRecents': 'true',
    'android:launchMode': 'singleInstance',
    'android:taskAffinity': '',
    'android:theme': '@android:style/Theme.Black.NoTitleBar.Fullscreen',
  };
  if (existing) {
    existing.$ = activityAttrs;
  } else {
    app.activity.push({ $: activityAttrs });
  }
}

function registerPackageInMainApplication(contents) {
  if (contents.includes(LUMA_PACKAGE_CLASS)) {
    return contents;
  }
  const anchor = /PackageList\(this\)\.packages\.apply\s*\{/;
  if (anchor.test(contents)) {
    return contents.replace(anchor, (match) => `${match}\n          add(${LUMA_PACKAGE_CLASS})`);
  }
  return contents;
}

/**
 * Stage 3 Expo config plugin: adds a hardened, opt-in Android microphone foreground
 * service (LumaWakeWordForegroundService) for background & best-effort screen-off
 * "Hey Luma" detection, while keeping library-bundled unguarded services removed.
 */
function withLumaBackgroundWakeWord(config) {
  let nextConfig = withAndroidManifest(config, (modConfig) => {
    const manifest = modConfig.modResults;
    ensureToolsNamespace(manifest);

    for (const permission of STAGE_3_ADDED_PERMISSIONS) {
      ensurePermissionPresent(manifest, permission);
    }
    for (const permission of STILL_REMOVED_PERMISSIONS) {
      removePermissionWithToolsNode(manifest, permission);
    }
    for (const service of STILL_REMOVED_SERVICES) {
      removeServiceWithToolsNode(manifest, service);
    }
    upsertLumaService(manifest);
    upsertLumaWakeActivity(manifest);

    return modConfig;
  });

  nextConfig = withMainApplication(nextConfig, (modConfig) => {
    modConfig.modResults.contents = registerPackageInMainApplication(
      modConfig.modResults.contents
    );
    return modConfig;
  });

  nextConfig = withDangerousMod(nextConfig, [
    'android',
    async (modConfig) => {
      const root = modConfig.modRequest.platformProjectRoot;
      const pkgDir = path.join(
        root,
        'app',
        'src',
        'main',
        'java',
        'com',
        'sahib',
        'lumen',
        'wakeword'
      );
      fs.mkdirSync(pkgDir, { recursive: true });
      fs.writeFileSync(path.join(pkgDir, 'LumaWakeWordForegroundService.kt'), SERVICE_KT, 'utf8');
      fs.writeFileSync(path.join(pkgDir, 'LumaWakeWordModule.kt'), MODULE_KT, 'utf8');
      fs.writeFileSync(path.join(pkgDir, 'LumaWakeWordPackage.kt'), PACKAGE_KT, 'utf8');
      fs.writeFileSync(path.join(pkgDir, 'LumaWakeActivity.kt'), WAKE_ACTIVITY_KT, 'utf8');

      const drawableDir = path.join(root, 'app', 'src', 'main', 'res', 'drawable');
      fs.mkdirSync(drawableDir, { recursive: true });
      fs.writeFileSync(path.join(drawableDir, 'ic_luma_mic_stat.xml'), MIC_ICON_XML, 'utf8');

      const proguardPath = path.join(root, 'app', 'proguard-rules.pro');
      if (fs.existsSync(proguardPath)) {
        const current = fs.readFileSync(proguardPath, 'utf8');
        if (!current.includes(PROGUARD_KEEP_RULE)) {
          fs.writeFileSync(proguardPath, `${current.trimEnd()}\n${PROGUARD_KEEP_RULE}\n`, 'utf8');
        }
      }

      return modConfig;
    },
  ]);

  return nextConfig;
}

module.exports = withLumaBackgroundWakeWord;
module.exports.registerPackageInMainApplication = registerPackageInMainApplication;
