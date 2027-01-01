package local.djlink;

import java.io.IOException;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.net.SocketTimeoutException;
import java.nio.channels.SocketChannel;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;

/** Read-only client for an operator-run Carabiner 1.3.0. Only the worker touches the socket. */
final class LinkInput implements AutoCloseable, SourceState.Input {
    static final long PHASE_MS = 150;
    static final int MAX_PORT = 32767; // Carabiner 1.3.0 validatePort
    private static final long MS = 1_000_000L, POLL = 100 * MS, TIMEOUT = 1000 * MS;
    private static final byte[] REQUEST = "status\n".getBytes(StandardCharsets.US_ASCII);
    private static final int MAX_LINE = 1024, MAX_LINES_PER_POLL = 128;

    private record Status(int peers, Double bpm, Double phase, String transport) { }
    private record Observation(String session, long sequence, Long received, Status status) { }

    private final int port;
    private Thread worker;
    private volatile boolean closed;
    private volatile Observation latest = new Observation(UUID.randomUUID().toString(), 0, null, null);

    LinkInput(int port) {
        if (port < 1 || port > MAX_PORT) throw new IllegalArgumentException("Port Carabiner invalide.");
        this.port = port;
    }

    synchronized void start() {
        if (closed || worker != null) return;
        worker = new Thread(this::monitor, "link-monitor");
        worker.setDaemon(true);
        worker.start();
    }

    @Override public synchronized void close() {
        closed = true;
        if (worker != null) worker.interrupt(); // Interruptible channel, including connect/read/write.
    }

    @Override public SourceState snapshot(long nowNanos) {
        Observation last = latest;
        Long age = last.received == null ? null : Math.max(0, nowNanos - last.received);
        Status status = closed || age == null || age >= TIMEOUT ? null : last.status;
        boolean fresh = status != null && status.peers > 0;
        Double phase = fresh && age <= PHASE_MS * MS ? status.phase : null;
        var capabilities = new ArrayList<String>();
        if (fresh) {
            capabilities.add("tempo");
            if (phase != null) capabilities.add("phase");
            if (!status.transport.equals("unknown")) capabilities.add("transport");
        }
        return new SourceState("link:session", "link", "Ableton Link", last.session, "direct",
            capabilities, fresh, last.received == null ? null : last.received / MS, age == null ? null : age / MS,
            last.sequence, fresh ? status.bpm : null, phase,
            fresh ? status.transport : "unknown", null, null, null, false, status == null ? null : status.peers);
    }

    private void monitor() {
        var address = new InetSocketAddress("127.0.0.1", port);
        while (!closed) {
            try (var channel = SocketChannel.open()) {
                Socket socket = channel.socket();
                socket.connect(address, 500);
                listen(socket);
            } catch (IOException ignored) {
                // Carabiner can be started or stopped independently by the operator.
            } finally {
                Observation last = latest;
                latest = new Observation(last.session, last.sequence, last.received, null);
            }
            if (closed) return;
            try { Thread.sleep(500); }
            catch (InterruptedException e) { return; }
        }
    }

    /** Unsolicited status lines and replies share the stream. Neither drives the polling cadence. */
    private void listen(Socket socket) throws IOException {
        var in = socket.getInputStream();
        var out = socket.getOutputStream();
        byte[] buffer = new byte[1024];
        var line = new StringBuilder();
        long lastStatus = System.nanoTime(), nextPoll = lastStatus;
        int lines = 0;
        while (!closed) {
            long now = System.nanoTime();
            if (now - lastStatus >= TIMEOUT) return;
            if (now - nextPoll >= 0) {
                out.write(REQUEST);
                nextPoll = System.nanoTime() + POLL; // Skip missed polls after a stall.
                lines = 0;
            }
            long wait = Math.min(nextPoll - now, TIMEOUT - (now - lastStatus));
            socket.setSoTimeout((int)((wait + MS - 1) / MS));
            int count;
            try { count = in.read(buffer); }
            catch (SocketTimeoutException e) { continue; }
            long received = System.nanoTime();
            if (count < 0 || received - lastStatus >= TIMEOUT) return;
            for (int i = 0; i < count; i++) {
                if (buffer[i] == '\n') {
                    if (++lines > MAX_LINES_PER_POLL) return;
                    Status status = parse(line.toString());
                    line.setLength(0);
                    if (status == null) continue;
                    Observation last = latest;
                    boolean newSession = last.status == null || (last.status.peers == 0 && status.peers > 0);
                    latest = new Observation(newSession ? UUID.randomUUID().toString() : last.session,
                        newSession ? 1 : last.sequence + 1, received, status);
                    lastStatus = received;
                } else {
                    if (line.length() >= MAX_LINE) return;
                    line.append((char)buffer[i]);
                }
            }
        }
    }

    // Only the flat EDN map emitted by reportStatus in Deep-Symmetry/carabiner v1.3.0.
    private static final Pattern STATUS = Pattern.compile("status\\s*\\{([^{}]*)\\}");
    private static final Pattern SEPARATOR = Pattern.compile("[\\s,]+");
    private static final Pattern DECIMAL = Pattern.compile("-?[0-9]+(?:\\.[0-9]+)?");
    private static final Set<String> KEYS = Set.of(":peers", ":bpm", ":start", ":beat", ":playing");

    private static Status parse(String line) {
        var match = STATUS.matcher(line.strip());
        if (!match.matches()) return null;
        String[] parts = SEPARATOR.split(match.group(1).strip());
        if (parts.length % 2 != 0 || parts.length > 2 * KEYS.size()) return null;
        var fields = new HashMap<String, String>();
        for (int i = 0; i < parts.length; i += 2) {
            if (!KEYS.contains(parts[i]) || fields.put(parts[i], parts[i + 1]) != null) return null;
        }
        try {
            int peers = Integer.parseInt(fields.get(":peers"));
            if (peers < 0) return null;
            if (peers == 0) return new Status(0, null, null, "unknown");
            if (fields.containsKey(":start")) Long.parseLong(fields.get(":start"));
            String tempo = fields.getOrDefault(":bpm", "");
            if (!DECIMAL.matcher(tempo).matches()) return null;
            double bpm = Double.parseDouble(tempo);
            if (!DjLink.validTempo(bpm)) return null;
            Double phase = null;
            if (fields.containsKey(":beat")) {
                String value = fields.get(":beat");
                if (!DECIMAL.matcher(value).matches()) return null;
                double beat = Double.parseDouble(value);
                if (!Double.isFinite(beat)) return null;
                phase = beat - Math.floor(beat);
            }
            String transport = switch (fields.getOrDefault(":playing", "")) {
                case "true" -> "playing";
                case "false" -> "stopped";
                default -> "unknown";
            };
            return new Status(peers, bpm, phase, transport);
        } catch (NumberFormatException e) { return null; }
    }
}
