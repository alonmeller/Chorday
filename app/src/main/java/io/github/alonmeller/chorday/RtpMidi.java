package io.github.alonmeller.chorday;

import java.io.IOException;
import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.InetAddress;
import java.net.SocketException;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Random;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Network MIDI (RTP-MIDI with Apple's session protocol), the kind macOS "Audio MIDI Setup"
 * and rtpMIDI on Windows speak. The phone waits to be invited: the computer finds it by
 * Bonjour and connects. Notes go out; the computer's MIDI clock comes in.
 *
 * Plain Java on purpose (no Android classes), so it can be tested on a desk.
 */
public final class RtpMidi {

    public interface Listener {
        /** Names of the computers currently connected. */
        void onPeers(String[] names);

        /** kind: "start", "continue" or "stop". */
        void onTransport(String kind, long atMillis);

        /** One per quarter note of incoming MIDI clock. beat counts from the last start. */
        void onBeat(int beat, double bpm, long atMillis);
    }

    private static final int SIGNATURE = 0xFFFF;
    private static final int CMD_INVITE = 0x494E; // IN
    private static final int CMD_ACCEPT = 0x4F4B; // OK
    private static final int CMD_END = 0x4259; // BY
    private static final int CMD_SYNC = 0x434B; // CK
    private static final int CMD_FEEDBACK = 0x5253; // RS
    private static final long PEER_TIMEOUT_MS = 75_000;

    private static final class Peer {
        int ssrc;
        String name = "computer";
        InetAddress address;
        int controlPort;
        int dataPort = -1;
        long lastSeen;
        int lastSeqIn = -1;
        boolean feedbackDue;
    }

    private final String name;
    private final Listener listener;
    private final int ssrc = new Random().nextInt();
    private final Map<Integer, Peer> peers = new ConcurrentHashMap<>();
    private final long epochNanos = System.nanoTime();
    private DatagramSocket control;
    private DatagramSocket data;
    private volatile boolean running;
    private int sequence = new Random().nextInt(0x10000);
    private int port;

    // incoming clock
    private int ticks = -1;
    private long beatNanos;
    private boolean started;

    public RtpMidi(String name, Listener listener) {
        this.name = name;
        this.listener = listener;
    }

    /** Opens the two UDP ports (control = port, data = port + 1). Returns the control port. */
    public synchronized int start(int preferredPort) throws IOException {
        if (running) return port;
        IOException last = null;
        for (int p = preferredPort; p < preferredPort + 20; p += 2) {
            DatagramSocket c = null;
            try {
                c = new DatagramSocket(p);
                DatagramSocket d = new DatagramSocket(p + 1);
                control = c;
                data = d;
                port = p;
                last = null;
                break;
            } catch (IOException e) {
                if (c != null) c.close();
                last = e;
            }
        }
        if (last != null) throw last;
        running = true;
        spawn("chorday-midi-control", () -> receiveLoop(control, true));
        spawn("chorday-midi-data", () -> receiveLoop(data, false));
        spawn("chorday-midi-housekeeping", this::housekeeping);
        return port;
    }

    public synchronized void stop() {
        if (!running) return;
        running = false;
        for (Peer p : peers.values()) sendEnd(p);
        peers.clear();
        control.close();
        data.close();
        notifyPeers();
    }

    public boolean isRunning() {
        return running;
    }

    public int getPort() {
        return port;
    }

    private void spawn(String threadName, Runnable r) {
        Thread t = new Thread(r, threadName);
        t.setDaemon(true);
        t.start();
    }

    private long now100us() {
        return (System.nanoTime() - epochNanos) / 100_000L;
    }

    // ---- sending notes ------------------------------------------------------------

    /** Sends complete MIDI messages (each 2 or 3 bytes, back to back) as one packet. */
    public void send(byte[] midi) {
        if (!running || midi.length == 0) return;
        List<byte[]> messages = split(midi);
        if (messages.isEmpty()) return;
        int listLen = 0;
        for (byte[] m : messages) listLen += m.length;
        listLen += messages.size() - 1; // a zero delta time before every message but the first
        if (listLen > 0x0FFF) return;
        boolean big = listLen > 15;
        byte[] out = new byte[12 + (big ? 2 : 1) + listLen];
        long ts = now100us();
        int seq;
        synchronized (this) {
            sequence = (sequence + 1) & 0xFFFF;
            seq = sequence;
        }
        out[0] = (byte) 0x80;
        out[1] = (byte) 0x61;
        out[2] = (byte) (seq >> 8);
        out[3] = (byte) seq;
        putInt(out, 4, (int) ts);
        putInt(out, 8, ssrc);
        int pos = 12;
        if (big) {
            out[pos++] = (byte) (0x80 | (listLen >> 8));
            out[pos++] = (byte) listLen;
        } else {
            out[pos++] = (byte) listLen;
        }
        boolean first = true;
        for (byte[] m : messages) {
            if (!first) out[pos++] = 0;
            first = false;
            System.arraycopy(m, 0, out, pos, m.length);
            pos += m.length;
        }
        for (Peer p : peers.values()) {
            if (p.dataPort > 0) sendTo(data, out, out.length, p.address, p.dataPort);
        }
    }

    private static List<byte[]> split(byte[] midi) {
        List<byte[]> out = new ArrayList<>();
        int i = 0;
        while (i < midi.length) {
            int status = midi[i] & 0xFF;
            if (status < 0x80) {
                i++;
                continue;
            }
            int len = 1 + dataLength(status);
            if (i + len > midi.length) break;
            byte[] m = new byte[len];
            System.arraycopy(midi, i, m, 0, len);
            out.add(m);
            i += len;
        }
        return out;
    }

    private static int dataLength(int status) {
        if (status >= 0xF8) return 0;
        switch (status & 0xF0) {
            case 0xC0:
            case 0xD0:
                return 1;
            case 0xF0:
                if (status == 0xF2) return 2;
                if (status == 0xF1 || status == 0xF3) return 1;
                return 0;
            default:
                return 2;
        }
    }

    // ---- receiving ----------------------------------------------------------------

    private void receiveLoop(DatagramSocket socket, boolean isControl) {
        byte[] buf = new byte[2048];
        while (running) {
            DatagramPacket packet = new DatagramPacket(buf, buf.length);
            try {
                socket.receive(packet);
            } catch (SocketException e) {
                return; // closed
            } catch (IOException e) {
                continue;
            }
            try {
                handle(socket, isControl, packet);
            } catch (RuntimeException e) {
                // a malformed packet must never take the session down
            }
        }
    }

    private void handle(DatagramSocket socket, boolean isControl, DatagramPacket packet) {
        byte[] b = packet.getData();
        int len = packet.getLength();
        if (len < 4) return;
        if (getShort(b, 0) == SIGNATURE) {
            int cmd = getShort(b, 2);
            if (cmd == CMD_INVITE && len >= 16) {
                int token = getInt(b, 8);
                int remote = getInt(b, 12);
                Peer p = peers.get(remote);
                boolean fresh = p == null;
                if (fresh) {
                    p = new Peer();
                    p.ssrc = remote;
                    peers.put(remote, p);
                }
                p.address = packet.getAddress();
                p.lastSeen = System.currentTimeMillis();
                if (len > 16) {
                    int end = 16;
                    while (end < len && b[end] != 0) end++;
                    p.name = new String(b, 16, end - 16, StandardCharsets.UTF_8);
                }
                boolean connectedBefore = p.dataPort > 0;
                if (isControl) p.controlPort = packet.getPort();
                else p.dataPort = packet.getPort();
                byte[] nameBytes = name.getBytes(StandardCharsets.UTF_8);
                byte[] out = new byte[16 + nameBytes.length + 1];
                putShort(out, 0, SIGNATURE);
                putShort(out, 2, CMD_ACCEPT);
                putInt(out, 4, 2);
                putInt(out, 8, token);
                putInt(out, 12, ssrc);
                System.arraycopy(nameBytes, 0, out, 16, nameBytes.length);
                sendTo(socket, out, out.length, packet.getAddress(), packet.getPort());
                if (!connectedBefore && p.dataPort > 0) notifyPeers();
            } else if (cmd == CMD_END && len >= 16) {
                if (peers.remove(getInt(b, 12)) != null) notifyPeers();
            } else if (cmd == CMD_SYNC && len >= 36) {
                int remote = getInt(b, 4);
                Peer p = peers.get(remote);
                if (p != null) p.lastSeen = System.currentTimeMillis();
                int count = b[8] & 0xFF;
                if (count == 0) {
                    byte[] out = new byte[36];
                    putShort(out, 0, SIGNATURE);
                    putShort(out, 2, CMD_SYNC);
                    putInt(out, 4, ssrc);
                    out[8] = 1;
                    System.arraycopy(b, 12, out, 12, 8);
                    putLong(out, 20, now100us());
                    sendTo(socket, out, out.length, packet.getAddress(), packet.getPort());
                }
            }
            return;
        }
        if (isControl || len < 13 || (b[0] & 0xC0) != 0x80) return;
        // RTP packet carrying MIDI
        int seq = getShort(b, 2);
        Peer p = peers.get(getInt(b, 8));
        if (p != null) {
            p.lastSeen = System.currentTimeMillis();
            p.lastSeqIn = seq;
            p.feedbackDue = true;
        }
        int flags = b[12] & 0xFF;
        int listLen = flags & 0x0F;
        int pos = 13;
        if ((flags & 0x80) != 0) {
            if (len < 14) return;
            listLen = (listLen << 8) | (b[13] & 0xFF);
            pos = 14;
        }
        int end = Math.min(len, pos + listLen);
        parseMidiList(b, pos, end, (flags & 0x20) != 0);
    }

    private void parseMidiList(byte[] b, int pos, int end, boolean firstHasDelta) {
        boolean first = true;
        int running = 0;
        long nanos = System.nanoTime();
        long millis = System.currentTimeMillis();
        while (pos < end) {
            if (!first || firstHasDelta) {
                int guard = 0;
                while (pos < end && (b[pos] & 0x80) != 0 && guard++ < 3) pos++;
                pos++;
            }
            first = false;
            if (pos >= end) break;
            int v = b[pos] & 0xFF;
            if (v >= 0xF8) {
                realtime(v, nanos, millis);
                pos++;
                continue;
            }
            if (v == 0xF0 || v == 0xF7) {
                // system exclusive (possibly a segment): skip to its end marker
                pos++;
                while (pos < end) {
                    int x = b[pos++] & 0xFF;
                    if (x == 0xF7 || x == 0xF0 || x == 0xF4) break;
                }
                continue;
            }
            int status;
            if ((v & 0x80) != 0) {
                status = v;
                pos++;
                if (v < 0xF0) running = v;
            } else {
                status = running;
                if (status == 0) return;
            }
            pos += dataLength(status);
        }
    }

    private void realtime(int status, long nanos, long millis) {
        switch (status) {
            case 0xFA:
            case 0xFB:
                ticks = -1;
                started = true;
                listener.onTransport(status == 0xFA ? "start" : "continue", millis);
                break;
            case 0xFC:
                started = false;
                ticks = -1;
                listener.onTransport("stop", millis);
                break;
            case 0xF8:
                ticks++;
                if (ticks % 24 == 0) {
                    double bpm = 0;
                    if (ticks > 0 && beatNanos > 0) {
                        double seconds = (nanos - beatNanos) / 1e9;
                        if (seconds > 0.15 && seconds < 3) bpm = 60.0 / seconds;
                    }
                    beatNanos = nanos;
                    listener.onBeat(started ? ticks / 24 : -1, bpm, millis);
                }
                break;
            default:
        }
    }

    // ---- upkeep -------------------------------------------------------------------

    private void housekeeping() {
        while (running) {
            try {
                Thread.sleep(1000);
            } catch (InterruptedException e) {
                return;
            }
            long now = System.currentTimeMillis();
            boolean changed = false;
            for (Peer p : peers.values()) {
                if (now - p.lastSeen > PEER_TIMEOUT_MS) {
                    peers.remove(p.ssrc);
                    changed = true;
                    continue;
                }
                if (p.feedbackDue && p.controlPort > 0 && p.lastSeqIn >= 0) {
                    p.feedbackDue = false;
                    byte[] out = new byte[12];
                    putShort(out, 0, SIGNATURE);
                    putShort(out, 2, CMD_FEEDBACK);
                    putInt(out, 4, ssrc);
                    putShort(out, 8, p.lastSeqIn);
                    sendTo(control, out, out.length, p.address, p.controlPort);
                }
            }
            if (changed) notifyPeers();
        }
    }

    private void sendEnd(Peer p) {
        if (p.controlPort <= 0) return;
        byte[] out = new byte[16];
        putShort(out, 0, SIGNATURE);
        putShort(out, 2, CMD_END);
        putInt(out, 4, 2);
        putInt(out, 8, 0);
        putInt(out, 12, ssrc);
        sendTo(control, out, out.length, p.address, p.controlPort);
    }

    private void notifyPeers() {
        List<String> names = new ArrayList<>();
        for (Peer p : peers.values()) if (p.dataPort > 0) names.add(p.name);
        listener.onPeers(names.toArray(new String[0]));
    }

    private static void sendTo(DatagramSocket socket, byte[] bytes, int len, InetAddress address, int port) {
        try {
            socket.send(new DatagramPacket(bytes, len, address, port));
        } catch (IOException | RuntimeException e) {
            // the network went away; the peer will time out
        }
    }

    private static int getShort(byte[] b, int i) {
        return ((b[i] & 0xFF) << 8) | (b[i + 1] & 0xFF);
    }

    private static int getInt(byte[] b, int i) {
        return ((b[i] & 0xFF) << 24) | ((b[i + 1] & 0xFF) << 16) | ((b[i + 2] & 0xFF) << 8) | (b[i + 3] & 0xFF);
    }

    private static void putShort(byte[] b, int i, int v) {
        b[i] = (byte) (v >> 8);
        b[i + 1] = (byte) v;
    }

    private static void putInt(byte[] b, int i, int v) {
        b[i] = (byte) (v >> 24);
        b[i + 1] = (byte) (v >> 16);
        b[i + 2] = (byte) (v >> 8);
        b[i + 3] = (byte) v;
    }

    private static void putLong(byte[] b, int i, long v) {
        putInt(b, i, (int) (v >> 32));
        putInt(b, i + 4, (int) v);
    }
}
