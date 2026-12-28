package com.lx04.homelabpanel;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.media.AudioManager;
import android.media.MediaPlayer;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.ConsoleMessage;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.util.Log;

public class MainActivity extends Activity {
    private static final String TAG = "LX04Panel";
    public static final String EXTRA_SERVER_URL = "server_url";

    private WebView webView;
    private String currentServerUrl = "";
    private boolean showingSetup = false;
    private MediaPlayer mediaPlayer;
    private AudioManager audioManager;
    private final AudioManager.OnAudioFocusChangeListener focusListener =
        new AudioManager.OnAudioFocusChangeListener() {
            @Override
            public void onAudioFocusChange(int focusChange) {
                if (focusChange == AudioManager.AUDIOFOCUS_LOSS
                    || focusChange == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT) {
                    stopMediaInternal();
                }
            }
        };
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private boolean retryScheduled = false;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        audioManager = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
        requestWindowFeature(Window.FEATURE_NO_TITLE);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_FULLSCREEN);
        hideSystemUi();

        webView = new WebView(this);
        webView.setBackgroundColor(Color.parseColor("#FFFFFF"));
        webView.setVerticalScrollBarEnabled(false);
        webView.setHorizontalScrollBarEnabled(false);
        webView.setOverScrollMode(View.OVER_SCROLL_NEVER);

        WebSettings ws = webView.getSettings();
        ws.setJavaScriptEnabled(true);
        ws.setDomStorageEnabled(true);
        ws.setAllowFileAccess(false);
        ws.setAllowContentAccess(false);
        ws.setCacheMode(WebSettings.LOAD_NO_CACHE);
        ws.setUseWideViewPort(true);
        ws.setLoadWithOverviewMode(true);
        if (Build.VERSION.SDK_INT >= 17) {
            ws.setMediaPlaybackRequiresUserGesture(false);
        }
        if (Build.VERSION.SDK_INT >= 23) {
            if (checkSelfPermission("android.permission.RECORD_AUDIO") != 0) {
                Log.w(TAG, "RECORD_AUDIO permission not granted! Run: adb shell pm grant " + getPackageName() + " android.permission.RECORD_AUDIO");
            }
        }

        webView.addJavascriptInterface(new Bridge(), "LX04Bridge");

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onConsoleMessage(ConsoleMessage cm) {
                Log.i(TAG, "JS[" + cm.messageLevel() + "]: " + cm.message() + " @" + cm.lineNumber());
                return true;
            }
        });

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, String url) {
                if (showingSetup && "about:blank".equals(url)) return false;
                if (ServerConfig.isSameOrigin(url, currentServerUrl)) return false;
                Log.w(TAG, "Blocked cross-origin navigation: " + url);
                return true;
            }

            @Override
            public void onReceivedError(WebView view, int errorCode, String description, String failingUrl) {
                if (showingSetup) return;
                Log.w(TAG, "Load error " + errorCode + ": " + description + " (" + failingUrl + ")");
                scheduleRetry();
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (showingSetup) return;
                if (Build.VERSION.SDK_INT >= 23 && request.isForMainFrame()) {
                    Log.w(TAG, "MainFrame error: " + error.getDescription());
                    scheduleRetry();
                }
            }
        });

        setContentView(webView);
        applyServerIntent(getIntent());
        currentServerUrl = ServerConfig.getServerUrl(this);
        if (currentServerUrl.isEmpty()) {
            showSetupPage("");
        } else {
            showingSetup = false;
            webView.loadUrl(currentServerUrl);
        }

        PanelBridgeService.ensureStarted(this);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        if (applyServerIntent(intent)) {
            currentServerUrl = ServerConfig.getServerUrl(this);
            showingSetup = false;
            if (webView != null && !currentServerUrl.isEmpty()) {
                webView.loadUrl(currentServerUrl);
            }
        }
    }

    private boolean applyServerIntent(Intent intent) {
        if (intent == null) return false;
        String extra = intent.getStringExtra(EXTRA_SERVER_URL);
        if (extra == null || extra.trim().isEmpty()) return false;
        // Security: only accept exported Intent server_url on first-time setup
        // (already-configured devices must be updated via root deploy-lx04.sh or setup UI).
        if (ServerConfig.hasConfiguredServer(this)) {
            Log.w(TAG, "Ignored exported server_url intent because device is already configured");
            return false;
        }
        if (ServerConfig.saveServerUrl(this, extra)) {
            String saved = ServerConfig.getServerUrl(this);
            Log.i(TAG, "Saved server_url from first-run intent: " + saved);
            PanelBridgeService.reloadConfig(this);
            return true;
        }
        return false;
    }

    private void showSetupPage(String hint) {
        showingSetup = true;
        String safeHint = hint != null ? hint.replace("<", "&lt;").replace(">", "&gt;") : "";
        String safeVal = currentServerUrl != null ? currentServerUrl.replace("\"", "&quot;") : "";
        String html = "<!DOCTYPE html><html><head><meta charset='utf-8'>"
            + "<meta name='viewport' content='width=800,user-scalable=no'>"
            + "<style>body{margin:0;background:#0F172A;color:#F8FAFC;font-family:sans-serif;display:flex;align-items:center;justify-content:center;height:480px;}"
            + ".box{width:620px;background:#1E293B;border:1px solid #334155;border-radius:20px;padding:28px 32px;box-sizing:border-box;}"
            + "h1{margin:0 0 8px;font-size:26px;}p{margin:0 0 18px;font-size:15px;color:#94A3B8;line-height:1.45;}"
            + "input{width:100%;box-sizing:border-box;font-size:20px;padding:12px 14px;border-radius:12px;border:1px solid #475569;background:#0F172A;color:#FFF;margin-bottom:14px;}"
            + "button{font-size:18px;font-weight:700;padding:12px 24px;border-radius:12px;border:0;background:#2563EB;color:#FFF;}"
            + ".hint{color:#FCA5A5;font-size:14px;margin-top:10px;}.cmd{margin-top:16px;font-size:12px;color:#64748B;font-family:monospace;}"
            + "</style></head><body><div class='box'>"
            + "<h1>LX04 Muse Panel</h1>"
            + "<p>请输入你的 Homelab / Docker 面板服务地址（例如 http://192.168.1.10:8088）</p>"
            + "<input id='u' type='text' value='" + safeVal + "' placeholder='http://192.168.x.x:8088'>"
            + "<button onclick=\"save()\">保存并连接</button>"
            + (safeHint.isEmpty() ? "" : "<div class='hint'>" + safeHint + "</div>")
            + "<div class='cmd'>ADB: am start -n com.lx04.homelabpanel/.MainActivity --es server_url http://IP:8088</div>"
            + "<script>function save(){var v=document.getElementById('u').value;if(window.LX04Bridge&&window.LX04Bridge.setServerUrl){window.LX04Bridge.setServerUrl(v);}}</script>"
            + "</div></body></html>";
        if (webView != null) {
            webView.loadDataWithBaseURL("about:blank", html, "text/html", "UTF-8", null);
        }
    }

    private void scheduleRetry() {
        if (retryScheduled || currentServerUrl.isEmpty()) return;
        retryScheduled = true;
        mainHandler.postDelayed(new Runnable() {
            @Override
            public void run() {
                retryScheduled = false;
                if (webView != null && !showingSetup && !currentServerUrl.isEmpty()) {
                    webView.loadUrl(currentServerUrl);
                }
            }
        }, 4000);
    }

    private void hideSystemUi() {
        View decor = getWindow().getDecorView();
        decor.setSystemUiVisibility(
            View.SYSTEM_UI_FLAG_LAYOUT_STABLE
            | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
            | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
            | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
            | View.SYSTEM_UI_FLAG_FULLSCREEN
            | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
        );
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) hideSystemUi();
    }

    @Override
    protected void onResume() {
        super.onResume();
        hideSystemUi();
        if (webView != null) webView.onResume();
        PanelBridgeService.setActivityVisible(this, true);
    }

    @Override
    protected void onPause() {
        PanelBridgeService.setActivityVisible(this, false);
        super.onPause();
    }

    @Override
    protected void onStop() {
        PanelBridgeService.setActivityVisible(this, false);
        super.onStop();
    }

    @Override
    public void onBackPressed() {
        if (webView != null) {
            webView.evaluateJavascript("window.onLX04Back && window.onLX04Back();", null);
        }
    }

    @Override
    protected void onDestroy() {
        stopMediaInternal();
        if (webView != null) {
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }

    private void stopMediaInternal() {
        if (mediaPlayer != null) {
            try { mediaPlayer.stop(); } catch (Exception ignored) {}
            try { mediaPlayer.release(); } catch (Exception ignored) {}
            mediaPlayer = null;
        }
        if (audioManager != null) {
            try { audioManager.abandonAudioFocus(focusListener); } catch (Exception ignored) {}
        }
    }

    private final class Bridge {
        private boolean isTrustedWebOrigin(boolean allowSetupPage) {
            final String[] urlHolder = new String[]{""};
            if (Looper.myLooper() == Looper.getMainLooper()) {
                urlHolder[0] = webView != null ? webView.getUrl() : "";
            } else {
                final Object lock = new Object();
                final boolean[] done = new boolean[]{false};
                mainHandler.post(new Runnable() {
                    @Override
                    public void run() {
                        urlHolder[0] = webView != null ? webView.getUrl() : "";
                        synchronized (lock) {
                            done[0] = true;
                            lock.notifyAll();
                        }
                    }
                });
                synchronized (lock) {
                    long end = System.currentTimeMillis() + 500L;
                    while (!done[0] && System.currentTimeMillis() < end) {
                        try { lock.wait(100L); } catch (InterruptedException ignored) { break; }
                    }
                }
            }
            String u = urlHolder[0] != null ? urlHolder[0] : "";
            if (allowSetupPage && showingSetup && ("about:blank".equals(u) || u.isEmpty())) {
                return true;
            }
            return ServerConfig.isSameOrigin(u, currentServerUrl);
        }

        @JavascriptInterface
        public void openClock() {
            if (!isTrustedWebOrigin(false)) return;
            mainHandler.post(new Runnable() {
                @Override
                public void run() {
                    try {
                        Intent intent = new Intent("com.xiaomi.micolauncher.LOCKSCREEN");
                        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                        startActivity(intent);
                    } catch (Exception e) {
                        Log.e(TAG, "openClock failed", e);
                    }
                }
            });
        }

        @JavascriptInterface
        public void openMiHome() {
            if (!isTrustedWebOrigin(false)) return;
            mainHandler.post(new Runnable() {
                @Override
                public void run() {
                    try {
                        Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse("mico://homepage/miot"));
                        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                        startActivity(intent);
                    } catch (Exception e) {
                        Log.w(TAG, "openMiHome URI failed, falling back to Launcher", e);
                        try {
                            Intent fb = new Intent();
                            fb.setClassName("com.xiaomi.micolauncher", "com.xiaomi.micolauncher.Launcher");
                            fb.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                            startActivity(fb);
                        } catch (Exception e2) {
                            Log.e(TAG, "openMiHome fallback failed", e2);
                        }
                    }
                }
            });
        }

        @JavascriptInterface
        public void openSettings() {
            if (!isTrustedWebOrigin(false)) return;
            mainHandler.post(new Runnable() {
                @Override
                public void run() {
                    try {
                        Intent intent = new Intent();
                        intent.setClassName("com.xiaomi.mico.settings", "com.xiaomi.mico.settings.SettingsActivity");
                        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                        startActivity(intent);
                    } catch (Exception e) {
                        Log.e(TAG, "openSettings failed", e);
                    }
                }
            });
        }

        @JavascriptInterface
        public void openStockHome() {
            if (!isTrustedWebOrigin(false)) return;
            mainHandler.post(new Runnable() {
                @Override
                public void run() {
                    try {
                        Intent intent = new Intent();
                        intent.setClassName("com.xiaomi.micolauncher", "com.xiaomi.micolauncher.Launcher");
                        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                        startActivity(intent);
                    } catch (Exception e) {
                        Log.e(TAG, "openStockHome failed", e);
                    }
                }
            });
        }

        @JavascriptInterface
        public void setBrightness(final float val) {
            if (!isTrustedWebOrigin(false)) return;
            mainHandler.post(new Runnable() {
                @Override
                public void run() {
                    WindowManager.LayoutParams lp = getWindow().getAttributes();
                    lp.screenBrightness = val;
                    getWindow().setAttributes(lp);
                    if (webView != null) {
                        webView.setBackgroundColor(
                            Color.parseColor(val >= 0 && val < 0.3f ? "#0E1117" : "#FFFFFF")
                        );
                    }
                }
            });
        }

        @JavascriptInterface
        public void playAudioUrl(final String url, final boolean notifyEnd) {
            if (!isTrustedWebOrigin(false)) return;
            if (!ServerConfig.isSameOrigin(url, currentServerUrl)) {
                Log.w(TAG, "Blocked cross-origin/non-HTTP playAudioUrl: " + url);
                return;
            }
            mainHandler.post(new Runnable() {
                @Override
                public void run() {
                    try {
                        stopMediaInternal();
                        if (audioManager != null) {
                            audioManager.requestAudioFocus(
                                focusListener,
                                AudioManager.STREAM_MUSIC,
                                AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_EXCLUSIVE
                            );
                        }
                        mediaPlayer = new MediaPlayer();
                        mediaPlayer.setAudioStreamType(AudioManager.STREAM_MUSIC);
                        mediaPlayer.setDataSource(url);
                        mediaPlayer.setOnCompletionListener(new MediaPlayer.OnCompletionListener() {
                            @Override
                            public void onCompletion(MediaPlayer mp) {
                                stopMediaInternal();
                                if (notifyEnd && webView != null) {
                                    webView.evaluateJavascript("window.onLX04AudioEnded && window.onLX04AudioEnded();", null);
                                }
                            }
                        });
                        mediaPlayer.setOnErrorListener(new MediaPlayer.OnErrorListener() {
                            @Override
                            public boolean onError(MediaPlayer mp, int what, int extra) {
                                Log.w(TAG, "MediaPlayer error " + what + "/" + extra);
                                stopMediaInternal();
                                if (notifyEnd && webView != null) {
                                    webView.evaluateJavascript("window.onLX04AudioEnded && window.onLX04AudioEnded();", null);
                                }
                                return true;
                            }
                        });
                        mediaPlayer.prepareAsync();
                        mediaPlayer.setOnPreparedListener(new MediaPlayer.OnPreparedListener() {
                            @Override
                            public void onPrepared(MediaPlayer mp) {
                                mp.start();
                            }
                        });
                    } catch (Exception e) {
                        Log.e(TAG, "playAudioUrl failed", e);
                        stopMediaInternal();
                    }
                }
            });
        }

        @JavascriptInterface
        public void playAudioUrl(final String url) {
            playAudioUrl(url, false);
        }

        @JavascriptInterface
        public void stopAudio() {
            if (!isTrustedWebOrigin(false)) return;
            mainHandler.post(new Runnable() {
                @Override
                public void run() {
                    stopMediaInternal();
                }
            });
        }

        @JavascriptInterface
        public void setServerUrl(final String rawUrl) {
            if (!showingSetup && ServerConfig.hasConfiguredServer(MainActivity.this)) {
                Log.w(TAG, "Blocked setServerUrl outside setup screen");
                return;
            }
            mainHandler.post(new Runnable() {
                @Override
                public void run() {
                    if (ServerConfig.saveServerUrl(MainActivity.this, rawUrl)) {
                        currentServerUrl = ServerConfig.getServerUrl(MainActivity.this);
                        showingSetup = false;
                        PanelBridgeService.reloadConfig(MainActivity.this);
                        if (webView != null) webView.loadUrl(currentServerUrl);
                    } else {
                        showSetupPage("地址格式无效或非局域网地址，请输入 http://192.168.x.x:PORT");
                    }
                }
            });
        }

        @JavascriptInterface
        public void syncMascotName(final String name) {
            if (!isTrustedWebOrigin(false)) return;
            if (name != null && !name.trim().isEmpty()) {
                ServerConfig.saveMascotName(MainActivity.this, name);
            }
        }

        @JavascriptInterface
        public void openSetup() {
            if (!isTrustedWebOrigin(true)) return;
            mainHandler.post(new Runnable() {
                @Override
                public void run() {
                    showSetupPage("");
                }
            });
        }

        @JavascriptInterface
        public void reload() {
            mainHandler.post(new Runnable() {
                @Override
                public void run() {
                    if (webView != null && !currentServerUrl.isEmpty()) {
                        showingSetup = false;
                        webView.loadUrl(currentServerUrl);
                    }
                }
            });
        }
    }
}
