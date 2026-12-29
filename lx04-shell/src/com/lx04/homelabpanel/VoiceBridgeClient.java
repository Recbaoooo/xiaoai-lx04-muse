package com.lx04.homelabpanel;

import android.content.Context;
import android.media.AudioFormat;
import android.media.AudioManager;
import android.media.AudioRecord;
import android.media.AudioTrack;
import android.media.MediaRecorder;
import android.os.Build;
import android.util.Base64;
import android.util.Log;

import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.EOFException;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.security.SecureRandom;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * Streams 16 kHz mono PCM16LE (averaged ch0+ch1 from 3-ch VOICE_RECOGNITION)
 * to Homelab server /ws/voice and plays back 24 kHz mono PCM16LE Muse replies.
 * Keeps MiVpmService completely undisturbed so native XiaoAi stays 100% intact.
 */
public final class VoiceBridgeClient {
    private static final String TAG = "LX04Voice";

    private static final int CAPTURE_RATE = 16000;
    private static final int CAPTURE_CHANNELS = 3;
    private static final int CAPTURE_FRAMES = 640; // 40 ms
    private static final int CAPTURE_BYTES = CAPTURE_FRAMES * CAPTURE_CHANNELS * 2; // 3840 B
    private static final int MONO_BYTES = CAPTURE_FRAMES * 2; // 1280 B

    private static final int PLAY_RATE = 24000;

    private static final byte MSG_MIC_PCM_16K = 0x01;
    private static final byte MSG_PLAY_PCM_24K = 0x02;
    private static final byte MSG_FLUSH = 0x03;
    private static final byte MSG_END_PLAYBACK = 0x04;
    private static final byte MSG_CHIME = 0x05;

    private final Context context;
    private final String host;
    private final int port;
    private final String path;
    private final String authToken;
    private final Runnable onWakeChime;
    private final AudioManager audioManager;
    private final SecureRandom rng = new SecureRandom();
    private final Object sendLock = new Object();
    private final Object trackLock = new Object();

    private final AtomicBoolean running = new AtomicBoolean(false);
    private final AtomicInteger playGen = new AtomicInteger(0);

    private Thread supervisorThread;
    private volatile Socket currentSocket;
    private volatile OutputStream currentOut;
    private AudioTrack audioTrack;
    private boolean trackPlaying = false;
    private boolean hasFocus = false;
    private long writtenFrames = 0;
    private final byte[] chimePcm;

    private final AudioManager.OnAudioFocusChangeListener focusListener =
        new AudioManager.OnAudioFocusChangeListener() {
            @Override
            public void onAudioFocusChange(int focusChange) {
                if (focusChange == AudioManager.AUDIOFOCUS_LOSS
                    || focusChange == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT) {
                    flushPlayback(false);
                }
            }
        };

    public VoiceBridgeClient(Context context, String host, int port, String path) {
        this(context, host, port, path, null);
    }

    public VoiceBridgeClient(Context context, String host, int port, String path, Runnable onWakeChime) {
        this(context, host, port, path, "", onWakeChime);
    }

    public VoiceBridgeClient(Context context, String host, int port, String path, String authToken, Runnable onWakeChime) {
        this.context = context.getApplicationContext();
        this.host = host;
        this.port = port;
        this.path = path;
        this.authToken = (authToken == null) ? "" : authToken.replace("\r", "").replace("\n", "").trim();
        this.onWakeChime = onWakeChime;
        this.audioManager = (AudioManager) this.context.getSystemService(Context.AUDIO_SERVICE);
        this.chimePcm = buildChimePcm24k();
    }

    public void start() {
        if (!running.compareAndSet(false, true)) return;
        supervisorThread = new Thread(new Runnable() {
            @Override
            public void run() {
                supervisorLoop();
            }
        }, "LX04VoiceSupervisor");
        supervisorThread.setDaemon(true);
        supervisorThread.start();
    }

    public void stop() {
        running.set(false);
        closeSocket();
        if (supervisorThread != null) {
            supervisorThread.interrupt();
            supervisorThread = null;
        }
        releaseAudioTrack();
    }

    private void closeSocket() {
        Socket s = currentSocket;
        currentSocket = null;
        currentOut = null;
        if (s != null) {
            try { s.close(); } catch (Exception ignored) {}
        }
    }

    private void supervisorLoop() {
        int backoffMs = 1000;
        while (running.get()) {
            long startTs = System.currentTimeMillis();
            try {
                runOneSession();
            } catch (Exception e) {
                Log.w(TAG, "Voice bridge session error: " + e.getClass().getSimpleName() + ": " + e.getMessage());
            } finally {
                closeSocket();
                flushPlayback(true);
            }
            if (!running.get()) break;
            if (System.currentTimeMillis() - startTs > 15000) {
                backoffMs = 1000;
            } else {
                backoffMs = Math.min(5000, backoffMs + 1000);
            }
            try {
                Thread.sleep(backoffMs);
            } catch (InterruptedException ignored) {
                break;
            }
        }
    }

    private void runOneSession() throws Exception {
        Socket socket = new Socket();
        socket.setTcpNoDelay(true);
        socket.setSoTimeout(65000);
        socket.connect(new InetSocketAddress(host, port), 5000);
        currentSocket = socket;

        InputStream rawIn = new BufferedInputStream(socket.getInputStream(), 8192);
        OutputStream out = socket.getOutputStream();
        currentOut = out;

        // Minimal RFC 6455 WebSocket client handshake
        byte[] keyBytes = new byte[16];
        rng.nextBytes(keyBytes);
        String wsKey = Base64.encodeToString(keyBytes, Base64.NO_WRAP);
        String tokenHeader = authToken.isEmpty() ? "" : ("X-LX04-Token: " + authToken + "\r\n");
        String req =
            "GET " + path + " HTTP/1.1\r\n" +
            "Host: " + host + ":" + port + "\r\n" +
            "Upgrade: websocket\r\n" +
            "Connection: Upgrade\r\n" +
            "Sec-WebSocket-Key: " + wsKey + "\r\n" +
            "Sec-WebSocket-Version: 13\r\n" +
            tokenHeader + "\r\n";
        synchronized (sendLock) {
            out.write(req.getBytes("US-ASCII"));
            out.flush();
        }

        String statusLine = readAsciiLine(rawIn);
        if (statusLine == null || !statusLine.contains("101")) {
            throw new IOException("WS handshake failed: " + statusLine);
        }
        String line;
        while ((line = readAsciiLine(rawIn)) != null && line.length() > 0) {
            // Drain headers
        }
        Log.i(TAG, "WebSocket connected to ws://" + host + ":" + port + path + (authToken.isEmpty() ? "" : " (token auth)"));

        // Start capture thread bound to this socket
        final AtomicBoolean sessionAlive = new AtomicBoolean(true);
        Thread capThread = new Thread(new Runnable() {
            @Override
            public void run() {
                captureLoop(sessionAlive);
            }
        }, "LX04MicCapture");
        capThread.setDaemon(true);
        capThread.start();

        try {
            readerLoop(rawIn, sessionAlive);
        } finally {
            sessionAlive.set(false);
            closeSocket();
            try { capThread.join(1000); } catch (InterruptedException ignored) {}
        }
    }

    private AudioRecord openAudioRecord3Ch() {
        int bufSize = 15360;
        // Try channelIndexMask(0x07) first (exact 3 channels: ch0, ch1, ch2)
        if (Build.VERSION.SDK_INT >= 23) {
            try {
                AudioFormat fmt = new AudioFormat.Builder()
                    .setSampleRate(CAPTURE_RATE)
                    .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                    .setChannelIndexMask(0x07)
                    .build();
                AudioRecord rec = new AudioRecord.Builder()
                    .setAudioSource(MediaRecorder.AudioSource.VOICE_RECOGNITION)
                    .setAudioFormat(fmt)
                    .setBufferSizeInBytes(bufSize)
                    .build();
                if (rec.getState() == AudioRecord.STATE_INITIALIZED) {
                    Log.i(TAG, "AudioRecord initialized with channelIndexMask=0x07 (chCount=" + rec.getChannelCount() + ")");
                    return rec;
                }
                rec.release();
                Log.w(TAG, "AudioRecord channelIndexMask=0x07 failed to initialize");
            } catch (Throwable t) {
                Log.w(TAG, "AudioRecord channelIndexMask=0x07 error: " + t.getMessage());
            }

            // Fallback: channelMask 0x0001000c (matches MiVpmService)
            try {
                AudioFormat fmt = new AudioFormat.Builder()
                    .setSampleRate(CAPTURE_RATE)
                    .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                    .setChannelMask(0x0001000c)
                    .build();
                AudioRecord rec = new AudioRecord.Builder()
                    .setAudioSource(MediaRecorder.AudioSource.VOICE_RECOGNITION)
                    .setAudioFormat(fmt)
                    .setBufferSizeInBytes(bufSize)
                    .build();
                if (rec.getState() == AudioRecord.STATE_INITIALIZED) {
                    Log.i(TAG, "AudioRecord initialized with channelMask=0x0001000c (chCount=" + rec.getChannelCount() + ")");
                    return rec;
                }
                rec.release();
                Log.w(TAG, "AudioRecord channelMask=0x0001000c failed to initialize");
            } catch (Throwable t) {
                Log.w(TAG, "AudioRecord channelMask=0x0001000c error: " + t.getMessage());
            }
        }
        return null;
    }

    private void captureLoop(AtomicBoolean sessionAlive) {
        AudioRecord rec = openAudioRecord3Ch();
        if (rec == null) {
            Log.e(TAG, "Failed to initialize 3-ch AudioRecord");
            sessionAlive.set(false);
            closeSocket();
            return;
        }
        byte[] raw = new byte[CAPTURE_BYTES];
        byte[] frame = new byte[1 + MONO_BYTES];
        frame[0] = MSG_MIC_PCM_16K;

        long rmsFrames = 0;
        double sumSq0 = 0, sumSq1 = 0, sumSq2 = 0;
        boolean loggedRms = false;
        boolean useCh1 = false;
        long lastPingMs = System.currentTimeMillis();
        byte[] emptyPing = new byte[0];

        try {
            rec.startRecording();
            if (rec.getRecordingState() != AudioRecord.RECORDSTATE_RECORDING) {
                Log.e(TAG, "AudioRecord failed to start recording");
                return;
            }
            Log.i(TAG, "AudioRecord capture started");
            while (running.get() && sessionAlive.get()) {
                int offset = 0;
                while (offset < CAPTURE_BYTES && running.get() && sessionAlive.get()) {
                    int n = rec.read(raw, offset, CAPTURE_BYTES - offset);
                    if (n <= 0) {
                        Log.w(TAG, "AudioRecord read returned " + n);
                        return;
                    }
                    offset += n;
                }
                if (offset < CAPTURE_BYTES) break;

                // Select stronger mic channel with hysteresis to avoid dual-mic comb filtering (phase cancellation).
                double frameSq0 = 0;
                double frameSq1 = 0;
                for (int i = 0; i < CAPTURE_BYTES; i += 6) {
                    short s0 = (short) ((raw[i] & 0xFF) | (raw[i + 1] << 8));
                    short s1 = (short) ((raw[i + 2] & 0xFF) | (raw[i + 3] << 8));
                    frameSq0 += (double) s0 * s0;
                    frameSq1 += (double) s1 * s1;
                    if (!loggedRms) {
                        short s2 = (short) ((raw[i + 4] & 0xFF) | (raw[i + 5] << 8));
                        sumSq0 += (double) s0 * s0;
                        sumSq1 += (double) s1 * s1;
                        sumSq2 += (double) s2 * s2;
                    }
                }
                if (!useCh1 && frameSq1 > frameSq0 * 1.25) {
                    useCh1 = true;
                } else if (useCh1 && frameSq0 > frameSq1 * 1.25) {
                    useCh1 = false;
                }
                int chOffset = useCh1 ? 2 : 0;
                int outIdx = 1;
                for (int i = 0; i < CAPTURE_BYTES; i += 6) {
                    frame[outIdx++] = raw[i + chOffset];
                    frame[outIdx++] = raw[i + chOffset + 1];
                }

                if (!loggedRms) {
                    rmsFrames += CAPTURE_FRAMES;
                    if (rmsFrames >= CAPTURE_RATE * 2L) {
                        double r0 = Math.sqrt(sumSq0 / rmsFrames);
                        double r1 = Math.sqrt(sumSq1 / rmsFrames);
                        double r2 = Math.sqrt(sumSq2 / rmsFrames);
                        Log.i(TAG, String.format("Initial 2s mic RMS: ch0=%.2f ch1=%.2f ch2=%.2f", r0, r1, r2));
                        loggedRms = true;
                    }
                }

                sendWsFrame(0x82, frame, 0, frame.length);
                long nowMs = System.currentTimeMillis();
                if (nowMs - lastPingMs >= 15000L) {
                    lastPingMs = nowMs;
                    sendWsFrame(0x89, emptyPing, 0, 0);
                }
            }
        } catch (Exception e) {
            if (running.get() && sessionAlive.get()) {
                Log.w(TAG, "Capture loop stopped: " + e.getMessage());
            }
        } finally {
            sessionAlive.set(false);
            closeSocket();
            try { rec.stop(); } catch (Exception ignored) {}
            try { rec.release(); } catch (Exception ignored) {}
            Log.i(TAG, "AudioRecord released");
        }
    }

    private void readerLoop(InputStream in, AtomicBoolean sessionAlive) throws IOException {
        ByteArrayOutputStream fragBuf = null;
        int fragOpcode = 0;

        while (running.get() && sessionAlive.get()) {
            int b0 = in.read();
            if (b0 < 0) break;
            int b1 = in.read();
            if (b1 < 0) break;

            boolean fin = (b0 & 0x80) != 0;
            int opcode = b0 & 0x0F;
            boolean masked = (b1 & 0x80) != 0;
            long len = b1 & 0x7F;
            if (len == 126) {
                int hi = readByte(in);
                int lo = readByte(in);
                len = ((hi << 8) | lo) & 0xFFFFL;
            } else if (len == 127) {
                len = 0;
                for (int i = 0; i < 8; i++) {
                    len = (len << 8) | readByte(in);
                }
            }
            if (len < 0 || len > 512 * 1024) {
                throw new IOException("WS payload too large: " + len);
            }
            byte[] mask = null;
            if (masked) {
                mask = new byte[4];
                readFully(in, mask, 0, 4);
            }
            byte[] payload = new byte[(int) len];
            if (len > 0) {
                readFully(in, payload, 0, (int) len);
                if (mask != null) {
                    for (int i = 0; i < payload.length; i++) {
                        payload[i] ^= mask[i & 3];
                    }
                }
            }

            if (opcode == 0x08) {
                // Close
                break;
            } else if (opcode == 0x09) {
                // Ping -> Pong
                sendWsFrame(0x8A, payload, 0, payload.length);
            } else if (opcode == 0x0A) {
                // Pong
            } else if (opcode == 0x02) {
                if (fin) {
                    handleBinaryMessage(payload);
                } else {
                    fragOpcode = opcode;
                    fragBuf = new ByteArrayOutputStream();
                    fragBuf.write(payload);
                }
            } else if (opcode == 0x00 && fragBuf != null) {
                fragBuf.write(payload);
                if (fin) {
                    if (fragOpcode == 0x02) {
                        handleBinaryMessage(fragBuf.toByteArray());
                    }
                    fragBuf = null;
                    fragOpcode = 0;
                }
            }
        }
    }

    private void handleBinaryMessage(byte[] data) {
        if (data == null || data.length < 1) return;
        byte type = data[0];
        if (type == MSG_PLAY_PCM_24K) {
            if (data.length > 1) {
                playPcmChunk(data, 1, data.length - 1);
            }
        } else if (type == MSG_FLUSH) {
            flushPlayback(true);
        } else if (type == MSG_END_PLAYBACK) {
            scheduleDrainAndAbandon();
        } else if (type == MSG_CHIME) {
            playPcmChunk(chimePcm, 0, chimePcm.length);
            if (onWakeChime != null) {
                try { onWakeChime.run(); } catch (Throwable ignored) {}
            }
        }
    }

    private AudioTrack ensureTrackLocked() {
        if (audioTrack == null) {
            int minBuf = AudioTrack.getMinBufferSize(
                PLAY_RATE, AudioFormat.CHANNEL_OUT_MONO, AudioFormat.ENCODING_PCM_16BIT);
            int bufSize = Math.max(minBuf, 9600);
            audioTrack = new AudioTrack(
                AudioManager.STREAM_MUSIC,
                PLAY_RATE,
                AudioFormat.CHANNEL_OUT_MONO,
                AudioFormat.ENCODING_PCM_16BIT,
                bufSize,
                AudioTrack.MODE_STREAM
            );
            trackPlaying = false;
            writtenFrames = 0;
        }
        return audioTrack;
    }

    private void ensureFocusLocked() {
        if (!hasFocus && audioManager != null) {
            int res = audioManager.requestAudioFocus(
                focusListener,
                AudioManager.STREAM_MUSIC,
                AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_EXCLUSIVE
            );
            hasFocus = (res == AudioManager.AUDIOFOCUS_REQUEST_GRANTED);
        }
    }

    private void abandonFocusLocked() {
        if (hasFocus && audioManager != null) {
            try { audioManager.abandonAudioFocus(focusListener); } catch (Exception ignored) {}
            hasFocus = false;
        }
    }

    private void playPcmChunk(byte[] buf, int offset, int len) {
        playGen.incrementAndGet();
        synchronized (trackLock) {
            try {
                AudioTrack t = ensureTrackLocked();
                ensureFocusLocked();
                if (!trackPlaying) {
                    t.play();
                    trackPlaying = true;
                }
                int written = t.write(buf, offset, len);
                if (written > 0) {
                    writtenFrames += (written / 2);
                }
            } catch (Exception e) {
                Log.w(TAG, "AudioTrack write error: " + e.getMessage());
            }
        }
    }

    private void flushPlayback(boolean abandon) {
        playGen.incrementAndGet();
        synchronized (trackLock) {
            if (audioTrack != null) {
                try { audioTrack.pause(); } catch (Exception ignored) {}
                try { audioTrack.flush(); } catch (Exception ignored) {}
                trackPlaying = false;
                writtenFrames = 0;
            }
            if (abandon) {
                abandonFocusLocked();
            }
        }
    }

    private void scheduleDrainAndAbandon() {
        final int gen = playGen.incrementAndGet();
        Thread t = new Thread(new Runnable() {
            @Override
            public void run() {
                long deadline = System.currentTimeMillis() + 1800L;
                while (running.get() && playGen.get() == gen && System.currentTimeMillis() < deadline) {
                    boolean done = false;
                    synchronized (trackLock) {
                        if (audioTrack == null || !trackPlaying) {
                            done = true;
                        } else {
                            long head = audioTrack.getPlaybackHeadPosition() & 0xFFFFFFFFL;
                            if (head >= writtenFrames) {
                                done = true;
                            }
                        }
                    }
                    if (done) break;
                    try { Thread.sleep(40); } catch (InterruptedException ignored) { break; }
                }
                synchronized (trackLock) {
                    if (playGen.get() != gen) return;
                    if (audioTrack != null && trackPlaying) {
                        try { audioTrack.stop(); } catch (Exception ignored) {}
                        try { audioTrack.flush(); } catch (Exception ignored) {}
                        trackPlaying = false;
                        writtenFrames = 0;
                    }
                    abandonFocusLocked();
                }
            }
        }, "LX04AudioDrain");
        t.setDaemon(true);
        t.start();
    }

    private void releaseAudioTrack() {
        synchronized (trackLock) {
            if (audioTrack != null) {
                try { audioTrack.stop(); } catch (Exception ignored) {}
                try { audioTrack.release(); } catch (Exception ignored) {}
                audioTrack = null;
                trackPlaying = false;
                writtenFrames = 0;
            }
            abandonFocusLocked();
        }
    }

    private void sendWsFrame(int firstByte, byte[] data, int offset, int len) throws IOException {
        OutputStream out = currentOut;
        if (out == null) throw new IOException("socket closed");
        byte[] mask = new byte[4];
        rng.nextBytes(mask);

        synchronized (sendLock) {
            out.write(firstByte);
            if (len < 126) {
                out.write(0x80 | len);
            } else if (len < 65536) {
                out.write(0x80 | 126);
                out.write((len >> 8) & 0xFF);
                out.write(len & 0xFF);
            } else {
                throw new IOException("frame too large: " + len);
            }
            out.write(mask);
            byte[] masked = new byte[len];
            for (int i = 0; i < len; i++) {
                masked[i] = (byte) (data[offset + i] ^ mask[i & 3]);
            }
            out.write(masked);
            out.flush();
        }
    }

    private static int readByte(InputStream in) throws IOException {
        int b = in.read();
        if (b < 0) throw new EOFException("EOF");
        return b;
    }

    private static void readFully(InputStream in, byte[] buf, int off, int len) throws IOException {
        int got = 0;
        while (got < len) {
            int n = in.read(buf, off + got, len - got);
            if (n < 0) throw new EOFException("EOF");
            got += n;
        }
    }

    private static String readAsciiLine(InputStream in) throws IOException {
        ByteArrayOutputStream bos = new ByteArrayOutputStream();
        int prev = -1;
        while (true) {
            int b = in.read();
            if (b < 0) return bos.size() == 0 ? null : bos.toString("US-ASCII");
            if (b == '\n') {
                byte[] arr = bos.toByteArray();
                int end = (arr.length > 0 && arr[arr.length - 1] == '\r') ? arr.length - 1 : arr.length;
                return new String(arr, 0, end, "US-ASCII");
            }
            if (bos.size() > 4096) throw new IOException("header line too long");
            bos.write(b);
            prev = b;
        }
    }

    private static byte[] buildChimePcm24k() {
        // Two-tone gentle chime: 660 Hz (85 ms) + 15 ms gap + 880 Hz (95 ms)
        int n1 = (int) (PLAY_RATE * 0.085);
        int gap = (int) (PLAY_RATE * 0.015);
        int n2 = (int) (PLAY_RATE * 0.095);
        int total = n1 + gap + n2;
        byte[] pcm = new byte[total * 2];
        int idx = 0;
        for (int i = 0; i < n1; i++) {
            double env = 0.5 * (1.0 - Math.cos(2.0 * Math.PI * i / (n1 - 1)));
            short s = (short) (Math.sin(2.0 * Math.PI * 660.0 * i / PLAY_RATE) * env * 17500.0);
            pcm[idx++] = (byte) (s & 0xFF);
            pcm[idx++] = (byte) ((s >> 8) & 0xFF);
        }
        idx += gap * 2;
        for (int i = 0; i < n2; i++) {
            double env = 0.5 * (1.0 - Math.cos(2.0 * Math.PI * i / (n2 - 1)));
            short s = (short) (Math.sin(2.0 * Math.PI * 880.0 * i / PLAY_RATE) * env * 19500.0);
            pcm[idx++] = (byte) (s & 0xFF);
            pcm[idx++] = (byte) ((s >> 8) & 0xFF);
        }
        return pcm;
    }
}
