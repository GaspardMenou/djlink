package local.djlink;

import org.deepsymmetry.beatlink.DeviceUpdate;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HexFormat;
import java.util.List;
import java.util.concurrent.atomic.AtomicLong;

import static local.djlink.PlayerNetworkCheck.*;
import static local.djlink.RegressionCheck.*;

/** Synthetic stage inputs only. ReplayExport v1 must still read the CDJ subset. */
final class HybridFixture {
    private static final long MS = 1_000_000L;
    private static final String LIVE = "midi:live";
    record Row(long receivedNanos, String event, String source, String bytes,
                       String kind, Integer deck) { }

    private static Row packet(DeviceUpdate update, String kind) {
        int n = update.getDeviceNumber();
        return new Row(update.getTimestamp(), "packet", "cdj:" + n,
            HexFormat.of().formatHex(update.getPacketBytes()), kind, n);
    }

    private static void ticks(List<Row> rows, long startMs, long endMs, int bpm) {
        for (int i = 0; ; i++) {
            // Round absolute tick times so fractional periods do not accumulate drift.
            long time = startMs * MS + Math.round(i * 60_000_000_000.0 / (24 * bpm));
            if (time >= endMs * MS) return;
            rows.add(new Row(time, "midi", LIVE, "f8", null, null));
        }
    }

    private static List<Row> scenario() throws Exception {
        List<Row> rows = new ArrayList<>();
        var first = player("CDJ-3000", 1, 11);
        var second = player("CDJ-3000X", 2, 12);
        for (int i = 0; i <= 20; i++) {
            long time = i * 400 * MS;
            rows.add(packet(playing(first, 1, 150, true, time), "status"));
            rows.add(packet(playing(second, 1, 150, false, time), "status"));
            rows.add(packet(pulse(first, 150, i % 4 + 1, time), "beat"));
            rows.add(packet(pulse(second, 150, i % 4 + 1, time), "beat"));
        }

        // Clock alone, Start, tempo change, Stop with continuing clock, Continue, loss.
        ticks(rows, 0, 1250, 148);
        rows.add(new Row(1250 * MS, "midi", LIVE, "fa", null, null));
        ticks(rows, 1250, 2500, 148);
        ticks(rows, 2500, 4500, 132);
        rows.add(new Row(3500 * MS, "midi", LIVE, "fc", null, null));
        rows.add(new Row(4000 * MS, "midi", LIVE, "fb", null, null));
        rows.add(new Row(4500 * MS, "disconnect", LIVE, null, null, null));
        ticks(rows, 7000, 8000, 148); // No transport after reconnect.

        // Xone:96 channel 16, fader 1 at zero, then open, crossfader mid-travel.
        rows.add(new Row(500 * MS, "midi", "xone", "bf0000", null, null));
        rows.add(new Row(1500 * MS, "midi", "xone", "bf007f", null, null));
        rows.add(new Row(2000 * MS, "midi", "xone", "bf0540", null, null));
        rows.add(new Row(5000 * MS, "disconnect", "xone", null, null, null));
        rows.add(new Row(0, "select", "cdj:1", null, null, null));
        rows.add(new Row(2100 * MS, "select", LIVE, null, null, null));
        rows.add(new Row(7800 * MS, "select", "cdj:1", null, null, null));
        rows.sort(Comparator.comparingLong(Row::receivedNanos));
        return rows;
    }

    static void check(Path file) throws Exception {
        List<Row> rows = scenario();
        Files.write(file, rows.stream().map(DjLink.JSON::toJson).toList());
        var decoded = Files.readAllLines(file).stream().map(line -> DjLink.JSON.fromJson(line, Row.class)).toList();
        HybridReplayCheck.run(file.getParent(), decoded);
        var controls = decoded.stream().filter(r -> !r.event.equals("packet") && !"f8".equals(r.bytes))
            .map(r -> r.receivedNanos / MS + " " + r.source + " " + (r.bytes == null ? r.event : r.bytes))
            .toList();
        assert controls.equals(List.of(
            "0 cdj:1 select", "500 xone bf0000", "1250 midi:live fa", "1500 xone bf007f",
            "2000 xone bf0540", "2100 midi:live select", "3500 midi:live fc", "4000 midi:live fb",
            "4500 midi:live disconnect", "5000 xone disconnect", "7800 cdj:1 select")) : controls;
        for (int start : List.of(0, 1250, 2500, 7000)) {
            var ticks = rows.stream().filter(r -> "f8".equals(r.bytes) && r.receivedNanos >= start * MS)
                .limit(25).toList();
            long quarter = ticks.get(24).receivedNanos - ticks.get(0).receivedNanos;
            assert Math.abs(60_000_000_000.0 / quarter - (start == 2500 ? 132 : 148)) < 0.001;
        }
        assert rows.stream().noneMatch(r -> LIVE.equals(r.source) && r.event.equals("midi")
            && r.receivedNanos >= 4500 * MS && r.receivedNanos < 7000 * MS);
        var frames = ReplayExport.replay(file, 1).frames();
        assert frames.size() == 81;
        for (var frame : frames) {
            var state = frame.state();
            assert state.get("selectedDeck").getAsInt() == 1 && state.get("outputBpm").getAsDouble() == 150;
            assert !state.get("midiActive").getAsBoolean() && !state.get("settings").getAsJsonObject().get("osc").getAsBoolean();
            var decks = state.getAsJsonArray("decks");
            assert decks.get(0).getAsJsonObject().get("model").getAsString().equals("CDJ-3000");
            assert decks.get(1).getAsJsonObject().get("model").getAsString().equals("CDJ-3000X");
        }
        assert frames.get(80).state().get("received").getAsInt() == 84;
        System.out.println("OK — synthetic MIDI timing and CDJ-only replay of hybrid fixture.");
    }

    // Keep the lot 0 probes visible as a quick check. Never open a hardware MIDI port.
    public static void main(String[] args) throws Exception {
        if (!HybridFixture.class.desiredAssertionStatus()) throw new IllegalStateException("Use java -ea");
        Path file = Path.of("target/hybrid.jsonl");
        check(file);
        System.out.println(file);
        var now = new AtomicLong(10_000_000_000L);
        var app = app(file.getParent(), now);
        try {
            app.selectNetwork(LOCAL);
            app.settings.midiMode = "tap";
            app.midiReceiver = new TestMidiReceiver();
            app.acceptStatus(status(88, 120, now.get()));
            var beat = beat(1, 120, 0, 1, now.get());
            app.acceptBeat(beat);
            app.acceptBeat(beat);
            assert app.sentBeat == 1;
            System.out.println("Tap count for one beat delivered twice: " + app.sentBeat);
            app.acceptStatus(status(1, 88, 126, false, 1, 7, 1, now.addAndGet(100 * MS)));
            assert app.outputTempo(now.get()) == 0;
            app.acceptStatus(status(88, 126, now.addAndGet(100 * MS)));
            assert app.outputTempo(now.get()) == 126;
            System.out.println("Resume at 126 BPM, last beat 120 BPM (200 ms old): " + app.outputTempo(now.get()));
            System.out.println("After beat expiry: " + app.outputTempo(now.addAndGet(1800 * MS)));
        } finally { close(app); }
    }
}
