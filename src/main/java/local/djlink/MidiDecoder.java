package local.djlink;

import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/** Decode one passive MIDI input. One instance serves one connection, so late callbacks
 * from a closed port can only reach a discarded decoder. */
abstract class MidiDecoder {
    private static final long MS = 1_000_000L;

    Long last, lastSeen;
    boolean portLost;
    long sequence;
    String session = UUID.randomUUID().toString();

    /** stampMicros is the driver time of the message, or a negative value when unavailable. */
    abstract void receive(byte[] bytes, long now, long stampMicros);
    abstract SourceState snapshot(long now);

    /** Forget everything heard so far. The next message belongs to a new session. */
    synchronized void reset() {
        last = null;
        sequence = 0;
        session = UUID.randomUUID().toString();
    }

    final void observed(long now) { last = lastSeen = now; sequence++; }

    final SourceState source(String id, String kind, String label, List<String> capabilities, long now,
                             Double bpm, Double phase, String transport, SourceState.Controls controls) {
        return new SourceState(id, kind, label, session, "direct", capabilities, last != null,
            lastSeen == null ? null : lastSeen / MS, lastSeen == null ? null : Math.max(0, now - lastSeen) / MS,
            sequence, bpm, phase, transport, null, null, controls, portLost, null);
    }

    /** MIDI Clock, 24 pulses per quarter note. Ticks alone never imply playback or phase. */
    static final class Clock extends MidiDecoder {
        private static final int PPQN = 24;
        private static final int MIN_INTERVALS = 12;
        /** Two copies of a message. Real ticks are at least 6.25 ms apart at 400 BPM. */
        private static final long DUPLICATE = 3 * MS;
        /** Ticks are 125 ms apart at 20 BPM. Beyond this, some are missing. */
        private static final long GAP = 150 * MS;

        private final ArrayDeque<Long> ticks = new ArrayDeque<>();
        private long tickStamp = -1, commandAt, commandStamp = -1;
        private int command;
        private String transport = "unknown";
        /** Position in the beat of the next tick and of the last one played. Null when unknown. */
        private Integer next, current;

        @Override synchronized void reset() {
            super.reset();
            ticks.clear();
            tickStamp = commandStamp = -1;
            command = 0;
            transport = "unknown";
            next = current = null;
        }

        @Override synchronized void receive(byte[] bytes, long now, long stamp) {
            if (bytes.length == 0) return;
            expire(now);
            switch (bytes[0] & 255) {
                case 0xf8 -> { if (!tick(now, stamp)) return; }
                case 0xfa, 0xfb, 0xfc -> { if (!command(bytes[0] & 255, now, stamp)) return; }
                case 0xf2 -> { // Song Position Pointer, in sixteenth notes.
                    if (bytes.length < 3) return;
                    next = ((bytes[1] & 127) | (bytes[2] & 127) << 7) * 6 % PPQN;
                    current = null;
                }
                default -> { return; }
            }
            observed(now);
        }

        private boolean tick(long now, long stamp) {
            Long previous = ticks.peekLast();
            if (previous != null) {
                if (duplicate(now, previous, stamp, tickStamp)) return false;
                if (now - previous > GAP) {
                    ticks.clear();
                    // A late first tick after Start or Continue loses nothing.
                    if (current != null) next = null;
                }
            }
            ticks.add(now);
            tickStamp = stamp;
            if (ticks.size() > PPQN + 1) ticks.remove();
            if (transport.equals("playing")) {
                current = next;
                if (next != null) next = (next + 1) % PPQN;
            }
            return true;
        }

        private boolean command(int status, long now, long stamp) {
            if (status == command && duplicate(now, commandAt, stamp, commandStamp)) return false;
            command = status;
            commandAt = now;
            commandStamp = stamp;
            transport = status == 0xfc ? "stopped" : "playing";
            if (status == 0xfa) next = 0;
            current = null; // Continue resumes at next, which stays unknown if Start was never seen.
            return true;
        }

        /** Ticks delivered in a burst after a stall keep distinct driver times and are not copies. */
        private static boolean duplicate(long now, long previous, long stamp, long previousStamp) {
            long driver = stamp < 0 || previousStamp < 0 ? 0 : (stamp - previousStamp) * 1000;
            return Math.max(now - previous, driver) < DUPLICATE;
        }

        private void expire(long now) {
            if (last != null && now - last >= DjLink.STALE_MS * MS) reset();
        }

        /** Least-squares tick period over at most one beat, so one late tick has little weight. */
        private Double tempo(long now) {
            int count = ticks.size();
            if (count <= MIN_INTERVALS || now - ticks.getLast() >= DjLink.STALE_MS * MS) return null;
            double middle = (count - 1) / 2.0, weighted = 0, squares = 0;
            long first = ticks.getFirst();
            int i = 0;
            for (long tick : ticks) {
                double x = i++ - middle;
                weighted += x * (tick - first);
                squares += x * x;
            }
            double bpm = 60_000_000_000.0 * squares / (PPQN * weighted);
            return DjLink.validTempo(bpm) ? bpm : null;
        }

        @Override synchronized SourceState snapshot(long now) {
            expire(now);
            Double bpm = tempo(now);
            Double phase = bpm != null && current != null && now - ticks.getLast() <= GAP
                ? current / (double)PPQN : null;
            var capabilities = new ArrayList<String>();
            if (!transport.equals("unknown")) capabilities.add("transport");
            if (bpm != null) capabilities.add("tempo");
            if (phase != null) capabilities.add("phase");
            return source("midi:live", "midi", "MIDI Clock", capabilities, now, bpm, phase, transport, null);
        }
    }

    /** Xone:96 on MIDI channel 16. See docs/xone-midi.md for note groups and selectors. */
    static final class Mixer extends MidiDecoder {
        private final Integer[] values = new Integer[6];
        private final Map<Integer, Integer> notes = new LinkedHashMap<>();

        // Each source selector has four consecutive notes. PHONES 2 uses one group of nine.
        static int selector(int note) {
            if (note < 0x13) return -1;
            return note < 0x2b ? (note - 0x13) / 4 : 6;
        }

        @Override synchronized void reset() {
            super.reset();
            Arrays.fill(values, null);
            notes.clear();
        }

        @Override synchronized void receive(byte[] bytes, long now, long stamp) {
            if (bytes.length != 3 || bytes[1] < 0 || bytes[2] < 0) return;
            int status = bytes[0] & 255, control = bytes[1], value = bytes[2];
            if (status == 0xbf) {
                if (control > 5 || control == 4) return;
                values[control] = value;
            } else if (status == 0x9f || status == 0x8f) {
                if (control > 0x33) return;
                if (status == 0x8f) value = 0;
                if (value != 0 && value != 127) return;
                int group = selector(control);
                // A new rotary position supersedes the last one even if its Note Off was missed.
                if (group >= 0 && value == 127)
                    notes.keySet().removeIf(note -> selector(note) == group);
                notes.put(control, value);
            } else return;
            observed(now);
        }

        @Override synchronized SourceState snapshot(long now) {
            return source("xone", "mixer", "Xone:96", last == null ? List.of() : List.of("controls"), now,
                null, null, "unknown",
                new SourceState.Controls(values[0], values[1], values[2], values[3], values[5], notes));
        }
    }
}
