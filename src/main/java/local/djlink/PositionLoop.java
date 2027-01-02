package local.djlink;

import java.util.ArrayDeque;

/**
 * Estimates loop bounds from repeated precise positions, for display only. Not thread-safe.
 * Feed it solely while the deck reports a loop in continuous forward playback; any doubt clears it.
 */
final class PositionLoop {
    private static final long MAX_GAP_NS = 50_000_000L; // Packets come about every 30 ms: one loss is a gap.
    private static final double JITTER_MS = 12;
    private static final double MIN_LENGTH_MS = 50;
    private static final int MIN_WRAPS = 3, MAX_WRAPS = 8;

    /** One jump back, then the positions seen until the next one. */
    private static final class Lap {
        final double length, earliestStart, latestEnd;
        long min, max;

        Lap(long before, long after, double moved) {
            length = before + moved - after;
            earliestStart = after - moved;
            latestEnd = before + moved;
            min = after;
            max = before;
        }
    }

    private final ArrayDeque<Lap> laps = new ArrayDeque<>();
    private boolean started;
    private long lastAt, lastPosition;
    private double lastPitch;

    void reset() {
        laps.clear();
        started = false;
    }

    void observe(long atNs, long positionMs, double pitchMultiplier) {
        long elapsed = atNs - lastAt;
        if (positionMs < 0 || !Double.isFinite(pitchMultiplier) || pitchMultiplier <= 0
            || (started && elapsed <= 0)) {
            reset();
            return;
        }
        if (started && elapsed <= MAX_GAP_NS) {
            double moved = elapsed / 1e6 * (lastPitch + pitchMultiplier) / 2;
            double missing = lastPosition + moved - positionMs;
            if (Math.abs(missing) <= JITTER_MS) {
                if (!laps.isEmpty()) {
                    Lap lap = laps.getLast();
                    lap.min = Math.min(lap.min, positionMs);
                    lap.max = Math.max(lap.max, positionMs);
                    if (!consistent()) laps.clear();
                }
            } else if (missing >= MIN_LENGTH_MS && positionMs < lastPosition) {
                Lap lap = new Lap(lastPosition, positionMs, moved);
                laps.addLast(lap);
                if (laps.size() > MAX_WRAPS) laps.removeFirst();
                if (!consistent()) { // Hot Cue, moved or resized loop: this jump must prove itself again.
                    laps.clear();
                    laps.addLast(lap);
                }
            } else {
                laps.clear(); // Forward jump, stall, or a loop too short for the packet rate.
            }
        } else {
            laps.clear();
        }
        started = true;
        lastAt = atNs;
        lastPosition = positionMs;
        lastPitch = pitchMultiplier;
    }

    /** Estimated {start, end, 0}, or null without enough recent and coherent repetitions. */
    long[] bounds(long nowNs) {
        long age = nowNs - lastAt;
        if (!started || age < 0 || age > MAX_GAP_NS || laps.size() < MIN_WRAPS) return null;
        long min = min(), max = max();
        double length = Math.max(max - min, laps.stream().mapToDouble(l -> l.length).average().orElseThrow());
        // Seeing over half the loop excludes several short laps hidden between two packets.
        if (max - min <= length / 2 + 2) return null;
        // The true start lies between these limits; packets alone cannot narrow it further.
        double low = Math.max(earliestStart(), max - length);
        double high = Math.min(min, latestEnd() - length);
        double start = Math.max(Math.max(0, max - length), Math.min(min, (low + high) / 2));
        return new long[]{Math.round(start), Math.round(start + length), 0};
    }

    private boolean consistent() {
        double shortest = laps.stream().mapToDouble(l -> l.length).min().orElseThrow();
        double longest = laps.stream().mapToDouble(l -> l.length).max().orElseThrow();
        return longest - shortest <= JITTER_MS
            && min() >= earliestStart() - JITTER_MS && max() <= latestEnd() + JITTER_MS
            && max() - min() <= shortest + JITTER_MS;
    }

    private long min() { return laps.stream().mapToLong(l -> l.min).min().orElseThrow(); }
    private long max() { return laps.stream().mapToLong(l -> l.max).max().orElseThrow(); }
    private double earliestStart() { return laps.stream().mapToDouble(l -> l.earliestStart).max().orElseThrow(); }
    private double latestEnd() { return laps.stream().mapToDouble(l -> l.latestEnd).min().orElseThrow(); }
}
