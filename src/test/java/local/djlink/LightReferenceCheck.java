package local.djlink;

import com.google.gson.JsonObject;
import org.deepsymmetry.beatlink.CdjStatus;
import java.nio.ByteBuffer;
import javax.sound.midi.ShortMessage;
import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.InetAddress;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicLong;
import java.util.concurrent.atomic.AtomicReference;

import static local.djlink.PlayerNetworkCheck.*;
import static local.djlink.RegressionCheck.*;

/** Operator requests, decoded player packets and virtual sources on one deterministic clock. */
final class LightReferenceCheck {
    private static final long MS = 1_000_000L;
    private static final String LOCALHOST = "127.0.0.1";
    private static final String API = "/api/reference";

    static void run(Path root) throws Exception {
        requests(root);
        players(root);
        seek(root);
        for (boolean bridge : List.of(false, true)) {
            midi(root, bridge);
            link(root, bridge);
        }
        phaseSafety();
        externalTransfer(root);
        ambiguity(root);
        System.out.println("OK — session-bound light reference, concurrent edits, exclusive MIDI/OSC and phase taps.");
    }

    private static JsonObject request(DjLink app, String path, String body, int expected) throws Exception {
        var e = new Exchange(path, body == null ? "GET" : "POST", body == null ? "" : body, LOCALHOST);
        app.http(e);
        var result = DjLink.JSON.fromJson(e.output.toString(StandardCharsets.UTF_8), JsonObject.class);
        assert e.code == expected : e.code + " " + result;
        if (path.equals(API) && expected == 200)
            assert result.getAsJsonArray("decks").get(0).getAsJsonObject().has("transportRevision")
                : "Transferring tempo must not invalidate timecode on the next render";
        if (expected != 200) assert result.size() == 1 && !result.get("error").getAsString().isBlank();
        return result;
    }

    static JsonObject choose(DjLink app, SourceState source, boolean locked, long revision, int code) throws Exception {
        return request(app, API, DjLink.JSON.toJson(new LightReference(source == null ? "" : source.id(),
            source == null ? "" : source.sessionId(), locked, revision)), code);
    }

    private static SourceState source(DjLink app, String id) {
        return ((List<?>)app.state().get("sources")).stream().map(SourceState.class::cast)
            .filter(s -> s.id().equals(id)).findFirst().orElseThrow();
    }

    private static void check(JsonObject state, SourceState choice, boolean lock, long revision, int deck, double bpm) {
        var ref = state.getAsJsonObject("lightReference");
        assert ref.size() == 5 && ref.get("locked").getAsBoolean() == lock;
        assert ref.get("id").getAsString().equals(choice == null ? "" : choice.id());
        assert ref.get("sessionId").getAsString().equals(choice == null ? "" : choice.sessionId());
        assert ref.get("revision").getAsLong() == revision && ref.get("active").getAsBoolean() == (bpm > 0);
        if (choice != null) assert state.get("referenceId").getAsString().equals(choice.id());
        assert state.get("selectedDeck").getAsInt() == deck;
        assert bpm == 0 ? state.get("outputBpm").isJsonNull() : Math.abs(state.get("outputBpm").getAsDouble() - bpm) < .001;
    }

    private static void requests(Path root) throws Exception {
        var now = new AtomicLong(10_000 * MS);
        var app = app(root, now);
        var pool = Executors.newFixedThreadPool(2);
        try {
            String body = DjLink.JSON.toJson(LightReference.FOLLOW);
            for (int i = 0; i < 5; i++) {
                var e = new Exchange(API, "POST", body, i == 0 ? "192.0.2.1" : LOCALHOST);
                if (i == 1) e.request.set("Host", "other:8080");
                if (i == 2) e.request.set("Origin", "http://other:8080");
                if (i == 3) e.request.remove("Host");
                if (i == 4) e.request.set("Content-Type", "text/plain");
                app.http(e);
                assert e.code == (i == 4 ? 400 : 403);
            }
            for (String invalid : List.of("null", "", "{}", "[]", "x".repeat(4097), body + "{}", "{/*bad*/" + body.substring(1),
                body.replace("false", "true"), body.replace("false", "0"), body.replace("false", "\"false\""),
                body.replace("0", "-1"), body.replace("0", "1.5"), body.replace("0", "\"0\""),
                body.replace("\"id\":\"\"", "\"id\":null"), body.replaceFirst("\"\"", "\"cdj:1\""),
                body.replace("\"id\"", "\"id\":\"\",\"id\""), body.replace("\"id\"", "\"extra\":1,\"id\"")))
                request(app, API, invalid, 400);
            check(request(app, "/api/state", null, 200), null, false, 0, 0, 0);
            request(app, API, body.replace("\"id\":\"\"", "\"id\":\"missing\"")
                .replace("\"sessionId\":\"\"", "\"sessionId\":\"unknown\""), 409);
            app.selectNetwork(LOCAL);
            app.acceptStatus(status(88, 120, now.get()));
            var az = source(app, "xdj-az:1");
            var first = request(app, "/api/settings", "{\"deck\":1}", 200);
            check(first, null, false, 1, 1, 120);
            choose(app, az, false, 0, 409);
            var change = DjLink.JSON.toJson(new LightReference(az.id(), az.sessionId(), false, 1));
            var a = new Exchange(API, "POST", change, LOCALHOST);
            var b = new Exchange(API, "POST", change, LOCALHOST);
            var one = pool.submit(() -> { app.http(a); return a.code; });
            var two = pool.submit(() -> { app.http(b); return b.code; });
            assert (one.get() == 200 && two.get() == 409) || (one.get() == 409 && two.get() == 200);
            check(request(app, "/api/state", null, 200), az, false, 2, 1, 120);
            assert !app.settings.osc && app.midiReceiver == null && !app.clockRunning;
        } finally { pool.shutdownNow(); close(app); }
    }

    private static void players(Path root) throws Exception {
        var now = new AtomicLong(20_000 * MS);
        var app = app(root, now);
        var az = player("XDJ-AZ", 1, 21);
        var cdj = player("CDJ-3000", 5, 15);
        var replacement = player("CDJ-3000X", 5, 25);
        var receiver = new TestMidiReceiver();
        var schedule = new ClockSchedule();
        try {
            app.selectNetwork(PlayerNetwork.discover(List.of(az, cdj), ""));
            app.acceptStatus(playing(az, 1, 125, true, now.get()));
            app.acceptStatus(playing(cdj, 1, 150, false, now.get()));
            var master = source(app, "xdj-az:1");
            var other = source(app, "cdj:5");
            app.settings.midiMode = "both";
            app.midiReceiver = receiver;
            app.clockStep(schedule, now.get());
            app.acceptBeat(pulse(az, 125, now.get()));
            check(choose(app, other, true, 0, 200), other, true, 1, 5, 150);
            assert !app.clockRunning && app.deck(1, now.get()).get("master").equals(true);
            app.clockStep(schedule, now.get());
            assert app.sentClock == 1 : "Two MIDI ticks at the same instant across a transfer";
            app.clockStep(schedule, now.get() + MS);
            assert app.sentClock == 1 : "Premature tick just after transfer";
            app.acceptBeat(pulse(cdj, 150, now.addAndGet(8 * MS)));
            assert app.sentBeat == 1 : "Two decks reported one boundary";
            app.clockStep(schedule, now.get());
            assert app.sentClock == 1 : "A new beat anchor must also respect the transfer guard";
            app.clockStep(schedule, now.addAndGet(17 * MS));
            assert app.sentClock == 2 : "The new clock must resume";
            app.acceptBeat(pulse(az, 125, now.addAndGet(200 * MS)));
            app.acceptBeat(pulse(cdj, 150, now.addAndGet(200 * MS)));
            assert app.sentBeat == 2 && schedule.source.deck() == 5;
            choose(app, master, false, 1, 409);
            choose(app, null, false, 1, 409);
            var settings = request(app, "/api/settings", "{\"deck\":1,\"note\":65,\"midiMode\":\"both\"}", 200);
            check(settings, other, true, 1, 5, 150);
            assert app.settings.deck == 0 && app.settings.note == 65 && app.clockRunning;
            app.selectNetwork(PlayerNetwork.discover(List.of(az, cdj, replacement), ""));
            check(request(app, "/api/state", null, 200), other, true, 1, 5, 0);
            assert !app.clockRunning;
            app.selectNetwork(PlayerNetwork.discover(List.of(az, replacement), ""));
            app.acceptStatus(playing(replacement, 1, 140, false, now.get()));
            app.acceptBeat(pulse(replacement, 140, now.addAndGet(200 * MS)));
            assert app.clockStep(schedule, now.get()) == 0 && app.sentBeat == 2;
            check(choose(app, other, false, 1, 200), other, false, 2, 5, 0);
            choose(app, other, true, 2, 409);
            check(choose(app, null, false, 2, 200), null, false, 3, 1, 125);
            app.clockStep(schedule, now.get());
            check(choose(app, master, true, 3, 200), master, true, 4, 1, 125);
            check(choose(app, master, false, 4, 200), master, false, 5, 1, 125);
            assert app.clockRunning && Collections.frequency(receiver.attempts, ShortMessage.START) == 3;
            now.addAndGet(2000 * MS);
            check(request(app, "/api/state", null, 200), master, false, 5, 1, 0);
            app.acceptBeat(pulse(az, 125, now.get()));
            assert app.sentBeat == 2;
        } finally { close(app); }
    }

    private static CdjStatus atBeat(CdjStatus original, int beat) {
        byte[] bytes = original.getPacketBytes();
        ByteBuffer.wrap(bytes).putInt(0xa0, beat);
        return new CdjStatus(new DatagramPacket(bytes, bytes.length, original.getAddress(), 50002)) {
            @Override public long getTimestamp() { return original.getTimestamp(); }
        };
    }

    private static void seek(Path root) throws Exception {
        var now = new AtomicLong(20_000 * MS);
        var app = app(root, now);
        var cdj = player("CDJ-3000", 1, 15);
        try {
            app.selectNetwork(PlayerNetwork.discover(List.of(cdj), ""));
            app.acceptStatus(atBeat(playing(cdj, 1, 120, true, now.get()), 1));
            app.acceptBeat(pulse(cdj, 120, 1, now.get()));
            assert source(app, "cdj:1").phase() != null;
            app.acceptStatus(atBeat(playing(cdj, 1, 120, true, now.addAndGet(60 * MS)), 17));
            assert source(app, "cdj:1").phase() == null : "Seek by whole bars retained an old phase";
            app.acceptBeat(pulse(cdj, 120, 2, now.addAndGet(180 * MS)));
            assert source(app, "cdj:1").phase() != null;
            app.acceptStatus(atBeat(playing(cdj, 1, 120, true, now.addAndGet(80 * MS)), 2));
            assert source(app, "cdj:1").phase() == null : "Backward jump retained an old phase";
        } finally { close(app); }
    }

    private static SourceState viaBridge(SourceState direct, long now) {
        return StageProtocol.Reading.from(direct, now, direct.sessionId()).observation("bridge:stage", "tls", now, 0);
    }

    private static void midi(Path root, boolean bridge) throws Exception {
        var now = new AtomicLong(30_000 * MS);
        var decoder = new MidiDecoder.Clock();
        SourceState.Input input = time -> bridge ? viaBridge(decoder.snapshot(time), time) : decoder.snapshot(time);
        var app = new DjLink(root, ref -> null, now::get, input);
        var receiver = new TestMidiReceiver();
        var schedule = new ClockSchedule();
        try {
            var tick = new byte[]{(byte)0xf8};
            var start = new byte[]{(byte)0xfa};
            for (int i = 0; i < 24; i++) decoder.receive(tick, now.addAndGet(20 * MS), -1);
            choose(app, input.snapshot(now.get()), false, 0, 409); // Clock without Start
            decoder.receive(start, now.get(), -1);
            app.settings.midiMode = "tap";
            app.midiReceiver = receiver;
            var selected = input.snapshot(now.get());
            check(choose(app, selected, false, 0, 200), selected, false, 1, 0, 125);
            for (int i = 0; i < 49; i++) {
                decoder.receive(tick, now.addAndGet(20 * MS), -1);
                app.clockStep(schedule, now.get());
                app.clockStep(schedule, now.get());
                assert app.sentBeat == i / 24 && app.sentClock == 0;
            }
            assert receiver.attempts.equals(List.of(ShortMessage.NOTE_ON, ShortMessage.NOTE_OFF,
                ShortMessage.NOTE_ON, ShortMessage.NOTE_OFF));
            decoder.receive(new byte[]{(byte)0xfc}, now.get(), -1);
            check(request(app, "/api/state", null, 200), selected, false, 1, 0, 0);
            app.clockStep(schedule, now.get());
            decoder.receive(start, now.addAndGet(20 * MS), -1);
            decoder.receive(tick, now.get(), -1);
            app.clockStep(schedule, now.get());
            assert app.sentBeat == 2 : "No tap on the initial phase";
            now.addAndGet(2000 * MS);
            check(request(app, "/api/state", null, 200), selected, false, 1, 0, 0);
            decoder.receive(start, now.get(), -1);
            for (int i = 0; i < 25; i++) decoder.receive(tick, now.addAndGet(20 * MS), -1);
            assert !selected.sessionId().equals(input.snapshot(now.get()).sessionId());
            assert app.outputTempo(now.get()) == 0 && app.sentBeat == 2;
        } finally { close(app); }
    }

    private static SourceState linkSample(long time, long seq, Double phase, String transport) {
        return new SourceState("link:session", "link", "Ableton Link", "session", "direct",
            List.of("tempo", "transport", "phase"), true, time / MS, 0L, seq, 120., phase, transport,
            null, null, null, false, 2);
    }

    private static void link(Path root, boolean bridge) throws Exception {
        var now = new AtomicLong(40_000 * MS);
        var sample = new AtomicReference<>(linkSample(now.get(), 1, .80, "playing"));
        SourceState.Input input = time -> bridge ? viaBridge(sample.get(), time) : sample.get();
        var app = new DjLink(root, ref -> null, now::get, input);
        var receiver = new TestMidiReceiver();
        var schedule = new ClockSchedule();
        try (var osc = new DatagramSocket(0, InetAddress.getByName(LOCALHOST))) {
            osc.setSoTimeout(1000);
            app.selectNetwork(LOCAL);
            app.acceptStatus(status(88, 130, now.get()));
            app.settings.osc = true;
            app.settings.oscPort = osc.getLocalPort();
            app.settings.midiMode = "both";
            app.midiReceiver = receiver;
            var selected = input.snapshot(now.get());
            check(choose(app, selected, true, 0, 200), selected, true, 1, 0, 120);
            assert app.deck(1, now.get()).get("master").equals(true);
            var bpm = request(app, "/api/bpm", null, 200);
            assert bpm.get("deck").getAsInt() == 0 && bpm.get("bpm").getAsDouble() == 120;
            app.clockStep(schedule, now.get());
            app.acceptBeat(beat(1, 130, 0, 2, now.get()));
            app.selectNetwork(PlayerNetwork.EMPTY);
            assert app.clockRunning && app.sentBeat == 0 && app.sentOsc == 0;
            sample.set(linkSample(now.addAndGet(100 * MS), 2, .0, "playing"));
            for (int i = 0; i < 20; i++) app.clockStep(schedule, now.get());
            assert app.sentBeat == 1 && app.sentClock == 2 && schedule.anchor == now.get();
            app.oscTick();
            for (var expected : List.of(DjLink.oscMessage("/djlink/playing", 1), DjLink.oscMessage("/djlink/bpm", 120f),
                DjLink.oscMessage("/djlink/deck", 0))) {
                var packet = new DatagramPacket(new byte[256], 256);
                osc.receive(packet);
                assert Arrays.equals(Arrays.copyOf(packet.getData(), packet.getLength()), expected);
            }
            assert app.sentOsc == 3 : "No bar number available on Link";
            sample.set(linkSample(now.addAndGet(100 * MS), 3, .9, "playing"));
            app.clockStep(schedule, now.get());
            sample.set(linkSample(now.addAndGet(600 * MS), 4, .1, "playing"));
            app.clockStep(schedule, now.get());
            assert app.sentBeat == 1 && app.sentClock == 4 : "No catch-up burst";
            sample.set(linkSample(now.addAndGet(100 * MS), 5, .9, "playing"));
            app.clockStep(schedule, now.get());
            sample.set(linkSample(now.addAndGet(50 * MS), 6, null, "playing"));
            app.clockStep(schedule, now.get());
            sample.set(linkSample(now.addAndGet(50 * MS), 7, .1, "playing"));
            app.clockStep(schedule, now.get());
            assert app.sentBeat == 1 && app.clockRunning : "Missing phase breaks the tap chain";
            sample.set(linkSample(now.addAndGet(50 * MS), 8, .2, "unknown"));
            app.clockStep(schedule, now.get());
            assert !app.clockRunning && receiver.attempts.get(receiver.attempts.size() - 1) == ShortMessage.STOP;
            check(request(app, "/api/state", null, 200), selected, true, 1, 0, 0);
            choose(app, selected, false, 1, 200);
            choose(app, selected, true, 2, 409);
        } finally { close(app); }
    }

    private static void phaseSafety() {
        var beats = new ExternalBeats();
        long t = 42_000 * MS;
        assert beats.crossing(linkSample(t, 1, .9, "playing"), t) == null;
        assert beats.crossing(linkSample(t + 50 * MS, 1, .0, "playing"), t + 50 * MS) == null;
        assert beats.crossing(linkSample(t + 50 * MS, 2, .0, "playing"), t + 50 * MS) == t + 50 * MS;
        assert beats.crossing(linkSample(t + 60 * MS, 3, .98, "playing"), t + 60 * MS) == null;
        assert beats.crossing(linkSample(t + 70 * MS, 4, .0, "playing"), t + 70 * MS) == null : "Phase bounce";
        assert beats.crossing(linkSample(t + 500 * MS, 5, .99, "playing"), t + 500 * MS) == null;
        assert beats.crossing(linkSample(t + 550 * MS, 6, .7, "playing"), t + 550 * MS) == null : "Seek";
        var late = new StageProtocol.Reading("link", "s", 7, true, 151L, 120., .0, "playing", null, false, 1);
        assert beats.crossing(late.observation("bridge:stage", "tls", t + 700 * MS, 0), t + 700 * MS) == null;
    }

    private static void externalTransfer(Path root) throws Exception {
        var now = new AtomicLong(45_000 * MS);
        var reading = new AtomicReference<>(linkSample(now.get(), 1, .80, "playing"));
        var app = new DjLink(root, ref -> null, now::get, time -> reading.get(), time -> viaBridge(reading.get(), time));
        var receiver = new TestMidiReceiver();
        var schedule = new ClockSchedule();
        try {
            var direct = reading.get();
            var remote = viaBridge(direct, now.get());
            app.settings.midiMode = "both";
            app.midiReceiver = receiver;
            choose(app, direct, false, 0, 200);
            app.clockStep(schedule, now.get());
            // Although both external sources use deck zero, a transfer must reset the phase history.
            reading.set(linkSample(now.addAndGet(100 * MS), 2, .0, "playing"));
            choose(app, remote, false, 1, 200);
            app.clockStep(schedule, now.get());
            assert app.sentBeat == 0 && app.clockRunning;
            assert Collections.frequency(receiver.attempts, ShortMessage.STOP) == 1;
            assert Collections.frequency(receiver.attempts, ShortMessage.START) == 2;
            reading.set(linkSample(now.addAndGet(400 * MS), 3, .8, "playing"));
            app.clockStep(schedule, now.get());
            choose(app, remote, true, 2, 200);
            reading.set(linkSample(now.addAndGet(100 * MS), 4, .0, "playing"));
            app.clockStep(schedule, now.get());
            assert app.sentBeat == 1 && Collections.frequency(receiver.attempts, ShortMessage.START) == 2;
            choose(app, remote, false, 3, 200);
            choose(app, direct, true, 4, 200);
            app.clockStep(schedule, now.get());
            assert app.sentBeat == 1;
            reading.set(linkSample(now.addAndGet(400 * MS), 5, .8, "playing"));
            app.clockStep(schedule, now.get());
            reading.set(linkSample(now.addAndGet(100 * MS), 6, .0, "playing"));
            app.clockStep(schedule, now.get());
            assert app.sentBeat == 2;
            app.selectNetwork(LOCAL);
            app.acceptStatus(status(88, 125, now.get()));
            choose(app, direct, false, 5, 200);
            choose(app, null, false, 6, 200);
            app.acceptBeat(beat(1, 125, 0, 2, now.addAndGet(5 * MS)));
            assert app.sentBeat == 2 : "A player and Link reported the same beat";
            app.acceptBeat(beat(1, 125, 0, 3, now.addAndGet(480 * MS)));
            assert app.sentBeat == 3;
        } finally { close(app); }
    }

    private static void ambiguity(Path root) throws Exception {
        var now = new AtomicLong(50_000 * MS);
        var link = linkSample(now.get(), 1, .9, "playing");
        var mixer = new MidiDecoder.Mixer().snapshot(now.get());
        var other = new AtomicReference<>(mixer);
        var app = new DjLink(root, ref -> null, now::get, time -> link, time -> other.get());
        try {
            choose(app, mixer, false, 0, 409);
            choose(app, link, false, 0, 200);
            other.set(link);
            check(request(app, "/api/state", null, 200), link, false, 1, 0, 0);
            choose(app, link, true, 1, 409);
        } finally { close(app); }
    }
}
