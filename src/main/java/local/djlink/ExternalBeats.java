package local.djlink;

/** Consumed only by the MIDI worker. No interpolation through missing input or catch-up taps. */
final class ExternalBeats {
    private SourceState previous;
    private long lastTap;
    private boolean tapped;

    void reset() {
        previous = null;
        tapped = false;
    }

    /** Return the estimated beat boundary only on a plausible, newly observed phase wrap. */
    Long crossing(SourceState sample, long now) {
        if (sample == null || sample.phase() == null || !(sample.phase() >= 0 && sample.phase() < 1)
            || sample.ageMs() > LinkInput.PHASE_MS || !sample.capabilities().contains("phase")) {
            previous = null;
            return null;
        }
        SourceState before = previous;
        if (before != null && sample.sequence() <= before.sequence()) return null;
        previous = sample;
        if (before == null || sample.phase() >= before.phase()) return null;

        double periodMs = 60_000.0 / sample.bpm();
        long elapsed = sample.observedMs() - before.observedMs();
        double advance = (1 + sample.phase() - before.phase()) * periodMs;
        // Allow one MIDI tick of quantization and modest polling jitter. A seek or a gap
        // of a whole beat cannot establish which boundary was crossed.
        if (elapsed <= 0 || elapsed > LinkInput.PHASE_MS || elapsed >= periodMs
            || Math.abs(advance - elapsed) > Math.max(25, periodMs / 24 + 5)) return null;
        double lateMs = sample.ageMs() + sample.phase() * periodMs;
        if (lateMs > LinkInput.PHASE_MS || lateMs >= periodMs
            || (tapped && now - lastTap < periodMs * 500_000)) return null;
        tapped = true;
        lastTap = now;
        return now - Math.round(lateMs * 1_000_000);
    }
}
