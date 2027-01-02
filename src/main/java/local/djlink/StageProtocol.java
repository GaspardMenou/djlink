package local.djlink;

import com.google.gson.Gson;
import com.google.gson.GsonBuilder;
import com.google.gson.JsonParseException;
import com.google.gson.Strictness;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.*;

/** One poll in flight. A response is a full observation, never a queue of MIDI events. */
final class StageProtocol {
    static final int VERSION = 1;
    static final long MS = 1_000_000L;
    static final long MAX_RTT = 1000 * MS;
    static final List<String> KINDS = List.of("midi", "mixer");
    static final String LINK = "link";
    static final long LINK_STALE_MS = 1000;
    private static final Gson JSON = new GsonBuilder().setStrictness(Strictness.STRICT).create();
    private static final int MAX_BYTES = 4096;

    // Keep v1's original two kinds for MIDI-only bridges, which reject larger lists.
    record Poll(int version, String id, String link, long sequence, List<String> kinds, boolean linkEnabled) {
        boolean accepts(String kind) {
            return kinds.contains(kind) || (linkEnabled && LINK.equals(kind));
        }
    }
    record Frame(int version, String id, String link, long sequence, String boot, long sampledNanos,
                 List<Reading> sources, Levels meters) {
        Frame(int version, String id, String link, long sequence, String boot, long sampledNanos, List<Reading> sources) {
            this(version, id, link, sequence, boot, sampledNanos, sources, null);
        }
    }

    // Only aggregates. Never accept PCM, device names, gain commands or arbitrary channel counts.
    record Channel(String id, double left, double right, double rms, double peak, double low, double mid,
                   double high, boolean alert) { }
    record Levels(String state, double threshold, List<Channel> channels) {
        void validate() throws IOException {
            require(state != null && Set.of("off", "connecting", "live", "offline").contains(state));
            require(threshold >= -60 && threshold <= 0 && channels != null);
            require(channels.size() == ("live".equals(state) ? 5 : 0));
            for (int i=0; i<channels.size(); i++) {
                Channel ch = channels.get(i);
                require(ch != null && List.of("1","2","3","4","mix").get(i).equals(ch.id));
                for (double db : new double[]{ch.left, ch.right, ch.rms, ch.peak, ch.low, ch.mid, ch.high})
                    require(db >= -96 && db <= 12);
                require(ch.alert == (ch.peak >= threshold));
            }
        }
        static Levels load(java.nio.file.Path file) {
            try {
                long age = System.currentTimeMillis() - java.nio.file.Files.getLastModifiedTime(file).toMillis();
                if (age >= 0 && age < 1000 && java.nio.file.Files.size(file) <= MAX_BYTES) {
                    var value = JSON.fromJson(java.nio.file.Files.readString(file), Levels.class);
                    value.validate();
                    return value;
                }
            } catch (IOException | RuntimeException ignored) { }
            return new Levels("offline", -3, List.of());
        }
    }
    record Reading(String kind, String session, long sequence, boolean fresh, Long ageMs,
                   Double bpm, Double phase, String transport, SourceState.Controls controls, boolean portLost, Integer peers) {
        static Reading from(SourceState input, long sampledNanos, String sessionId) {
            Long age = input.observedMs() == null ? null : Math.max(0, sampledNanos / MS - input.observedMs());
            return new Reading(input.kind(), sessionId, input.sequence(), input.fresh(), age,
                input.bpm(), input.phase(), input.transport(), input.controls(), input.portLost(), input.peers());
        }

        void validate() throws IOException {
            boolean link = LINK.equals(kind);
            require(kind != null && (link || KINDS.contains(kind)) && token(session) && sequence >= 0);
            require(!portLost || !fresh);

            require(ageMs == null ? !fresh : ageMs >= 0 && ageMs <= 31_536_000_000L);
            require(transport != null && Set.of("unknown", "playing", "stopped").contains(transport));
            require(bpm == null || DjLink.validTempo(bpm));
            require(phase == null || (bpm != null && phase >= 0 && phase < 1));
            if (link) {
                require(controls == null && !portLost && (peers == null || peers >= 0));
                require(fresh == (peers != null && peers > 0));
                if (fresh) require(bpm != null && sequence > 0);
                else require(bpm == null && phase == null && transport.equals("unknown"));
                return;
            }
            require(peers == null && fresh == (sequence > 0));
            require(phase == null || transport.equals("playing"));
            if (kind.equals("midi")) {
                require(controls == null);
            } else {
                require(bpm == null && phase == null && transport.equals("unknown") && controls != null);
                for (Integer value : Arrays.asList(controls.fader1(), controls.fader2(), controls.fader3(),
                                                    controls.fader4(), controls.crossfader()))
                    require(value == null || (value >= 0 && value <= 127));
                Set<Integer> selected = new HashSet<>();
                for (var entry : controls.notes().entrySet()) {
                    Integer note = entry.getKey(), value = entry.getValue();
                    require(note != null && note >= 0 && note <= 0x33);
                    require(value != null && (value == 0 || value == 127));
                    int group = MidiDecoder.Mixer.selector(note);
                    if (group >= 0 && value == 127) require(selected.add(group));
                }
            }
        }

        SourceState observation(String prefix, String link, long now, long elapsedMs) {
            boolean mixer = kind.equals("mixer");
            boolean ableton = LINK.equals(kind);
            Long age = ageMs == null ? null : ageMs + elapsedMs;
            // A stationary fader produces no events. Its validity is tied to port and link health.
            boolean valid = fresh && (mixer || age < (ableton ? LINK_STALE_MS : DjLink.STALE_MS));
            List<String> features = new ArrayList<>();
            if (valid && mixer) features.add("controls");
            if (valid && bpm != null) features.add("tempo");
            boolean phaseValid = valid && phase != null && age <= (ableton ? LinkInput.PHASE_MS : 150);
            if (phaseValid) features.add("phase");
            if (valid && !transport.equals("unknown")) features.add("transport");
            return new SourceState(prefix + (ableton ? ":link:session" : mixer ? ":xone" : ":midi:live"), kind,
                ableton ? "Ableton Link" : mixer ? "Xone:96" : "Machine live", link + ":" + session, "bridge",
                features, valid, age == null ? null : now / MS - age, age, sequence,
                valid ? bpm : null, phaseValid ? phase : null, valid ? transport : "unknown", null, null,
                !mixer ? null : valid ? controls : new SourceState.Controls(null, null), portLost,
                ableton && age != null && age < LINK_STALE_MS ? peers : null);
        }
    }

    static boolean token(String text) {
        return text != null && text.matches("[A-Za-z0-9:_-]{1,128}");
    }

    static void require(boolean valid) throws IOException {
        if (!valid) throw new IOException("Trame de passerelle invalide");
    }

    static <T> T read(DataInputStream in, Class<T> type) throws IOException {
        int length = in.readInt();
        require(length > 0 && length <= MAX_BYTES);
        byte[] bytes = new byte[length];
        in.readFully(bytes);
        try {
            T value = JSON.fromJson(new String(bytes, StandardCharsets.UTF_8), type);
            require(value != null);
            return value;
        } catch (JsonParseException | IllegalArgumentException e) {
            throw new IOException("JSON de passerelle invalide", e);
        }
    }

    static void write(DataOutputStream out, Object message) throws IOException {
        byte[] bytes = JSON.toJson(message).getBytes(StandardCharsets.UTF_8);
        require(bytes.length <= MAX_BYTES);
        out.writeInt(bytes.length);
        out.write(bytes);
        out.flush();
    }
}
