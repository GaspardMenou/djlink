package local.djlink;

import org.deepsymmetry.beatlink.CdjStatus;
import org.deepsymmetry.beatlink.PrecisePosition;
import org.deepsymmetry.beatlink.Util;
import org.deepsymmetry.beatlink.data.TrackPositionUpdate;

import java.util.concurrent.TimeUnit;

/** Per physical deck, under DjLink.inputLock. Independent of tempo and beat selection. */
final class DeckTransport {
    private static final long GAP_NS = 500_000_000L;
    private static final long SEEK_TOLERANCE_MS = 50; // TimeFinder's default interpolation tolerance.
    private long revision;
    private long notBefore = Long.MIN_VALUE;
    private boolean statusLost, positionLost, stalled;
    private long lastMove;
    private PrecisePosition sample;

    long revision() { return revision; }

    private void advance() {
        revision = (revision + 1) & ((1L << 53) - 1); // JavaScript safe integer, even after wrap.
    }

    void reset(long at) {
        advance();
        notBefore = Math.max(notBefore, at);
        sample = null;
        statusLost = positionLost = stalled = false;
    }

    void expire(CdjStatus status, long now) {
        if (status != null && !statusLost && !DjLink.fresh(status, now)) {
            reset(now);
            statusLost = true;
        }
        if (sample != null && !positionLost && now - sample.getTimestamp() > GAP_NS) {
            advance();
            positionLost = true;
        }
    }

    void status(CdjStatus before, CdjStatus after, long now, boolean trackChanged, boolean jumped) {
        expire(before, now);
        if (before == null || statusLost || trackChanged || jumped
            || after.getTimestamp() - before.getTimestamp() > GAP_NS
            || before.isPlaying() != after.isPlaying() || before.getPlayState1() != after.getPlayState1()
            || before.isPlayingBackwards() != after.isPlayingBackwards()
            || (before.getPlayState3() == CdjStatus.PlayState3.SLIPPING)
                != (after.getPlayState3() == CdjStatus.PlayState3.SLIPPING)) {
            reset(after.getTimestamp());
        }
    }

    // TimeFinder sets precise even on later *beat* estimates. Keep the original packets
    // feeding TimeFinder so neither those beats nor the polling rate can mask a gap or seek.
    void accept(PrecisePosition next, CdjStatus status) {
        long at = next.getTimestamp();
        if (at < notBefore || !DjLink.fresh(status, at) || status.getRekordboxId() == 0
            || (sample != null && at <= sample.getTimestamp())) return;
        expire(status, at);
        if (next.getPlaybackPosition() < 0) {
            if (!positionLost) advance();
            positionLost = true;
            notBefore = at;
            sample = null;
            return;
        }
        // A fresh packet is not necessarily fresh motion. Compare the raw positions
        // before interpolating, including changes too short for the browser to observe.
        if (sample != null && status.isPlaying() && next.getPlaybackPosition() == sample.getPlaybackPosition()) {
            if (!stalled && at - lastMove >= GAP_NS) {
                advance();
                stalled = true;
            }
            sample = next;
            return;
        }
        boolean backward = sample != null && !status.isPlayingBackwards()
            && next.getPlaybackPosition() < sample.getPlaybackPosition();
        if (positionLost || stalled || backward || (sample != null && Math.abs(next.getPlaybackPosition() - project(status, at))
                > (status.isPlaying() ? SEEK_TOLERANCE_MS : 0))) {
            reset(at);
        }
        lastMove = at;
        sample = next;
    }

    private long project(CdjStatus status, long now) {
        long elapsed = TimeUnit.NANOSECONDS.toMillis(now - sample.getTimestamp());
        long moved = status.isPlaying() ? Math.round(elapsed * Util.pitchToMultiplier(sample.getPitch())) : 0;
        return sample.getPlaybackPosition() + (status.isPlayingBackwards() ? -moved : moved);
    }

    record Position(long value, boolean reverse, Long ageMs, Long sampleMs) { }

    Position precise(CdjStatus status, long now) {
        if (sample == null || stalled || now < sample.getTimestamp() || !DjLink.fresh(sample, now)) return null;
        long value = project(status, now);
        return value < 0 ? null : new Position(value, status.isPlayingBackwards(),
            TimeUnit.NANOSECONDS.toMillis(now - sample.getTimestamp()), TimeUnit.NANOSECONDS.toMillis(sample.getTimestamp()));
    }

    Position estimate(TrackPositionUpdate p, long now) {
        if (p == null || p.precise || p.timestamp < notBefore || now < p.timestamp
            || now - p.timestamp >= DjLink.STALE_MS * 1_000_000L) return null;
        // Interpolate the same immutable update we checked, as in TimeFinder.getTimeFor.
        long moved = p.playing ? Math.round(p.pitch * TimeUnit.NANOSECONDS.toMillis(now - p.timestamp)) : 0;
        long value = p.milliseconds + (p.reverse ? -moved : moved);
        return value < 0 ? null : new Position(value, p.reverse, null, null);
    }
}
