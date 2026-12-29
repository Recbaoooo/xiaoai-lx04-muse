package com.lx04.homelabpanel;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.media.AudioManager;
import android.util.Log;

/**
 * ADB/system-only broadcast receiver protected by android.permission.DUMP.
 * Allows safe device management without relying on exported Activity extras.
 */
public class AdminCommandReceiver extends BroadcastReceiver {
    private static final String TAG = "LX04Admin";

    public static final String ACTION_SET_SERVER = "com.lx04.homelabpanel.ADMIN_SET_SERVER";
    public static final String ACTION_SET_TOKEN = "com.lx04.homelabpanel.ADMIN_SET_TOKEN";
    public static final String ACTION_SET_VOLUME = "com.lx04.homelabpanel.ADMIN_SET_VOLUME";
    public static final String ACTION_RELOAD = "com.lx04.homelabpanel.ADMIN_RELOAD";

    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null || intent.getAction() == null) return;
        String action = intent.getAction();
        if (ACTION_SET_SERVER.equals(action)) {
            String url = intent.getStringExtra("server_url");
            boolean ok = ServerConfig.saveServerUrl(context, url);
            Log.i(TAG, "ADMIN_SET_SERVER saved=" + ok);
            if (ok) {
                PanelBridgeService.reloadConfig(context);
            }
        } else if (ACTION_SET_TOKEN.equals(action)) {
            String token = intent.getStringExtra("token");
            boolean ok = ServerConfig.saveVoiceToken(context, token);
            // Never log token contents.
            Log.i(TAG, "ADMIN_SET_TOKEN saved=" + ok + " cleared=" + (token == null || token.trim().isEmpty()));
            if (ok) {
                PanelBridgeService.reloadConfig(context);
            }
        } else if (ACTION_SET_VOLUME.equals(action)) {
            AudioManager am = (AudioManager) context.getSystemService(Context.AUDIO_SERVICE);
            if (am == null) return;
            int max = am.getStreamMaxVolume(AudioManager.STREAM_MUSIC);
            int cur = am.getStreamVolume(AudioManager.STREAM_MUSIC);
            int target = cur;
            if (intent.hasExtra("volume")) {
                target = intent.getIntExtra("volume", cur);
            } else if (intent.hasExtra("delta")) {
                int delta = intent.getIntExtra("delta", 0);
                if (delta < -3) delta = -3;
                if (delta > 3) delta = 3;
                target = cur + delta;
            }
            if (target < 0) target = 0;
            if (target > max) target = max;
            am.setStreamVolume(AudioManager.STREAM_MUSIC, target, 0);
            Log.i(TAG, "ADMIN_SET_VOLUME " + cur + " -> " + target + "/" + max);
        } else if (ACTION_RELOAD.equals(action)) {
            Log.i(TAG, "ADMIN_RELOAD");
            PanelBridgeService.reloadConfig(context);
        } else {
            Log.w(TAG, "Ignored unknown action: " + action);
        }
    }
}
