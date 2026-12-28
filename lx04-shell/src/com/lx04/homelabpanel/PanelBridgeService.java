package com.lx04.homelabpanel;

import android.app.ActivityManager;
import android.app.Notification;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.BitmapShader;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.PixelFormat;
import android.graphics.Shader;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.util.Log;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.WindowManager;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.lang.reflect.Constructor;
import java.lang.reflect.Method;
import java.net.HttpURLConnection;
import java.net.URL;

/**
 * Lightweight :bridge foreground service keeping VoiceBridgeClient alive 24/7
 * even if the WebView MainActivity process is killed, and rendering a draggable
 * floating return icon whenever MainActivity is not visible.
 */
public class PanelBridgeService extends Service {
    private static final String TAG = "LX04Service";
    private static final int NOTIF_ID = 1001;
    private static final String CHANNEL_ID = "lx04_panel";

    public static final String ACTION_START = "com.lx04.homelabpanel.ACTION_START";
    public static final String ACTION_SET_VISIBLE = "com.lx04.homelabpanel.ACTION_SET_VISIBLE";
    public static final String ACTION_RELOAD_CONFIG = "com.lx04.homelabpanel.ACTION_RELOAD_CONFIG";
    public static final String EXTRA_VISIBLE = "visible";

    // Instance state inside :bridge process (defaults to false so overlay shows if started standalone)
    private boolean activityVisible = false;
    private String activeServerUrl = "";
    private String activeVoiceToken = "";

    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final Runnable checkMainAliveTask = new Runnable() {
        @Override
        public void run() {
            if (!activityVisible) return;
            if (!isMainProcessAlive()) {
                Log.i(TAG, "MainActivity process died; showing floating return icon");
                activityVisible = false;
                updateFloatingVisibility();
                return;
            }
            mainHandler.postDelayed(this, 2000L);
        }
    };
    private VoiceBridgeClient voiceBridge;
    private WindowManager windowManager;
    private View floatingView;
    private ImageView floatingImageView;
    private TextView floatingLabelView;
    private WindowManager.LayoutParams floatParams;
    private boolean floatAdded = false;

    private static void startCompat(Context ctx, Intent i) {
        try {
            if (Build.VERSION.SDK_INT >= 26) {
                Method m = Context.class.getMethod("startForegroundService", Intent.class);
                m.invoke(ctx, i);
            } else {
                ctx.startService(i);
            }
        } catch (Throwable t) {
            try {
                ctx.startService(i);
            } catch (Throwable t2) {
                Log.w(TAG, "startCompat failed: " + t2.getMessage());
            }
        }
    }

    public static void ensureStarted(Context ctx) {
        Intent i = new Intent(ctx, PanelBridgeService.class);
        i.setAction(ACTION_START);
        startCompat(ctx, i);
    }

    public static void setActivityVisible(Context ctx, boolean visible) {
        Intent i = new Intent(ctx, PanelBridgeService.class);
        i.setAction(ACTION_SET_VISIBLE);
        i.putExtra(EXTRA_VISIBLE, visible);
        startCompat(ctx, i);
    }

    public static void reloadConfig(Context ctx) {
        Intent i = new Intent(ctx, PanelBridgeService.class);
        i.setAction(ACTION_RELOAD_CONFIG);
        startCompat(ctx, i);
    }

    @Override
    public void onCreate() {
        super.onCreate();
        startForegroundCompat();
        windowManager = (WindowManager) getSystemService(Context.WINDOW_SERVICE);
        restartVoiceBridgeIfNeeded(true);
        Log.i(TAG, "PanelBridgeService (:bridge) started");
    }

    private void restartVoiceBridgeIfNeeded(boolean force) {
        String url = ServerConfig.getServerUrl(this);
        String token = ServerConfig.getVoiceToken(this);
        if (!force && url.equals(activeServerUrl) && token.equals(activeVoiceToken)) return;
        activeServerUrl = url;
        activeVoiceToken = token;
        if (voiceBridge != null) {
            voiceBridge.stop();
            voiceBridge = null;
        }
        if (url.isEmpty()) {
            Log.i(TAG, "No server_url configured yet; VoiceBridgeClient idle");
            return;
        }
        String host = ServerConfig.getHost(url);
        int port = ServerConfig.getPort(url);
        if (host.isEmpty()) return;
        Log.i(TAG, "Connecting VoiceBridgeClient to " + host + ":" + port + "/ws/voice token_auth=" + (!token.isEmpty()));
        voiceBridge = new VoiceBridgeClient(
            this,
            host,
            port,
            "/ws/voice",
            token,
            new Runnable() {
                @Override
                public void run() {
                    if (!activityVisible) {
                        mainHandler.post(new Runnable() {
                            @Override
                            public void run() {
                                bringPanelToFront();
                            }
                        });
                    }
                }
            }
        );
        voiceBridge.start();
        refreshFloatingAvatarAsync(url);
    }

    private void refreshFloatingAvatarAsync(final String baseUrl) {
        if (baseUrl == null || baseUrl.isEmpty()) return;
        new Thread(new Runnable() {
            @Override
            public void run() {
                HttpURLConnection conn = null;
                InputStream is = null;
                FileOutputStream fos = null;
                File tmpFile = new File(getFilesDir(), "floating_avatar.jpg.tmp");
                File cacheFile = new File(getFilesDir(), "floating_avatar.jpg");
                final int maxBytes = 512 * 1024;
                try {
                    String imgUrl = baseUrl + "media/mascot/idle";
                    conn = (HttpURLConnection) new URL(imgUrl).openConnection();
                    conn.setConnectTimeout(4000);
                    conn.setReadTimeout(5000);
                    if (conn.getResponseCode() == 200) {
                        int contentLen = conn.getContentLength();
                        if (contentLen > maxBytes) {
                            Log.w(TAG, "floating avatar too large: " + contentLen);
                            return;
                        }
                        is = conn.getInputStream();
                        fos = new FileOutputStream(tmpFile, false);
                        byte[] buf = new byte[4096];
                        int n;
                        int total = 0;
                        while ((n = is.read(buf)) > 0) {
                            total += n;
                            if (total > maxBytes) {
                                Log.w(TAG, "floating avatar exceeded 512KB limit; aborting");
                                fos.close();
                                fos = null;
                                tmpFile.delete();
                                return;
                            }
                            fos.write(buf, 0, n);
                        }
                        fos.flush();
                        fos.getFD().sync();
                        fos.close();
                        fos = null;
                        if (total > 0 && tmpFile.renameTo(cacheFile)) {
                            final Bitmap bm = BitmapFactory.decodeFile(cacheFile.getAbsolutePath());
                            if (bm != null) {
                                mainHandler.post(new Runnable() {
                                    @Override
                                    public void run() {
                                        if (floatingImageView != null) {
                                            floatingImageView.setImageBitmap(makeCircularIcon(bm, dp(44)));
                                        }
                                    }
                                });
                            }
                        } else {
                            tmpFile.delete();
                        }
                    }
                } catch (Throwable t) {
                    tmpFile.delete();
                    Log.d(TAG, "floating avatar fetch skipped: " + t.getMessage());
                } finally {
                    if (is != null) try { is.close(); } catch (Throwable ignored) {}
                    if (fos != null) try { fos.close(); } catch (Throwable ignored) {}
                    if (conn != null) conn.disconnect();
                }
            }
        }, "LX04AvatarFetch").start();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null) {
            String act = intent.getAction();
            if (ACTION_SET_VISIBLE.equals(act)) {
                activityVisible = intent.getBooleanExtra(EXTRA_VISIBLE, false);
                String name = ServerConfig.getMascotName(this);
                if (floatingLabelView != null) {
                    floatingLabelView.setText(name);
                }
            } else if (ACTION_RELOAD_CONFIG.equals(act)) {
                restartVoiceBridgeIfNeeded(true);
            }
        }
        mainHandler.removeCallbacks(checkMainAliveTask);
        if (activityVisible) {
            mainHandler.postDelayed(checkMainAliveTask, 2000L);
        }
        mainHandler.post(new Runnable() {
            @Override
            public void run() {
                updateFloatingVisibility();
            }
        });
        return START_STICKY;
    }

    private boolean isMainProcessAlive() {
        try {
            ActivityManager am = (ActivityManager) getSystemService(Context.ACTIVITY_SERVICE);
            if (am == null) return true;
            java.util.List<ActivityManager.RunningAppProcessInfo> list = am.getRunningAppProcesses();
            if (list == null) return true;
            String target = getPackageName();
            for (ActivityManager.RunningAppProcessInfo info : list) {
                if (target.equals(info.processName)) {
                    return true;
                }
            }
            return false;
        } catch (Throwable t) {
            return true;
        }
    }

    @Override
    public void onTaskRemoved(Intent rootIntent) {
        activityVisible = false;
        mainHandler.post(new Runnable() {
            @Override
            public void run() {
                updateFloatingVisibility();
            }
        });
        super.onTaskRemoved(rootIntent);
    }

    @Override
    public void onDestroy() {
        mainHandler.removeCallbacks(checkMainAliveTask);
        removeFloatingView();
        if (voiceBridge != null) {
            voiceBridge.stop();
            voiceBridge = null;
        }
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    private void bringPanelToFront() {
        try {
            Intent i = new Intent(this, MainActivity.class);
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_REORDER_TO_FRONT | Intent.FLAG_ACTIVITY_SINGLE_TOP);
            startActivity(i);
        } catch (Throwable t) {
            Log.w(TAG, "bringPanelToFront failed: " + t.getMessage());
        }
    }

    private void startForegroundCompat() {
        try {
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            Notification.Builder nb;
            if (Build.VERSION.SDK_INT >= 26 && nm != null) {
                try {
                    Class<?> chCls = Class.forName("android.app.NotificationChannel");
                    Constructor<?> ctor = chCls.getConstructor(String.class, CharSequence.class, int.class);
                    // IMPORTANCE_LOW = 2
                    Object ch = ctor.newInstance(CHANNEL_ID, "LX04 面板语音服务", 2);
                    Method createCh = NotificationManager.class.getMethod("createNotificationChannel", chCls);
                    createCh.invoke(nm, ch);
                } catch (Throwable t) {
                    Log.w(TAG, "NotificationChannel reflection failed: " + t.getMessage());
                }
                Constructor<Notification.Builder> nbCtor =
                    Notification.Builder.class.getConstructor(Context.class, String.class);
                nb = nbCtor.newInstance(this, CHANNEL_ID);
            } else {
                nb = new Notification.Builder(this);
            }
            Intent launch = new Intent(this, MainActivity.class);
            launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_REORDER_TO_FRONT);
            PendingIntent pi = PendingIntent.getActivity(this, 0, launch, 0);
            nb.setContentTitle("LX04 Muse Panel")
              .setContentText("后台守护与语音服务运行中")
              .setSmallIcon(R.drawable.ic_launcher)
              .setContentIntent(pi)
              .setOngoing(true);
            startForeground(NOTIF_ID, nb.build());
        } catch (Throwable t) {
            Log.e(TAG, "startForegroundCompat failed: " + t.getMessage());
        }
    }

    private void ensureFloatingView() {
        if (floatingView != null || windowManager == null) return;
        try {
            LinearLayout box = new LinearLayout(this);
            box.setOrientation(LinearLayout.VERTICAL);
            box.setGravity(Gravity.CENTER_HORIZONTAL);
            box.setAlpha(0.95f);

            int sizePx = dp(44);
            File cached = new File(getFilesDir(), "floating_avatar.jpg");
            Bitmap src = cached.exists()
                ? BitmapFactory.decodeFile(cached.getAbsolutePath())
                : null;
            if (src == null) {
                src = BitmapFactory.decodeResource(getResources(), R.drawable.ic_launcher);
            }
            ImageView iv = new ImageView(this);
            floatingImageView = iv;
            if (src != null) {
                iv.setImageBitmap(makeCircularIcon(src, sizePx));
            } else {
                iv.setBackgroundColor(Color.parseColor("#2563EB"));
            }
            LinearLayout.LayoutParams ivLp = new LinearLayout.LayoutParams(sizePx, sizePx);
            box.addView(iv, ivLp);

            TextView tv = new TextView(this);
            floatingLabelView = tv;
            tv.setText(ServerConfig.getMascotName(this));
            tv.setTextColor(Color.WHITE);
            tv.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11);
            tv.setPadding(dp(8), dp(2), dp(8), dp(2));
            GradientDrawable pillBg = new GradientDrawable();
            pillBg.setColor(Color.argb(215, 15, 23, 42));
            pillBg.setCornerRadius(dp(10));
            pillBg.setStroke(dp(1), Color.argb(140, 255, 255, 255));
            tv.setBackground(pillBg);
            LinearLayout.LayoutParams tvLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            );
            tvLp.topMargin = dp(2);
            box.addView(tv, tvLp);

            int winType = (Build.VERSION.SDK_INT >= 26) ? 2038 : WindowManager.LayoutParams.TYPE_PHONE;
            floatParams = new WindowManager.LayoutParams(
                WindowManager.LayoutParams.WRAP_CONTENT,
                WindowManager.LayoutParams.WRAP_CONTENT,
                winType,
                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE | WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
                PixelFormat.TRANSLUCENT
            );
            floatParams.gravity = Gravity.TOP | Gravity.LEFT;
            floatParams.x = 714;
            floatParams.y = 188;

            final int screenW = getResources().getDisplayMetrics().widthPixels;
            final int screenH = getResources().getDisplayMetrics().heightPixels;
            box.setOnTouchListener(new View.OnTouchListener() {
                private int startX, startY;
                private float touchX, touchY;
                private boolean dragged;

                @Override
                public boolean onTouch(View v, MotionEvent ev) {
                    switch (ev.getAction()) {
                        case MotionEvent.ACTION_DOWN:
                            startX = floatParams.x;
                            startY = floatParams.y;
                            touchX = ev.getRawX();
                            touchY = ev.getRawY();
                            dragged = false;
                            return true;
                        case MotionEvent.ACTION_MOVE:
                            int dx = (int) (ev.getRawX() - touchX);
                            int dy = (int) (ev.getRawY() - touchY);
                            if (Math.abs(dx) > 10 || Math.abs(dy) > 10) {
                                dragged = true;
                            }
                            if (dragged && floatAdded) {
                                int maxX = Math.max(0, screenW - v.getWidth());
                                int maxY = Math.max(0, screenH - v.getHeight());
                                floatParams.x = clamp(startX + dx, 0, maxX);
                                floatParams.y = clamp(startY + dy, 0, maxY);
                                try {
                                    windowManager.updateViewLayout(floatingView, floatParams);
                                } catch (Throwable ignored) {}
                            }
                            return true;
                        case MotionEvent.ACTION_UP:
                            if (!dragged) {
                                bringPanelToFront();
                            }
                            return true;
                        default:
                            return false;
                    }
                }
            });

            floatingView = box;
        } catch (Throwable t) {
            Log.e(TAG, "ensureFloatingView failed: " + t.getMessage());
        }
    }

    private void updateFloatingVisibility() {
        if (activityVisible) {
            if (floatingView != null && floatAdded) {
                floatingView.setVisibility(View.GONE);
            }
            return;
        }
        ensureFloatingView();
        if (floatingView == null || windowManager == null) return;
        if (!floatAdded) {
            try {
                windowManager.addView(floatingView, floatParams);
                floatAdded = true;
                Log.i(TAG, "Floating return icon shown");
            } catch (Throwable t) {
                Log.w(TAG, "Cannot add floating overlay (check SYSTEM_ALERT_WINDOW): " + t.getMessage());
            }
        } else {
            floatingView.setVisibility(View.VISIBLE);
        }
    }

    private void removeFloatingView() {
        if (floatingView != null && floatAdded && windowManager != null) {
            try { windowManager.removeView(floatingView); } catch (Throwable ignored) {}
            floatAdded = false;
        }
        floatingView = null;
    }

    private int dp(int v) {
        return Math.round(v * getResources().getDisplayMetrics().density);
    }

    private static int clamp(int v, int lo, int hi) {
        return v < lo ? lo : (v > hi ? hi : v);
    }

    private static Bitmap makeCircularIcon(Bitmap src, int size) {
        Bitmap scaled = Bitmap.createScaledBitmap(src, size, size, true);
        Bitmap out = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888);
        Canvas c = new Canvas(out);
        float r = size / 2f;

        Paint imgPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        imgPaint.setShader(new BitmapShader(scaled, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP));
        c.drawCircle(r, r, r - 4f, imgPaint);

        // White outer halo so the blue ring pops on both dark & bright backgrounds
        Paint halo = new Paint(Paint.ANTI_ALIAS_FLAG);
        halo.setStyle(Paint.Style.STROKE);
        halo.setStrokeWidth(2.5f);
        halo.setColor(Color.argb(230, 255, 255, 255));
        c.drawCircle(r, r, r - 1.5f, halo);

        Paint ring = new Paint(Paint.ANTI_ALIAS_FLAG);
        ring.setStyle(Paint.Style.STROKE);
        ring.setStrokeWidth(4.0f);
        ring.setColor(Color.parseColor("#2563EB"));
        c.drawCircle(r, r, r - 4.0f, ring);
        return out;
    }
}
