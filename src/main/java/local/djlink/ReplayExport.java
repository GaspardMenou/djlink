package local.djlink;

import com.google.gson.JsonNull;
import com.google.gson.JsonObject;
import com.google.gson.JsonParseException;
import com.google.gson.JsonParser;
import org.deepsymmetry.beatlink.Beat;
import org.deepsymmetry.beatlink.CdjStatus;

import java.io.IOException;
import java.net.DatagramPacket;
import java.net.InetAddress;
import java.nio.file.AtomicMoveNotSupportedException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashSet;
import java.util.HexFormat;
import java.util.IdentityHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.atomic.AtomicLong;

public final class ReplayExport {
    private static final long NANOS_PER_MS = 1_000_000L;
    private static final long SESSION_GAP = 5_000 * NANOS_PER_MS;
    private static final long MAX_SESSION = 240_000 * NANOS_PER_MS;
    private static final long MAX_FILE_BYTES = 32 * 1024 * 1024L;
    private static final int MAX_LINE = 16_384;
    private static final long SIMULATED_START = 10_000 * NANOS_PER_MS;

    record Packet(int line, long received, String kind, int deck, String bytes, Long position) { }
    private record PacketKey(long received, String kind, String bytes) { }
    record Frame(long at, JsonObject state) { }
    record Recording(int version, List<Frame> frames) { }

    private ReplayExport() { }

    public static void main(String[] args) {
        if (args.length < 2 || args.length > 3) {
            System.err.println("Usage : java -cp djlink-1.1.0.jar local.djlink.ReplayExport capture.jsonl sortie.json [session]");
            System.exit(2);
        }
        try {
            int session = args.length == 3 ? Integer.parseInt(args[2]) : 0;
            if (args.length == 3 && session < 1) throw new IllegalArgumentException("Les sessions sont numérotées à partir de 1.");
            export(Path.of(args[0]), Path.of(args[1]), session);
        } catch (IOException | IllegalArgumentException e) {
            System.err.println("Export impossible : " + e.getMessage());
            System.exit(1);
        }
    }

    static void export(Path input, Path output, int session) throws IOException {
        Path destination = output.toAbsolutePath().normalize();
        if (Files.exists(destination) && Files.isSameFile(input, destination))
            throw new IllegalArgumentException("Le fichier de sortie doit différer de la capture.");
        Recording recording = replay(input, session);
        Path temporary = Files.createTempFile(destination.getParent(), ".djlink-replay-", ".json");
        try {
            try (var writer = Files.newBufferedWriter(temporary)) { DjLink.JSON.toJson(recording, writer); }
            try { Files.move(temporary, destination, StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING); }
            catch (AtomicMoveNotSupportedException e) { Files.move(temporary, destination, StandardCopyOption.REPLACE_EXISTING); }
        } finally { Files.deleteIfExists(temporary); }
    }

    static Recording replay(Path input, int session) throws IOException {
        List<List<Packet>> sessions = readSessions(input);
        if (sessions.isEmpty()) throw new IllegalArgumentException("La capture ne contient aucun paquet.");
        if (session < 0 || session > sessions.size())
            throw new IllegalArgumentException("Session introuvable. Nombre de sessions disponibles : " + sessions.size());
        List<Packet> packets = sessions.get(session == 0 ? sessions.size() - 1 : session - 1);
        packets.sort(Comparator.comparingLong(Packet::received));
        long start = packets.get(0).received();
        long duration = packets.get(packets.size() - 1).received() - start;
        if (duration < 0 || duration > MAX_SESSION) throw new IllegalArgumentException("La session dépasse 240 secondes.");

        List<Frame> frames = new ArrayList<>();
        Map<CdjStatus, Long> positions = new IdentityHashMap<>();
        Set<PacketKey> seen = new HashSet<>();
        AtomicLong clock = new AtomicLong(SIMULATED_START);
        InetAddress source = InetAddress.getLoopbackAddress();
        DjLink app = new DjLink(input.toAbsolutePath().getParent(), reference -> null, clock::get);
        int count = Math.max(4, packets.stream().mapToInt(Packet::deck).max().orElseThrow());
        app.selectNetwork(PlayerNetwork.replay(source.getHostAddress(), count));
        try {
            long end = (duration + NANOS_PER_MS - 1) / NANOS_PER_MS;
            int next = 0;
            for (long at = 0; ; at = Math.min(end, at + 100)) {
                long offset = at * NANOS_PER_MS;
                while (next < packets.size() && packets.get(next).received() - start <= offset) {
                    Packet packet = packets.get(next++);
                    if (!seen.add(new PacketKey(packet.received(), packet.kind(), packet.bytes()))) continue;
                    clock.set(SIMULATED_START + (packet.received() - start));
                    apply(app, packet, clock.get(), source, positions);
                }
                clock.set(SIMULATED_START + offset);
                frames.add(snapshot(app, at, positions));
                if (at == end) return new Recording(1, frames);
            }
        } finally { app.oscSocket.close(); }
    }

    private static List<List<Packet>> readSessions(Path input) throws IOException {
        if (Files.size(input) > MAX_FILE_BYTES) throw new IllegalArgumentException("La capture dépasse 32 Mio.");
        List<List<Packet>> sessions = new ArrayList<>();
        List<Packet> current = new ArrayList<>();
        long latest = 0;
        try (var reader = Files.newBufferedReader(input)) {
            for (int line = 1; ; line++) {
                String raw = reader.readLine();
                if (raw == null) break;
                if (raw.isBlank()) continue;
                Packet packet = packet(raw, line);
                if (packet == null) continue;
                if (!current.isEmpty() && separated(latest, packet.received())) {
                    sessions.add(current);
                    current = new ArrayList<>();
                }
                latest = current.isEmpty() ? packet.received() : Math.max(latest, packet.received());
                current.add(packet);
            }
        }
        if (!current.isEmpty()) sessions.add(current);
        return sessions;
    }

    private static boolean separated(long latest, long received) {
        try {
            long gap = Math.subtractExact(received, latest);
            return gap > SESSION_GAP || gap < -SESSION_GAP;
        } catch (ArithmeticException e) { return true; }
    }

    private static Packet packet(String raw, int line) {
        if (raw.length() > MAX_LINE) throw new IllegalArgumentException("Ligne " + line + " : enregistrement trop long.");
        try {
            JsonObject row = JsonParser.parseString(raw).getAsJsonObject();
            if (!row.has("event") || !"packet".equals(row.get("event").getAsString())) return null;
            long received = row.get("receivedNanos").getAsLong();
            String kind = row.get("kind").getAsString();
            int deck = row.get("deck").getAsInt();
            String bytes = row.get("bytes").getAsString();
            Long position = row.has("position") && !row.get("position").isJsonNull() ? row.get("position").getAsLong() : null;
            if ((!kind.equals("status") && !kind.equals("beat")) || deck < 1 || deck > PlayerNetwork.MAX_DECK
                || bytes.length() < 22 || bytes.length() > 4096) throw new IllegalArgumentException();
            return new Packet(line, received, kind, deck, bytes, position);
        } catch (JsonParseException | IllegalArgumentException | IllegalStateException | UnsupportedOperationException | NullPointerException e) {
            throw new IllegalArgumentException("Ligne " + line + " : enregistrement de capture invalide.", e);
        }
    }

    static void apply(DjLink app, Packet record, long timestamp, InetAddress source, Map<CdjStatus, Long> positions) {
        try {
            byte[] bytes = HexFormat.of().parseHex(record.bytes());
            if (record.kind().equals("status") && (bytes[10] == 0x0a || bytes[10] == 0x10)) {
                CdjStatus status = new CdjStatus(new DatagramPacket(bytes, bytes.length, source, 50002)) {
                    @Override public long getTimestamp() { return timestamp; }
                };
                if (status.getDeviceNumber() != record.deck()) throw new IllegalArgumentException();
                if (record.position() != null && record.position() >= 0) positions.put(status, record.position());
                app.acceptStatus(status);
            } else if (record.kind().equals("beat") && bytes[10] == 0x28) {
                Beat beat = new Beat(new DatagramPacket(bytes, bytes.length, source, 50001)) {
                    @Override public long getTimestamp() { return timestamp; }
                };
                if (beat.getDeviceNumber() != record.deck()) throw new IllegalArgumentException();
                app.acceptBeat(beat);
            } else throw new IllegalArgumentException();
        } catch (IllegalArgumentException | IndexOutOfBoundsException e) {
            throw new IllegalArgumentException("Ligne " + record.line() + " : paquet PRO DJ LINK invalide.", e);
        }
    }

    private static Frame snapshot(DjLink app, long at, Map<CdjStatus, Long> positions) {
        // Preserve the v1 deck-only contract and avoid exporting process-local sessions.
        var snapshot = app.state();
        snapshot.remove("bridge");
        snapshot.remove("inputError");
        snapshot.remove("sources");
        snapshot.remove("referenceId");
        snapshot.remove("lightReference");
        JsonObject state = DjLink.JSON.toJsonTree(snapshot).getAsJsonObject();
        state.getAsJsonObject("settings").remove("oscHost");
        state.getAsJsonObject("settings").remove("midiPort");
        state.addProperty("target", "replay");
        state.addProperty("sourceGeneration", "capture");
        state.addProperty("logDirectory", "");
        state.addProperty("linkMessage", "Rejeu de capture");
        state.addProperty("now", at);
        for (var item : state.getAsJsonArray("decks")) {
            JsonObject deck = item.getAsJsonObject();
            deck.remove("address");
            deck.remove("sourceGeneration");
            boolean available = deck.get("statusAvailable").getAsBoolean();
            deck.addProperty("online", available);
            CdjStatus status = app.statuses.get(deck.get("number").getAsInt());
            deck.addProperty("model", available ? status.getDeviceName() : null);
            Long position = available ? positions.get(status) : null;
            if (position == null) deck.add("position", JsonNull.INSTANCE);
            else deck.addProperty("position", position);
        }
        return new Frame(at, state);
    }
}
