package com.lx04.homelabpanel;

import android.content.Context;
import android.util.Log;

import java.io.BufferedReader;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStreamReader;
import java.net.URI;
import java.util.Locale;

/**
 * Cross-process file-backed server configuration shared safely between
 * MainActivity and PanelBridgeService (:bridge).
 *
 * Security: accepts only local/LAN/Tailscale hosts and writes atomically
 * with fsync + .bak backup so abrupt power loss cannot corrupt server.conf.
 */
public final class ServerConfig {
    private static final String TAG = "LX04Config";
    private static final String FILE_NAME = "server.conf";
    private static final String NAME_FILE = "mascot_name.conf";
    private static final String TOKEN_FILE = "voice_token.conf";

    private ServerConfig() {}

    public static boolean isAllowedLocalHost(String host) {
        if (host == null) return false;
        String h = host.trim().toLowerCase(Locale.US);
        if (h.isEmpty()) return false;
        if (h.equals("localhost") || h.endsWith(".local") || h.endsWith(".lan") || h.endsWith(".home.arpa")) {
            return true;
        }
        String[] parts = h.split("\\.");
        if (parts.length == 4) {
            try {
                int a = Integer.parseInt(parts[0]);
                int b = Integer.parseInt(parts[1]);
                int c = Integer.parseInt(parts[2]);
                int d = Integer.parseInt(parts[3]);
                if (a < 0 || a > 255 || b < 0 || b > 255 || c < 0 || c > 255 || d < 0 || d > 255) {
                    return false;
                }
                if (a == 10 || a == 127) return true;
                if (a == 192 && b == 168) return true;
                if (a == 172 && b >= 16 && b <= 31) return true;
                if (a == 100 && b >= 64 && b <= 127) return true; // Tailscale / CGNAT
                return false;
            } catch (NumberFormatException ignored) {
                return false;
            }
        }
        // Reject unknown public domain names / public IP literals
        return false;
    }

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
            String scheme = u.getScheme();
            String host = u.getHost();
            if (scheme == null || (!"http".equalsIgnoreCase(scheme) && !"https".equalsIgnoreCase(scheme))) {
                return "";
            }
            if (host == null || !isAllowedLocalHost(host)) {
                Log.w(TAG, "Rejected non-LAN server host: " + host);
                return "";
            }
            int port = u.getPort();
            String portPart = (port > 0) ? (":" + port) : "";
            return scheme.toLowerCase(Locale.US) + "://" + host + portPart + "/";
        } catch (Exception e) {
            return "";
        }
    }

    public static String originOf(String rawUrl) {
        String norm = normalizeUrl(rawUrl);
        return norm; // normalizeUrl already strips path/query/fragment and keeps trailing '/'
    }

    public static boolean isSameOrigin(String candidateUrl, String serverUrl) {
        if (candidateUrl == null || serverUrl == null || serverUrl.isEmpty()) return false;
        try {
            URI c = new URI(candidateUrl.trim());
            URI s = new URI(serverUrl.trim());
            if (c.getScheme() == null || s.getScheme() == null) return false;
            if (!c.getScheme().equalsIgnoreCase(s.getScheme())) return false;
            if (c.getHost() == null || s.getHost() == null) return false;
            if (!c.getHost().equalsIgnoreCase(s.getHost())) return false;
            int cp = c.getPort() > 0 ? c.getPort() : ("https".equalsIgnoreCase(c.getScheme()) ? 443 : 80);
            int sp = s.getPort() > 0 ? s.getPort() : ("https".equalsIgnoreCase(s.getScheme()) ? 443 : 80);
            return cp == sp;
        } catch (Exception e) {
            return false;
        }
    }

    public static boolean hasConfiguredServer(Context ctx) {
        String fromFile = readTextWithBackup(new File(ctx.getFilesDir(), FILE_NAME));
        return !normalizeUrl(fromFile).isEmpty();
    }

    public static String getServerUrl(Context ctx) {
        String fromFile = readTextWithBackup(new File(ctx.getFilesDir(), FILE_NAME));
        String norm = normalizeUrl(fromFile);
        if (!norm.isEmpty()) return norm;
        return normalizeUrl(BuildDefaults.DEFAULT_SERVER_URL);
    }

    public static boolean saveServerUrl(Context ctx, String rawUrl) {
        String norm = normalizeUrl(rawUrl);
        if (norm.isEmpty()) return false;
        return writeTextAtomic(new File(ctx.getFilesDir(), FILE_NAME), norm);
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
        String s = readTextWithBackup(new File(ctx.getFilesDir(), NAME_FILE));
        return (s != null && !s.trim().isEmpty()) ? s.trim() : "Muse";
    }

    public static void saveMascotName(Context ctx, String name) {
        if (name == null) return;
        String clean = name.trim();
        if (clean.isEmpty()) return;
        if (clean.length() > 16) clean = clean.substring(0, 16);
        writeTextAtomic(new File(ctx.getFilesDir(), NAME_FILE), clean);
    }

    private static String sanitizeToken(String raw) {
        if (raw == null) return "";
        String s = raw.replace("\r", "").replace("\n", "").trim();
        return s;
    }

    public static String getVoiceToken(Context ctx) {
        return sanitizeToken(readTextWithBackup(new File(ctx.getFilesDir(), TOKEN_FILE)));
    }

    public static boolean saveVoiceToken(Context ctx, String rawToken) {
        String clean = sanitizeToken(rawToken);
        File primary = new File(ctx.getFilesDir(), TOKEN_FILE);
        File bak = new File(ctx.getFilesDir(), TOKEN_FILE + ".bak");
        if (clean.isEmpty()) {
            boolean ok = true;
            if (primary.exists()) ok = primary.delete() && ok;
            if (bak.exists()) bak.delete();
            return ok;
        }
        return writeTextAtomic(primary, clean);
    }

    private static String readTextWithBackup(File f) {
        String primary = readText(f);
        if (!primary.isEmpty()) return primary;
        File bak = new File(f.getParentFile(), f.getName() + ".bak");
        return readText(bak);
    }

    private static String readText(File f) {
        if (!f.exists() || f.length() == 0) return "";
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

    private static boolean writeTextAtomic(File f, String content) {
        File parent = f.getParentFile();
        File tmp = new File(parent, f.getName() + ".tmp");
        File bak = new File(parent, f.getName() + ".bak");
        FileOutputStream fos = null;
        try {
            byte[] bytes = content.getBytes("UTF-8");
            if (f.exists() && f.length() > 0) {
                copyFile(f, bak);
            }
            fos = new FileOutputStream(tmp, false);
            fos.write(bytes);
            fos.flush();
            fos.getFD().sync();
            fos.close();
            fos = null;
            if (tmp.renameTo(f)) {
                return true;
            }
            // Do not truncate existing primary file on failed rename; fail safely
            Log.w(TAG, "renameTo failed for " + f.getName() + "; keeping previous file");
            tmp.delete();
            return false;
        } catch (Exception e) {
            Log.w(TAG, "write failed " + f.getName() + ": " + e.getMessage());
            tmp.delete();
            return false;
        } finally {
            if (fos != null) {
                try { fos.close(); } catch (Exception ignored) {}
            }
        }
    }

    private static void copyFile(File src, File dst) {
        FileInputStream in = null;
        FileOutputStream out = null;
        try {
            in = new FileInputStream(src);
            out = new FileOutputStream(dst, false);
            byte[] buf = new byte[1024];
            int n;
            while ((n = in.read(buf)) > 0) {
                out.write(buf, 0, n);
            }
            out.flush();
            out.getFD().sync();
        } catch (Exception ignored) {
        } finally {
            if (in != null) try { in.close(); } catch (Exception ignored) {}
            if (out != null) try { out.close(); } catch (Exception ignored) {}
        }
    }
}
