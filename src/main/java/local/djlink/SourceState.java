package local.djlink;

import org.deepsymmetry.beatlink.Beat;
import org.deepsymmetry.beatlink.CdjStatus;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** A read-only observation. Identity is (sessionId, id), independent of the loaded media. */
record SourceState(String id, String kind, String label, String sessionId, String origin,
                   List<String> capabilities, boolean fresh, Long observedMs, Long ageMs,
                   long sequence, Double bpm, Double phase, String transport,
                   Long position, String unit, Controls controls, boolean portLost, Integer peers) {
    @FunctionalInterface
    interface Input { SourceState snapshot(long nowNanos); }

    /** Faders are CC values. An absent note is unknown, not a received Note Off. */
    record Controls(Integer fader1, Integer fader2, Integer fader3, Integer fader4, Integer crossfader,
                    Map<Integer, Integer> notes) {
        Controls {
            // Older bridges omit notes. Never share the mutable decoder state with a published snapshot.
            notes = notes == null || notes.isEmpty() ? Map.of() : Collections.unmodifiableMap(new LinkedHashMap<>(notes));
        }
        Controls(Integer fader1, Integer fader2, Integer fader3, Integer fader4, Integer crossfader) {
            this(fader1, fader2, fader3, fader4, crossfader, Map.of());
        }
        Controls(Integer fader1, Integer crossfader) { this(fader1, null, null, null, crossfader); }
    }

    SourceState {
        capabilities = List.copyOf(capabilities);
    }

    /** Resolve an explicit preview selection. Never use another available source as fallback. */
    static SourceState reference(List<SourceState> sources, String selected) {
        SourceState match = null;
        for (var source : sources) {
            if (!source.id.equals(selected)) continue;
            if (match != null || !source.fresh || !"playing".equals(source.transport)
                || source.bpm == null || !DjLink.validTempo(source.bpm)) return null;
            match = source;
        }
        return match;
    }

    boolean externalTempo() {
        boolean link = "link".equals(kind);
        return (link || "midi".equals(kind)) && ("direct".equals(origin) || "bridge".equals(origin))
            && !portLost && observedMs != null && ageMs != null && ageMs >= 0 && sequence > 0
            && ageMs < (link ? StageProtocol.LINK_STALE_MS : DjLink.STALE_MS)
            && (!link || (peers != null && peers > 0))
            && capabilities.contains("tempo") && capabilities.contains("transport");
    }

    static SourceState player(int number, String model, String session, String origin,
                              CdjStatus status, Beat beat, boolean anchored, long now, long sequence, Long position) {
        String kind = model.equalsIgnoreCase("XDJ-AZ") ? "xdj-az" : "cdj";
        boolean fresh = DjLink.fresh(status, now);
        String transport = !fresh ? "unknown" : status.isPlaying() ? "playing" : "stopped";
        double tempo = fresh ? DjLink.tempo(status, beat, now) : 0;
        Double phase = null;
        if (anchored && tempo > 0 && status.isPlaying() && DjLink.fresh(beat, now)) {
            // Do not project indefinitely from the last beat when only status packets arrive.
            double elapsed = (now - beat.getTimestamp()) * tempo / 60_000_000_000.0;
            if (elapsed >= 0 && elapsed < 1) phase = elapsed;
        }
        List<String> capabilities = new ArrayList<>();
        if (fresh) capabilities.add("transport");
        if (tempo > 0) capabilities.add("tempo");
        if (phase != null) capabilities.add("phase");
        if (position != null) capabilities.add("position");
        return new SourceState(kind + ":" + number, kind, model + " · " + number, session, origin,
            capabilities, fresh, status == null ? null : status.getTimestamp() / 1_000_000L,
            status == null ? null : Math.max(0, now - status.getTimestamp()) / 1_000_000L,
            sequence, tempo > 0 ? tempo : null, phase, transport, position, position == null ? null : "ms", null, false, null);
    }
}
