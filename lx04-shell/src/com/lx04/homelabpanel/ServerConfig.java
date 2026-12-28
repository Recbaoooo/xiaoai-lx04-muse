package com.lx04.homelabpanel;

import android.content.Context;
import android.util.Log;

import java.io.BufferedReader;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStreamReader;
import java.net.URI;

/**
 * Cross-process file-backed server configuration shared safely between
 * MainActivity and PanelBridgeService (:bridge).
 */
public final class ServerConfig {
    private static final String TAG = "LX04Config";
    private static final String FILE_NAME = "server.conf";
    private static final String NAME_FILE = "mascot_name.conf";

    private ServerConfig() {}

    public static String normalizeUrl(String raw) {
        if (raw == null) return "";
        String s = raw.trim();
        if (s.isEmpty()) return "";
        if (!s.startsWith("http://") && !s.startsWith("https://")) {
            s = "http://" + s;
        }
        while (s.endsWith("/")) {
            s = s.substring(0, s.length() - 1);
        }
        try {
            URI u = new URI(s);
            if (u.getHost() == null || u.getHost().isEmpty()) {
                return "";
            }
            return s + "/";
        } catch (Exception e) {
            return "";
        }
    }

    public static String getServerUrl(Context ctx) {
        String fromFile = readText(new File(ctx.getFilesDir(), FILE_NAME));
        String norm = normalizeUrl(fromFile);
        if (!norm.isEmpty()) return norm;
        return normalizeUrl(BuildDefaults.DEFAULT_SERVER_URL);
    }

    public static boolean saveServerUrl(Context ctx, String rawUrl) {
        String norm = normalizeUrl(rawUrl);
        if (norm.isEmpty()) return false;
        return writeText(new File(ctx.getFilesDir(), FILE_NAME), norm);
    }

    public static String getHost(String url) {
        try {
            URI u = new URI(url);
            return u.getHost() != null ? u.getHost() : "";
        } catch (Exception e) {
            return "";
        }
    }

    public static int getPort(String url) {
        try {
            URI u = new URI(url);
            if (u.getPort() > 0) return u.getPort();
            return "https".equalsIgnoreCase(u.getScheme()) ? 443 : 80;
        } catch (Exception e) {
            return 8088;
        }
    }

    public static String getMascotName(Context ctx) {
        String s = readText(new File(ctx.getFilesDir(), NAME_FILE));
        return (s != null && !s.trim().isEmpty()) ? s.trim() : "Muse";
    }

    public static void saveMascotName(Context ctx, String name) {
        if (name == null) return;
        String clean = name.trim();
        if (clean.isEmpty()) return;
        if (clean.length() > 16) clean = clean.substring(0, 16);
        writeText(new File(ctx.getFilesDir(), NAME_FILE), clean);
    }

    private static String readText(File f) {
        if (!f.exists()) return "";
        BufferedReader br = null;
        try {
            br = new BufferedReader(new InputStreamReader(new FileInputStream(f), "UTF-8"));
            String line = br.readLine();
            return line != null ? line.trim() : "";
        } catch (Exception e) {
            Log.w(TAG, "read failed " + f.getName() + ": " + e.getMessage());
            return "";
        } finally {
            if (br != null) {
                try { br.close(); } catch (Exception ignored) {}
            }
        }
    }

    private static boolean writeText(File f, String content) {
        File tmp = new File(f.getParentFile(), f.getName() + ".tmp");
        FileOutputStream fos = null;
        try {
            fos = new FileOutputStream(tmp, false);
            fos.write(content.getBytes("UTF-8"));
            fos.flush();
            fos.close();
            fos = null;
            if (!tmp.renameTo(f)) {
                fos = new FileOutputStream(f, false);
                fos.write(content.getBytes("UTF-8"));
                fos.flush();
            }
            return true;
        } catch (Exception e) {
            Log.w(TAG, "write failed " + f.getName() + ": " + e.getMessage());
            return false;
        } finally {
            if (fos != null) {
                try { fos.close(); } catch (Exception ignored) {}
            }
        }
    }
}
