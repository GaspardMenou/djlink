package local.djlink;

import javax.sound.midi.ShortMessage;
import java.util.ArrayList;
import java.util.List;

/** Clock and control messages from the deterministic fixture only, never from a MIDI port. */
final class SimulatedMidi {
    private static final long MS = 1_000_000L;

    static final class Clock {
        private long sequence, session, tickCount;
        private Long last, tick;
        private Double bpm;
        private String transport = "unknown";

        void disconnect() {
            last = tick = null;
            sequence = tickCount = 0;
            bpm = null;
            transport = "unknown";
        }

        void receive(long now, int message) {
            expire(now);
            if (last == null) session++;
            if (message == ShortMessage.TIMING_CLOCK) {
                if (tick != null) {
                    if (now <= tick) return;
                    double measured = 60_000_000_000.0 / (24 * (now - tick));
                    bpm = DjLink.validTempo(measured) ? measured : null;
                }
                tick = now;
                if (transport.equals("playing")) tickCount++;
            } else if (message == ShortMessage.START) {
                transport = "playing";
                tickCount = 0;
            } else if (message == ShortMessage.STOP) transport = "stopped";
            else if (message == ShortMessage.CONTINUE) transport = "playing";
            else throw new AssertionError(message);
            last = now;
            sequence++;
        }

        private void expire(long now) {
            if (last != null && now - last >= DjLink.STALE_MS * MS) disconnect();
        }

        SourceState snapshot(long now) {
            expire(now);
            var capabilities = new ArrayList<String>();
            if (!transport.equals("unknown")) capabilities.add("transport");
            if (bpm != null) capabilities.add("tempo");
            Double phase = null;
            if (transport.equals("playing") && tickCount > 0 && bpm != null) {
                phase = ((tickCount - 1) % 24) / 24.0;
                capabilities.add("phase");
            }
            return new SourceState("midi:live", "midi", "Live MIDI", "clock-" + session, "simulation",
                capabilities, last != null, last == null ? null : last / MS, last == null ? null : (now - last) / MS,
                sequence, bpm, phase, transport, null, null, null);
        }
    }

    static final class Mixer {
        private Long last;
        private Integer fader, crossfader;
        private long sequence, session;

        void receive(long now, byte[] bytes) {
            if (last == null) session++;
            assert bytes.length == 3 && (bytes[0] & 255) == 0xbf;
            switch (bytes[1]) {
                case 0 -> fader = (int)bytes[2];
                case 5 -> crossfader = (int)bytes[2];
                default -> throw new AssertionError(bytes[1]);
            }
            last = now;
            sequence++;
        }

        void disconnect() { fader = crossfader = null; last = null; sequence = 0; }

        SourceState snapshot(long now) {
            return new SourceState("xone", "mixer", "Xone:96", "mixer-" + session, "simulation",
                last == null ? List.of() : List.of("controls"), last != null,
                last == null ? null : last / MS, last == null ? null : (now - last) / MS,
                sequence, null, null, "unknown", null, null, new SourceState.Controls(fader, crossfader));
        }
    }
}
