package local.djlink;

import org.deepsymmetry.beatlink.Beat;
import org.deepsymmetry.beatlink.CdjStatus;

import javax.sound.midi.ShortMessage;
import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.InetAddress;
import java.net.SocketTimeoutException;
import java.nio.file.Path;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicLong;

import static local.djlink.PlayerNetworkCheck.*;
import static local.djlink.RegressionCheck.*;

/** Deterministic checks for beat deduplication, ordering, loops and pause/resume invalidation. */
final class BeatCheck {
    private static final long MS = 1_000_000L;

    static void run(Path root) throws Exception {
        hybridFixtureCases(root);
        deduplicationAndOrdering(root);
        generationAndDeckIsolation(root);
        pauseResumeAndDelayedBeats(root);
        System.out.println("OK — beat deduplication, out-of-order rejection, loop beats and pause/resume invalidation.");
    }

    private static byte[] receiveOsc(DatagramSocket socket) throws Exception {
        byte[] buffer = new byte[256];
        DatagramPacket packet = new DatagramPacket(buffer, buffer.length);
        socket.receive(packet);
        return Arrays.copyOf(buffer, packet.getLength());
    }

    private static void assertNoOsc(DatagramSocket socket) throws Exception {
        int previous = socket.getSoTimeout();
        socket.setSoTimeout(30);
        try {
            byte[] buffer = new byte[256];
            socket.receive(new DatagramPacket(buffer, buffer.length));
            throw new AssertionError("Unexpected OSC datagram received");
        } catch (SocketTimeoutException expected) {
        } finally {
            socket.setSoTimeout(previous);
        }
    }

    private static long capturedBeatCount(DjLink app) {
        return app.networkEvents.stream().filter(e -> "beat".equals(e.get("kind"))).count();
    }

    /** Exact two lot-0 anomalies reproduced in HybridFixture.main, asserted deterministically. */
    static void hybridFixtureCases(Path root) throws Exception {
        AtomicLong now = new AtomicLong(10_000 * MS);
        DjLink app = app(root.resolve("beat-hybrid"), now);
        TestMidiReceiver midi = new TestMidiReceiver();
        try (DatagramSocket osc = new DatagramSocket(0, InetAddress.getByName("127.0.0.1"))) {
            osc.setSoTimeout(1000);
            app.selectNetwork(LOCAL);
            app.settings.midiMode = "tap";
            app.settings.osc = true;
            app.settings.oscHost = "127.0.0.1";
            app.settings.oscPort = osc.getLocalPort();
            app.midiReceiver = midi;

            app.acceptStatus(status(88, 120, now.get()));
            Beat first = beat(1, 120, 0, 1, now.get());
            app.acceptBeat(first);
            app.acceptBeat(first);
            assert app.sentBeat == 1 : "Same beat delivered twice must emit a single MIDI tap";
            assert app.sentOsc == 1 : "Same beat delivered twice must emit a single OSC beat";
            assert midi.attempts.equals(List.of(ShortMessage.NOTE_ON, ShortMessage.NOTE_OFF));
            assert Arrays.equals(receiveOsc(osc), DjLink.oscMessage("/djlink/beat", 1));
            assertNoOsc(osc);

            app.acceptStatus(status(1, 88, 126, false, 1, 7, 1, now.addAndGet(100 * MS)));
            assert app.outputTempo(now.get()) == 0;
            assert app.outputSource(now.get(), app.settings).beatTime() == 0;
            assert !app.beats.containsKey(1) && !app.beatTimes.containsKey(1);

            app.acceptStatus(status(88, 126, now.addAndGet(100 * MS)));
            assert app.outputTempo(now.get()) == 126.0 : "Resume must use new tempo immediately, not stale pre-pause beat";
            assert app.outputSource(now.get(), app.settings).beatTime() == 0 : "Resume must clear stale beat anchor";
            assert app.deck(1, now.get()).get("bpm").equals(126.0);
            assert app.deck(1, now.get()).get("beatAt") == null;
            assert app.outputTempo(now.addAndGet(1800 * MS)) == 126.0;
        } finally { close(app); }
    }

    /** Same-timestamp, close network duplicates, out-of-order rejection, loop preservation, raw diagnostic/capture counts. */
    static void deduplicationAndOrdering(Path root) throws Exception {
        AtomicLong now = new AtomicLong(20_000 * MS);
        DjLink app = app(root.resolve("beat-dedup"), now);
        TestMidiReceiver midi = new TestMidiReceiver();
        try (DatagramSocket osc = new DatagramSocket(0, InetAddress.getByName("127.0.0.1"))) {
            osc.setSoTimeout(1000);
            app.selectNetwork(LOCAL);
            app.captureUntil = Long.MAX_VALUE;
            app.settings.midiMode = "tap";
            app.settings.osc = true;
            app.settings.oscHost = "127.0.0.1";
            app.settings.oscPort = osc.getLocalPort();
            app.midiReceiver = midi;

            long t0 = now.get();
            app.acceptStatus(status(88, 120, t0));
            app.acceptBeat(beat(1, 120, 0, 1, t0));
            // Exact same timestamp with a distinct Beat object.
            app.acceptBeat(beat(1, 120, 0, 1, t0));
            // Very close network duplicates (5 ms and 25 ms later).
            now.set(t0 + 5 * MS);
            app.acceptBeat(beat(1, 120, 0, 1, now.get()));
            now.set(t0 + 25 * MS);
            app.acceptBeat(beat(1, 120, 0, 1, now.get()));
            // Out-of-order beat with earlier timestamp and different phase/tempo.
            app.acceptBeat(beat(1, 124, 0, 4, t0 - 10 * MS));

            assert app.sentBeat == 1 && app.sentOsc == 1;
            assert midi.attempts.equals(List.of(ShortMessage.NOTE_ON, ShortMessage.NOTE_OFF));
            assert Arrays.equals(receiveOsc(osc), DjLink.oscMessage("/djlink/beat", 1));
            assertNoOsc(osc);
            assert app.beatTimes.get(1).equals(t0) : "Duplicates/out-of-order must not move the beat anchor";
            assert app.received.get() == 6 : "Count the status and all five received beats";
            assert capturedBeatCount(app) == 5 : "Raw capture must retain every beat packet";
            Map<String, Object> stats = app.diagnostics.get(1).snapshot(now.get());
            assert stats.get("beatCount").equals(5L) : "Raw diagnostic beat count must not be degraded";
            assert stats.get("lateBeats").equals(0L) && stats.get("beatMaxGapMs").equals(0L);

            // Legitimate same-phase beats in a 1-beat loop at 150 BPM (400 ms apart).
            long loopStart = t0 + 400 * MS;
            now.set(loopStart);
            app.acceptStatus(status(88, 150, loopStart));
            for (int i = 0; i < 3; i++) {
                long ts = loopStart + i * 400 * MS;
                now.set(ts);
                app.acceptBeat(beat(1, 150, 0, 1, ts));
                assert Arrays.equals(receiveOsc(osc), DjLink.oscMessage("/djlink/beat", 1));
            }
            assert app.sentBeat == 4 && app.sentOsc == 4 : "Same-phase beats in a 1-beat loop must all be emitted";
            assert app.beatTimes.get(1).equals(loopStart + 800 * MS);

            // Out-of-order beat after normal progression must be ignored without corrupting lateBeats.
            long latest = loopStart + 800 * MS;
            app.acceptBeat(beat(1, 150, 0, 2, latest - 50 * MS));
            assert app.sentBeat == 4 && app.sentOsc == 4;
            assert app.beatTimes.get(1).equals(latest);
            assertNoOsc(osc);

            // Legitimate 1/2-beat loop (200 ms at 150 BPM) and fast 400 BPM 1-beat loop (150 ms).
            now.set(latest + 200 * MS);
            app.acceptBeat(beat(1, 150, 0, 1, now.get()));
            assert Arrays.equals(receiveOsc(osc), DjLink.oscMessage("/djlink/beat", 1));
            assert app.sentBeat == 5 && app.sentOsc == 5;

            now.addAndGet(150 * MS);
            app.acceptStatus(status(88, 400, now.get()));
            app.acceptBeat(beat(1, 400, 0, 1, now.get()));
            assert Arrays.equals(receiveOsc(osc), DjLink.oscMessage("/djlink/beat", 1));
            now.addAndGet(150 * MS);
            app.acceptBeat(beat(1, 400, 0, 1, now.get()));
            assert Arrays.equals(receiveOsc(osc), DjLink.oscMessage("/djlink/beat", 1));
            assert app.sentBeat == 7 && app.sentOsc == 7 : "Fast 400 BPM 1-beat loop must preserve same-phase beats";

            // Confirm diagnostics raw count and clean gap tracking (no false late beats).
            assert capturedBeatCount(app) == 12;
            stats = app.diagnostics.get(1).snapshot(now.get());
            assert stats.get("beatCount").equals(12L);
            assert stats.get("lateBeats").equals(0L) && stats.get("beatPhaseSkipsEstimate").equals(0L);
        } finally { close(app); }
    }

    /** Deduplication and ordering are scoped per deck and per source generation. */
    static void generationAndDeckIsolation(Path root) throws Exception {
        AtomicLong now = new AtomicLong(30_000 * MS);
        DjLink app = app(root.resolve("beat-gen"), now);
        TestMidiReceiver midi = new TestMidiReceiver();
        try {
            var cdj5 = player("CDJ-3000", 5, 15);
            var cdj6 = player("CDJ-3000X", 6, 16);
            var cdj6Replacement = player("CDJ-3000X", 6, 26);
            app.selectNetwork(PlayerNetwork.discover(List.of(cdj5, cdj6), ""));
            app.settings.midiMode = "tap";
            app.midiReceiver = midi;

            long t0 = now.get();
            app.acceptStatus(playing(cdj5, 5, 150, true, t0));
            app.acceptStatus(playing(cdj6, 6, 150, false, t0));
            // Same timestamp & phase on two different decks must both be accepted independently.
            app.acceptBeat(pulse(cdj5, 150, 1, t0));
            app.acceptBeat(pulse(cdj6, 150, 1, t0));
            assert app.beats.get(5).getTimestamp() == t0 && app.beats.get(6).getTimestamp() == t0;
            assert app.sentBeat == 1;

            // Duplicate on deck 5 is dropped, while deck 6's close duplicate is also dropped independently.
            app.acceptBeat(pulse(cdj5, 150, 1, t0 + 10 * MS));
            app.acceptBeat(pulse(cdj6, 150, 1, t0 + 10 * MS));
            assert app.beatTimes.get(5) == t0 && app.beatTimes.get(6) == t0;
            assert app.sentBeat == 1;

            // Replace deck 6 with a new physical player (new generation on deck 6, deck 5 unchanged).
            app.selectNetwork(PlayerNetwork.discover(List.of(cdj5, cdj6Replacement), ""));
            now.set(t0 + 20 * MS);
            app.acceptStatus(playing(cdj6Replacement, 6, 150, false, now.get()));
            // Within 50 ms of the old deck 6 beat, same phase/bpm, but new generation -> accepted.
            app.acceptBeat(pulse(cdj6Replacement, 150, 1, now.get()));
            assert app.beatTimes.get(6) == t0 + 20 * MS : "New deck generation must accept its own beat immediately";
            // Deck 5 is still in its original generation -> still deduplicates within window.
            app.acceptBeat(pulse(cdj5, 150, 1, now.get()));
            assert app.beatTimes.get(5) == t0 && app.sentBeat == 1;

            // Full network disconnect/reconnect rotates global generation.
            app.selectNetwork(PlayerNetwork.EMPTY);
            app.selectNetwork(LOCAL);
            app.acceptStatus(status(88, 120, now.get()));
            app.acceptBeat(beat(1, 120, 0, 1, now.get()));
            assert app.sentBeat == 2;
            app.selectNetwork(PlayerNetwork.EMPTY);
            app.selectNetwork(LOCAL);
            now.addAndGet(5 * MS);
            app.acceptStatus(status(88, 120, now.get()));
            app.acceptBeat(beat(1, 120, 0, 1, now.get()));
            assert app.sentBeat == 3 : "Reconnect generation must not be suppressed by previous generation beat";
        } finally { close(app); }
    }

    /** Pause then resume on same track: invalidate stale tempo/anchor, reject beats during pause and delayed beats. */
    static void pauseResumeAndDelayedBeats(Path root) throws Exception {
        AtomicLong now = new AtomicLong(40_000 * MS);
        DjLink app = app(root.resolve("beat-pause"), now);
        TestMidiReceiver midi = new TestMidiReceiver();
        ClockSchedule schedule = new ClockSchedule();
        try (DatagramSocket osc = new DatagramSocket(0, InetAddress.getByName("127.0.0.1"))) {
            osc.setSoTimeout(1000);
            app.selectNetwork(LOCAL);
            app.captureUntil = Long.MAX_VALUE;
            app.settings.midiMode = "both";
            app.settings.osc = true;
            app.settings.oscHost = "127.0.0.1";
            app.settings.oscPort = osc.getLocalPort();
            app.midiReceiver = midi;

            long t0 = now.get();
            CdjStatus playing120 = status(88, 120, t0);
            app.acceptStatus(playing120);
            // Seed same-track caches to verify pause/resume preserves track metadata and waveform.
            app.knownMetadata.put(1, SelfCheck.metadata(playing120, "Same Track", 88));
            app.requestedWaves.put(1, new DjLink.CachedWave(app.sourceGeneration, DjLink.trackReference(playing120), Map.of("available", true)));
            app.acceptBeat(beat(1, 120, 0, 1, t0));
            assert Arrays.equals(receiveOsc(osc), DjLink.oscMessage("/djlink/beat", 1));
            app.clockStep(schedule, t0);
            assert app.clockRunning && schedule.anchor == t0 && app.sentBeat == 1;

            // Pause same track at t0 + 100 ms (tempo slider moved to 126).
            now.set(t0 + 100 * MS);
            app.acceptStatus(status(1, 88, 126, false, 1, 7, 1, now.get()));
            assert !app.beats.containsKey(1) && !app.beatTimes.containsKey(1);
            assert app.outputTempo(now.get()) == 0 && app.outputSource(now.get(), app.settings).beatTime() == 0;
            assert app.clockStep(schedule, now.get()) == 0 && !app.clockRunning && schedule.anchor == 0;
            assert app.knownMetadata.containsKey(1) && app.requestedWaves.containsKey(1) : "Pause must keep same-track caches";

            // Beat received DURING pause (and a delayed pre-pause beat during pause) must not restore beat state or emit.
            now.set(t0 + 150 * MS);
            app.acceptBeat(beat(1, 120, 0, 2, now.get()));
            app.acceptBeat(beat(1, 120, 0, 2, t0 + 50 * MS));
            assert !app.beats.containsKey(1) && !app.beatTimes.containsKey(1);
            assert app.sentBeat == 1 && app.sentOsc == 1;
            assertNoOsc(osc);
            assert app.diagnostics.get(1).snapshot(now.get()).get("beatAgeMs") == null;

            // Resume same track at t0 + 200 ms at 126 BPM.
            long resumeAt = t0 + 200 * MS;
            now.set(resumeAt);
            app.acceptStatus(status(88, 126, resumeAt));
            assert app.outputTempo(resumeAt) == 126.0;
            assert app.outputSource(resumeAt, app.settings).beatTime() == 0L;
            assert app.deck(1, resumeAt).get("bpm").equals(126.0) && app.deck(1, resumeAt).get("beatAt") == null;
            assert app.clockStep(schedule, resumeAt) > 0 && app.clockRunning;
            assert schedule.anchor == 0 : "Clock must not re-anchor to a pre-pause beat";
            assert schedule.period == Math.round(60_000_000_000.0 / 126 / 24);
            assert Collections.frequency(midi.attempts, ShortMessage.START) == 2;
            assert Collections.frequency(midi.attempts, ShortMessage.STOP) == 1;

            // Delayed beats with timestamps before resume (pre-pause, at pause, during pause, just before resume) are rejected.
            now.set(resumeAt + 40 * MS);
            app.acceptBeat(beat(1, 120, 0, 2, t0 + 50 * MS));
            app.acceptBeat(beat(1, 120, 0, 2, t0 + 100 * MS));
            app.acceptBeat(beat(1, 120, 0, 2, t0 + 150 * MS));
            app.acceptBeat(beat(1, 120, 0, 2, resumeAt - 1 * MS));
            assert !app.beats.containsKey(1) && !app.beatTimes.containsKey(1);
            assert app.outputTempo(now.get()) == 126.0;
            assert app.sentBeat == 1 && app.sentOsc == 1;
            assertNoOsc(osc);

            // First legitimate post-resume beat updates anchor, emits tap + OSC, and does not count pause as lateBeat.
            long firstAfterResume = resumeAt + 100 * MS;
            now.set(firstAfterResume);
            app.acceptBeat(beat(1, 126, 0, 1, firstAfterResume));
            assert app.beats.containsKey(1) && app.beatTimes.get(1).equals(firstAfterResume);
            assert app.sentBeat == 2 && app.sentOsc == 2;
            assert Arrays.equals(receiveOsc(osc), DjLink.oscMessage("/djlink/beat", 1));
            app.clockStep(schedule, firstAfterResume);
            assert schedule.anchor == firstAfterResume;
            assert app.diagnostics.get(1).snapshot(now.get()).get("lateBeats").equals(0L);
            assert capturedBeatCount(app) == 8;
            assert app.diagnostics.get(1).snapshot(now.get()).get("beatCount").equals(8L);

            // Quick pause + resume (< 50 ms) without intermediate clockStep still clears stale tempo/anchor
            // and accepts a fresh post-resume beat with the same phase/tempo right at resume.
            long quickPause = firstAfterResume + 10 * MS;
            long quickResume = firstAfterResume + 20 * MS;
            now.set(quickPause);
            app.acceptStatus(status(1, 88, 130, false, 1, 7, 1, quickPause));
            now.set(quickResume);
            app.acceptStatus(status(88, 130, quickResume));
            assert app.outputTempo(quickResume) == 130.0 && app.outputSource(quickResume, app.settings).beatTime() == 0;
            app.acceptBeat(beat(1, 126, 0, 1, quickResume));
            assert app.sentBeat == 3 && app.sentOsc == 3;
            assert Arrays.equals(receiveOsc(osc), DjLink.oscMessage("/djlink/beat", 1));
            assert app.beatTimes.get(1).equals(quickResume);
        } finally { close(app); }
    }
}
