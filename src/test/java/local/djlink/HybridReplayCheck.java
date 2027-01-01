package local.djlink;

import java.net.InetAddress;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicLong;

/** Replay the lot 0 inputs through the CDJ engine and two isolated, virtual MIDI inputs.
 * No driver, server, clock scheduler or output receiver is started. */
final class HybridReplayCheck {
    private static final long MS = 1_000_000L;

    static void run(Path root, List<HybridFixture.Row> rows) throws Exception {
        var time = new AtomicLong();
        DjLink app = RegressionCheck.app(root, time);
        var address = InetAddress.getLoopbackAddress();
        app.selectNetwork(PlayerNetwork.replay(address.getHostAddress(), 4));
        var live = new SimulatedMidi.Clock();
        var mixer = new SimulatedMidi.Mixer();
        String selected = null;
        String firstSession = null;
        int next = 0;
        try {
            for (long ms = 0; ms <= 8000; ms += 50) {
                while (next < rows.size() && rows.get(next).receivedNanos() <= ms * MS) {
                    var row = rows.get(next++);
                    long now = row.receivedNanos();
                    time.set(now);
                    switch (row.event()) {
                        case "packet" -> ReplayExport.apply(app, new ReplayExport.Packet(next, now, row.kind(),
                            row.deck(), row.bytes(), null), now, address, Map.of());
                        case "midi" -> {
                            if (row.source().equals("xone")) mixer.receive(now, HexFormat.of().parseHex(row.bytes()));
                            else live.receive(now, Integer.parseInt(row.bytes(), 16));
                        }
                        case "select" -> selected = row.source();
                        case "disconnect" -> {
                            if (row.source().equals("xone")) mixer.disconnect();
                            else live.disconnect();
                        }
                        default -> throw new AssertionError(row.event());
                    }
                }
                time.set(ms * MS);
                var state = app.state();
                List<SourceState> sources = new ArrayList<>();
                for (Object player : (List<?>)state.get("sources")) sources.add((SourceState)player);
                var clock = live.snapshot(time.get());
                var xone = mixer.snapshot(time.get());
                sources.add(clock);
                sources.add(xone);
                assert sources.size() == 4 && sources.stream().map(SourceState::id).distinct().count() == 4;
                assert state.get("referenceId").equals("cdj:1") && state.get("outputBpm").equals(150.0);
                assert !app.settings.osc && app.midiReceiver == null && !app.clockRunning;
                assert app.sentClock == 0 && app.sentBeat == 0 && app.sentOsc == 0;
                // Preview routing must not change the CDJ master or the physical output settings.
                var reference = SourceState.reference(sources, selected);
                if (ms < 2100 || ms >= 7800) assert reference != null && reference.bpm() == 150;
                else if (ms < 3500 || (ms >= 4000 && ms < 4500))
                    assert reference == clock && !reference.id().equals("cdj:1");
                else assert reference == null : "No fallback on stop, loss or unknown transport";

                if (ms == 500) firstSession = clock.sessionId();
                if (ms < 1250 || ms >= 4500) assert clock.transport().equals("unknown");
                if (ms >= 3500 && ms < 4000) assert clock.transport().equals("stopped") && clock.phase() == null;
                if (ms == 2000 || ms == 7500) assert Math.abs(clock.bpm() - 148) < .001;
                if (ms == 3000) assert Math.abs(clock.bpm() - 132) < .001 && clock.phase() != null;
                if (ms >= 4500 && ms < 7000) assert !clock.fresh() && clock.bpm() == null && clock.phase() == null;
                if (ms >= 7000) assert !clock.sessionId().equals(firstSession);
                if (ms < 500 || ms >= 5000) assert xone.controls().fader1() == null;
                else assert xone.controls().fader1() == (ms < 1500 ? 0 : 127);
                if (ms >= 2000 && ms < 5000) assert xone.controls().crossfader() == 64;
                assert xone.bpm() == null && xone.transport().equals("unknown");
            }
            assert next == rows.size() && app.received.get() == 84;
            assert !live.snapshot(time.get() + DjLink.STALE_MS * MS).fresh() : "Silent clock must expire";
            assert SourceState.reference(List.of(), selected) == null;
            System.out.println("OK — two CDJs + MIDI + Xone, reference, stop, loss and clock-only recovery.");
        } finally { RegressionCheck.close(app); }
    }
}
