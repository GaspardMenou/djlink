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
    private static final Gson JSON = new GsonBuilder().setStrictness(Strictness.STRICT).create();
    private static final int MAX_BYTES = 4096;

    record Poll(int version, String id, String link, long sequence, List<String> kinds) { }
    record Frame(int version, String id, String link, long sequence, String boot, long sampledNanos,
                 List<Reading> sources) { }
    record Reading(String kind, String session, long sequence, boolean fresh, Long ageMs,
                   Double bpm, Double phase, String transport, SourceState.Controls controls, boolean portLost) {
        static Reading from(SourceState input, long sampledNanos) {
            Long age = input.observedMs() == null ? null : Math.max(0, sampledNanos / MS - input.observedMs());
            return new Reading(input.kind(), input.sessionId(), input.sequence(), input.fresh(), age,
                input.bpm(), input.phase(), input.transport(), input.controls(), input.portLost());
        }

        void validate() throws IOException {
            require(kind != null && KINDS.contains(kind) && token(session) && sequence >= 0);
            require(!portLost || !fresh);
            require(fresh == (sequence > 0));
            require(ageMs == null ? !fresh : ageMs >= 0 && ageMs <= 31_536_000_000L);
            require(transport != null && Set.of("unknown", "playing", "stopped").contains(transport));
            require(bpm == null || DjLink.validTempo(bpm));
            require(phase == null || (bpm != null && transport.equals("playing") && phase >= 0 && phase < 1));
            if (kind.equals("midi")) {
                require(controls == null);
            } else {
                require(bpm == null && phase == null && transport.equals("unknown") && controls != null);
                for (Integer value : Arrays.asList(controls.fader1(), controls.fader2(), controls.fader3(),
                                                    controls.fader4(), controls.crossfader()))
                    require(value == null || (value >= 0 && value <= 127));
            }
        }

        SourceState observation(String prefix, String link, long now, long elapsedMs) {
            boolean mixer = kind.equals("mixer");
            Long age = ageMs == null ? null : ageMs + elapsedMs;
            // A stationary fader produces no events. Its validity is tied to port and link health.
            boolean valid = fresh && (mixer || age < DjLink.STALE_MS);
            List<String> features = new ArrayList<>();
            if (valid && mixer) features.add("controls");
            if (valid && bpm != null) features.add("tempo");
            boolean phaseValid = valid && phase != null && age <= 150;
            if (phaseValid) features.add("phase");
            if (valid && !transport.equals("unknown")) features.add("transport");
            return new SourceState(prefix + (mixer ? ":xone" : ":midi:live"), kind,
                mixer ? "Xone:96" : "Machine live", link + ":" + session, "bridge",
                features, valid, age == null ? null : now / MS - age, age, sequence,
                valid ? bpm : null, phaseValid ? phase : null, valid ? transport : "unknown", null, null,
                !mixer ? null : valid ? controls : new SourceState.Controls(null, null), portLost);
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
