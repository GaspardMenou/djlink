package local.djlink;

import com.sun.net.httpserver.*;
import org.deepsymmetry.beatlink.*;
import org.deepsymmetry.beatlink.data.*;
import org.deepsymmetry.beatlink.dbserver.*;
import javax.sound.midi.*;
import java.io.*;
import java.net.*;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.nio.file.attribute.PosixFilePermission;
import java.time.LocalDate;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.*;

final class RegressionCheck {
    static final PlayerNetwork LOCAL = PlayerNetwork.replay("127.0.0.1", 4);
    static CdjStatus status(int deck, int id, int bpm, boolean playing, int player, int slot, int type, long now) throws Exception {
        byte[] p = SelfCheck.status(deck, playing, deck == 1).getPacketBytes();
        p[0x28] = (byte)player; p[0x29] = (byte)slot; p[0x2a] = (byte)type;
        ByteBuffer.wrap(p).putInt(0x2c, id).putShort(0x92, (short)(bpm * 100));
        return new CdjStatus(new DatagramPacket(p, p.length, InetAddress.getByName("127.0.0.1"), 50002)) {
            @Override public long getTimestamp() { return now; }
        };
    }
    static CdjStatus status(int id, int bpm, long now) throws Exception { return status(1, id, bpm, true, 1, 7, 1, now); }
    static CdjStatus master(CdjStatus original, boolean master) {
        return announcement(original, 0x10, master, 0xff);
    }
    static CdjStatus announcement(CdjStatus original, int format, boolean master, int yieldingTo) {
        byte[] bytes = original.getPacketBytes();
        bytes[10] = (byte)format;
        bytes[0x89] = (byte)(master ? bytes[0x89] | 0x20 : bytes[0x89] & ~0x20);
        bytes[CdjStatus.MASTER_HAND_OFF] = (byte)yieldingTo;
        return new CdjStatus(new DatagramPacket(bytes, bytes.length, original.getAddress(), 50002)) {
            @Override public long getTimestamp() { return original.getTimestamp(); }
        };
    }
    static Beat beat(int deck, int bpm, double pitch, int phase, long now) throws Exception {
        byte[] p = new byte[96];
        System.arraycopy(HexFormat.of().parseHex("5173707431576d4a4f4c28"), 0, p, 0, 11);
        p[0x21] = (byte)deck; p[0x5c] = (byte)phase;
        ByteBuffer.wrap(p).putInt(0x54, (int)Math.round(0x100000 * (1 + pitch / 100)))
            .putShort(0x5a, (short)(bpm * 100)).putInt(0x24, 60_000 / bpm);
        return new Beat(new DatagramPacket(p, p.length, InetAddress.getByName("127.0.0.1"), 50001)) {
            @Override public long getTimestamp() { return now; }
        };
    }
    static DjLink app(Path logs, AtomicLong now) throws Exception { return new DjLink(logs, ref -> null, now::get); }
    static void close(DjLink app) { app.closed = true; app.oscSocket.close(); }
    static WaveformDetail wave(DataReference ref) {
        return new WaveformDetail(ref, ByteBuffer.wrap(new byte[25_001]), WaveformFinder.WaveformStyle.BLUE);
    }
    static void run() throws Exception {
        Path root = Files.createTempDirectory("djlink-check-");
        try {
            PlayerNetworkCheck.run(root);
            SourceStateCheck.run(root);
            LightReferenceCheck.run(root);
            BeatCheck.run(root);
            DeckTransportCheck.run(root);
            MidiInputsCheck.run();
            HybridFixture.check(root.resolve("hybrid.jsonl"));
            clock(root); statusPriority(root); masterHandoff(root); loopReports(root); midiFailure(root); outputLoopback(root);
            tracks(root); waveforms(root); waveformBands(root); diagnostics(); capturesAndLogs(root); replayExport(root); http(root);
        } finally {
            try (var files = Files.walk(root)) {
                for (Path p : files.sorted(Comparator.reverseOrder()).toList()) Files.deleteIfExists(p);
            }
        }
        System.out.println("OK — clock cadence, track resets, background waves, capture loss, retention and HTTP authorization.");
    }

    static void loopReports(Path root) throws Exception {
        AtomicLong now = new AtomicLong(10_000_000_000L);
        DjLink app = app(root, now);
        try {
            app.selectNetwork(LOCAL);
            byte[] data = status(1, 88, 120, true, 1, 14, 6, now.get()).getPacketBytes();
            app.captureUntil = Long.MAX_VALUE;
            app.acceptStatus(new CdjStatus(new DatagramPacket(data, 292, InetAddress.getByName("127.0.0.1"), 50002)));
            data[0x7b] = 4;
            data[0x9d] = 0x0b;
            for (int length : new int[]{292, 512, 512}) {
                if (length == 512) ByteBuffer.wrap(data).putInt(0x1be, 31).putShort(0x1c8, (short)4);
                CdjStatus update = new CdjStatus(new DatagramPacket(data, length, InetAddress.getByName("127.0.0.1"), 50002));
                now.set(update.getTimestamp()); app.acceptStatus(update);
                var deck = app.deck(1, now.get());
                assert deck.get("source").equals("BEATPORT_LINK_STREAMING_AZ") && deck.get("trackType").equals("STREAMING");
                if (data[0x7b] == 0x12) {
                    assert deck.get("emergencyLoop").equals(true) && deck.get("loopStart") == null;
                } else if (length == 292) {
                    assert deck.get("looping").equals(true) && deck.get("slipping").equals(true);
                    assert app.loopChanges.get(1).contains(0x7b);
                    assert deck.get("loopSource").equals("status") && deck.get("loopEnd") == null;
                } else {
                    assert deck.get("loopSource").equals("player") && deck.get("loopStart").equals(0L);
                    assert deck.get("loopEnd").equals(2031L) && deck.get("loopBeats").equals(4L);
                    data[0x7b] = 0x12;
                }
            }
        } finally { close(app); }
    }

    static void clock(Path root) throws Exception {
        long start = 10_000_000_000L, period = Math.round(60_000_000_000.0 / 120 / 24);
        AtomicLong now = new AtomicLong(start);
        DjLink app = app(root.resolve("clock"), now);
        List<Integer> messages = new ArrayList<>();
        app.midiReceiver = new Receiver() {
            public void send(MidiMessage message, long timestamp) { messages.add(message.getStatus()); }
            public void close() { }
        };
        app.selectNetwork(LOCAL);
        ClockSchedule schedule = new ClockSchedule();
        try {
            for (int barBeat = 0; barBeat < 12; barBeat++) {
                long anchor = start + barBeat * 500_000_000L;
                now.set(anchor); app.acceptStatus(status(88, 120, anchor));
                app.acceptBeat(beat(1, 120, 0, barBeat % 4 + 1, anchor));
                long before = app.sentClock;
                for (int tick = 0; tick < 24; tick++) {
                    now.set(anchor + tick * period + 100_000);
                    app.clockStep(schedule, now.get());
                }
                assert app.sentClock - before == 24 : "Every complete beat must emit 24 clocks despite small wake delays";
            }
            long boundary = start + 12 * 500_000_000L;
            now.set(boundary + 100_000); app.acceptStatus(status(88, 120, boundary));
            app.clockStep(schedule, now.get());
            long before = app.sentClock;
            app.acceptBeat(beat(1, 120, 0, 1, boundary));
            app.clockStep(schedule, now.get() + 1000);
            assert app.sentClock == before : "A beat callback must not duplicate an already sent boundary tick";
            now.addAndGet(100_000_000); app.clockStep(schedule, now.get());
            assert app.sentClock == before + 1 : "A long stall emits one tick, never a catch-up burst";
            app.clockStep(schedule, now.get());
            assert app.sentClock == before + 1;
            now.addAndGet(200_000_000); app.acceptStatus(status(88, 150, now.get()));
            app.acceptBeat(beat(1, 150, 0, 2, now.get())); app.clockStep(schedule, now.get() + 100_000);
            assert schedule.period == Math.round(60_000_000_000.0 / 150 / 24);
            app.acceptStatus(status(1, 88, 150, false, 1, 7, 1, now.get()));
            assert app.clockStep(schedule, now.get()) == 0 && !app.clockRunning;
            assert messages.get(messages.size() - 1) == ShortMessage.STOP;
            app.acceptStatus(status(88, 120, now.get())); app.clockStep(schedule, now.get());
            now.addAndGet(2_000_000_000L);
            assert app.clockStep(schedule, now.get()) == 0 && !app.clockRunning : "Stale sources stop the clock";
            app.acceptStatus(status(88, 120, now.get())); app.clockStep(schedule, now.get());
            app.settings.midiMode = "tap";
            assert app.clockStep(schedule, now.get()) == 0;
            app.settings.midiMode = "clock"; app.clockStep(schedule, now.get());
            int starts = Collections.frequency(messages, ShortMessage.START);
            app.acceptStatus(status(2, 99, 130, true, 1, 7, 1, now.get())); app.settings.deck = 2;
            app.clockStep(schedule, now.get());
            assert schedule.source.deck() == 2 && Collections.frequency(messages, ShortMessage.START) == starts + 1;
            app.settings.deck = 0;
            app.acceptStatus(master(status(1, 88, 120, true, 1, 7, 1, now.get()), true));
            app.acceptStatus(master(status(2, 99, 130, true, 1, 7, 1, now.get()), false));
            app.clockStep(schedule, now.get()); assert schedule.source.deck() == 1;
            starts = Collections.frequency(messages, ShortMessage.START);
            app.acceptStatus(master(status(1, 88, 120, true, 1, 7, 1, now.get()), false));
            app.acceptStatus(master(status(2, 99, 130, true, 1, 7, 1, now.get()), true));
            app.clockStep(schedule, now.get());
            assert schedule.source.deck() == 2 && Collections.frequency(messages, ShortMessage.START) == starts + 1;
            app.midiReceiver = null;
            assert app.clockStep(schedule, now.get()) == 0 && !app.clockRunning;
            app.selectNetwork(PlayerNetwork.EMPTY); assert !app.clockRunning;
            assert app.clockStep(schedule, now.get()) == 0;
        } finally { close(app); }
    }

    static void statusPriority(Path root) throws Exception {
        long start = 10_000_000_000L, stale = DjLink.STALE_MS * 1_000_000L;
        AtomicLong now = new AtomicLong(start);
        DjLink app = app(root.resolve("status-priority"), now);
        TestMidiReceiver midi = new TestMidiReceiver();
        app.midiReceiver = midi;
        ClockSchedule schedule = new ClockSchedule();
        try {
            app.selectNetwork(LOCAL);
            app.acceptStatus(status(88, 120, start));
            app.acceptStatus(announcement(status(2, 99, 128, true, 1, 7, 1, start), 0x0a, false, 0xff));
            assert app.state().get("lightingMode").equals(true);
            assert app.deck(2, now.get()).get("bpm").equals(128.0) : "Lighting on deck 1 must not hide standard deck 2 status";
            assert app.clockStep(schedule, now.get()) > 0;

            now.set(start + stale - 1_000_000);
            app.acceptStatus(announcement(status(88, 124, now.get()), 0x0a, true, 0xff));
            app.acceptStatus(announcement(status(88, 121, now.get() - 1_000_000), 0x0a, true, 0xff));
            assert app.outputTempo(now.get()) == 120 : "Prefer fresh Lighting on the same deck";
            now.set(start + stale);
            assert app.outputTempo(now.get()) == 124 : "Use the freshest buffered standard status when Lighting expires";
            assert app.state().get("lightingMode").equals(false);
            assert app.clockStep(schedule, now.get()) > 0 && app.clockRunning;
            assert Collections.frequency(midi.attempts, ShortMessage.START) == 1 && !midi.attempts.contains(ShortMessage.STOP);

            now.addAndGet(1_000_000);
            app.acceptStatus(announcement(status(88, 130, now.get()), 0x0a, true, 0xff));
            now.addAndGet(1_000_000);
            app.acceptStatus(status(88, 132, now.get()));
            assert app.outputTempo(now.get()) == 132 && app.state().get("lightingMode").equals(true);

            app.acceptBeat(beat(1, 132, 0, 1, now.get()));
            now.addAndGet(500_000_000);
            app.acceptStatus(announcement(status(89, 134, now.get()), 0x0a, true, 0xff));
            now.addAndGet(stale - 500_000_000);
            assert app.outputTempo(now.get()) == 134 && !app.beats.containsKey(1) : "A fallback track change invalidates old beats";

            app.acceptStatus(status(89, 134, now.get()));
            now.addAndGet(500_000_000);
            app.acceptStatus(announcement(status(90, 136, now.get()), 0x0a, true, 0xff));
            app.selectNetwork(PlayerNetwork.EMPTY);
            app.selectNetwork(LOCAL);
            now.addAndGet(stale);
            assert app.selectedDeck(now.get()) == 0 && !app.state().get("connected").equals(true);
        } finally { close(app); }
    }

    static void masterHandoff(Path root) throws Exception {
        AtomicLong now = new AtomicLong(10_000_000_000L);
        DjLink app = app(root.resolve("master-handoff"), now);
        app.settings.midiMode = "tap";
        app.midiReceiver = new TestMidiReceiver();
        try {
            app.selectNetwork(LOCAL);
            app.acceptStatus(master(status(88, 120, now.get()), true));
            app.acceptStatus(master(status(2, 99, 130, true, 1, 7, 1, now.get()), false));
            assert app.selectedDeck(now.get()) == 1;

            now.addAndGet(100_000_000);
            app.acceptStatus(master(status(2, 99, 130, true, 1, 7, 1, now.get()), true));
            assert app.selectedDeck(now.get()) == 2 && app.outputTempo(now.get()) == 130;
            now.addAndGet(100_000_000);
            app.acceptStatus(master(status(88, 120, now.get()), true));
            assert app.selectedDeck(now.get()) == 2 : "The old repeated master flag cannot reclaim an overlapping handoff";
            assert app.deck(1, now.get()).get("master").equals(false) && app.deck(2, now.get()).get("master").equals(true);
            app.acceptBeat(beat(1, 120, 0, 1, now.get()));
            app.acceptBeat(beat(2, 130, 0, 1, now.get()));
            assert app.sentBeat == 1;

            now.addAndGet(100_000_000);
            app.acceptStatus(announcement(status(2, 99, 130, true, 1, 7, 1, now.get()), 0x10, true, 3));
            app.acceptStatus(master(status(3, 100, 140, true, 1, 7, 1, now.get()), false));
            app.acceptStatus(master(status(4, 101, 150, true, 1, 7, 1, now.get()), true));
            assert app.selectedDeck(now.get()) == 2 : "Cession names a successor but does not confirm it";
            now.addAndGet(100_000_000);
            app.acceptStatus(master(status(3, 100, 140, true, 1, 7, 1, now.get()), true));
            assert app.selectedDeck(now.get()) == 3 && app.outputTempo(now.get()) == 140;

            app.settings.deck = 1;
            assert app.selectedDeck(now.get()) == 1 && app.deck(3, now.get()).get("master").equals(true);
            app.settings.deck = 0;
            now.addAndGet(DjLink.STALE_MS * 1_000_000L);
            assert app.selectedDeck(now.get()) == 0 && app.outputTempo(now.get()) == 0;
        } finally { close(app); }
    }

    static final class TestMidiReceiver implements Receiver {
        final List<Integer> attempts = new ArrayList<>();
        int rejected = -1;
        int closeCount;

        public void send(MidiMessage message, long timestamp) {
            int command = message.getStatus();
            attempts.add(command);
            if (command == rejected) throw new IllegalStateException("Receiver disconnected");
        }

        public void close() { closeCount++; }
    }

    static void midiFailure(Path root) throws Exception {
        AtomicLong now = new AtomicLong(10_000_000_000L);
        DjLink app = app(root.resolve("midi-failure"), now);
        ClockSchedule schedule = new ClockSchedule();
        try {
            app.selectNetwork(LOCAL);
            app.acceptStatus(status(88, 120, now.get()));

            TestMidiReceiver startFailure = new TestMidiReceiver();
            startFailure.rejected = ShortMessage.START;
            app.midiReceiver = startFailure;
            assert app.clockStep(schedule, now.get()) == 0;
            assert app.clockStep(schedule, now.get()) == 0;
            assert startFailure.attempts.equals(List.of(ShortMessage.START)) && startFailure.closeCount == 1;
            Map<String, Object> state = app.state();
            assert state.get("midiActive").equals(false) && state.get("clockRunning").equals(false);
            assert state.get("sentClock").equals(0L) && state.get("outputError").equals("MIDI : Receiver disconnected");

            TestMidiReceiver clock = new TestMidiReceiver();
            app.midiReceiver = clock;
            long next = app.clockStep(schedule, now.get());
            assert app.clockRunning && app.sentClock == 1;
            clock.rejected = ShortMessage.TIMING_CLOCK;
            now.set(next);
            assert app.clockStep(schedule, now.get()) == 0;
            app.stopClock();
            assert app.clockStep(schedule, now.get()) == 0;
            assert clock.attempts.equals(List.of(ShortMessage.START, ShortMessage.TIMING_CLOCK, ShortMessage.TIMING_CLOCK));
            assert clock.closeCount == 1 && app.sentClock == 1 && app.midiReceiver == null && !app.clockRunning;

            app.settings.midiMode = "tap";
            TestMidiReceiver tap = new TestMidiReceiver();
            tap.rejected = ShortMessage.NOTE_OFF;
            app.midiReceiver = tap;
            app.acceptBeat(beat(1, 120, 0, 1, now.get()));
            now.addAndGet(500_000_000);
            app.acceptBeat(beat(1, 120, 0, 2, now.get()));
            assert tap.attempts.equals(List.of(ShortMessage.NOTE_ON, ShortMessage.NOTE_OFF));
            assert tap.closeCount == 1 && app.sentBeat == 0 && app.midiReceiver == null;
        } finally { close(app); }
    }

    static void outputLoopback(Path root) throws Exception {
        AtomicLong now = new AtomicLong(10_000_000_000L);
        DjLink app = app(root.resolve("output"), now);
        List<byte[]> midi = new ArrayList<>();
        AtomicBoolean rejectMidi = new AtomicBoolean();
        app.midiReceiver = new Receiver() {
            public void send(MidiMessage message, long timestamp) {
                if (rejectMidi.get()) throw new IllegalStateException("Receiver disconnected");
                midi.add(message.getMessage().clone());
            }
            public void close() { }
        };
        try (DatagramSocket listener = new DatagramSocket(0, InetAddress.getByName("127.0.0.1"))) {
            listener.setSoTimeout(2000);
            app.settings.osc = true; app.settings.oscHost = "127.0.0.1"; app.settings.oscPort = listener.getLocalPort();
            app.settings.midiMode = "tap"; app.settings.channel = 2; app.settings.note = 60;
            app.selectNetwork(LOCAL); app.acceptStatus(status(88, 120, now.get()));
            app.acceptBeat(beat(1, 120, 0, 3, now.get()));
            byte[] data = new byte[256]; DatagramPacket packet = new DatagramPacket(data, data.length); listener.receive(packet);
            assert Arrays.equals(Arrays.copyOf(data, packet.getLength()), DjLink.oscMessage("/djlink/beat", 3));
            assert midi.size() == 2 && Arrays.equals(midi.get(0), new byte[]{(byte)0x91, 60, 127})
                && Arrays.equals(midi.get(1), new byte[]{(byte)0x81, 60, 0});
            app.oscTick();
            for (var expected : List.of(DjLink.oscMessage("/djlink/playing", 1), DjLink.oscMessage("/djlink/bpm", 120.0f), DjLink.oscMessage("/djlink/deck", 1))) {
                packet = new DatagramPacket(data, data.length); listener.receive(packet);
                assert Arrays.equals(Arrays.copyOf(data, packet.getLength()), expected);
            }
            rejectMidi.set(true);
            now.addAndGet(500_000_000);
            app.acceptBeat(beat(1, 120, 0, 4, now.get()));
            packet = new DatagramPacket(data, data.length); listener.receive(packet);
            assert Arrays.equals(Arrays.copyOf(data, packet.getLength()), DjLink.oscMessage("/djlink/beat", 4));
            assert app.sentBeat == 1 && app.sentOsc == 5 && app.midiReceiver == null;
        } finally { close(app); }
    }

    static String capturePacket(DeviceUpdate update, String kind, Long position) {
        Map<String, Object> row = new LinkedHashMap<>(Map.of("event", "packet", "kind", kind,
            "deck", update.getDeviceNumber(), "receivedNanos", update.getTimestamp(),
            "bytes", HexFormat.of().formatHex(update.getPacketBytes())));
        if (position != null) row.put("position", position);
        return DjLink.JSON.toJson(row);
    }

    static void replayExport(Path root) throws Exception {
        long start = 10_000_000_000L;
        String beat = capturePacket(beat(1, 120, 0, 2, start + 100_000_000), "beat", null);
        Path input = root.resolve("replay.jsonl"), output = root.resolve("replay.json");
        Files.write(input, List.of(
            "{\"event\":\"summary\"}", capturePacket(status(88, 120, start), "status", 1_200L),
            beat, capturePacket(status(88, 120, start + 90_000_000), "status", 1_290L), beat,
            capturePacket(status(99, 135, start + 7_000_000_000L), "status", null)));

        ReplayExport.Recording first = ReplayExport.replay(input, 1);
        assert first.version() == 1 && first.frames().size() == 2;
        assert first.frames().get(0).at() == 0 && first.frames().get(1).at() == 100;
        var state = first.frames().get(1).state();
        assert !state.has("lightReference") && !state.has("referenceId") && !state.has("sources");
        var deck = state.getAsJsonArray("decks").get(0).getAsJsonObject();
        assert !deck.has("positionAgeMs") && !deck.has("positionSampleMs") && !deck.has("transportRevision");
        assert state.get("received").getAsLong() == 3 : "Ignore duplicated capture rows and replay out-of-order rows by packet time";
        assert deck.get("position").getAsLong() == 1290 && deck.get("beat").getAsInt() == 2;
        assert !state.get("midiActive").getAsBoolean() && !state.getAsJsonObject("settings").get("osc").getAsBoolean();

        ReplayExport.export(input, output, 0);
        String json = Files.readString(output);
        assert !json.contains("\"bytes\"") && !json.contains("127.0.0.1") && !json.contains(root.toString());
        ReplayExport.Recording last = DjLink.JSON.fromJson(json, ReplayExport.Recording.class);
        assert last.frames().size() == 1 && last.frames().get(0).state().get("outputBpm").getAsDouble() == 135;
        assert last.frames().get(0).state().getAsJsonArray("decks").get(0).getAsJsonObject().get("position").isJsonNull();
    }

    static void tracks(Path root) throws Exception {
        AtomicLong now = new AtomicLong(10_000_000_000L);
        DjLink app = app(root.resolve("tracks"), now);
        app.selectNetwork(LOCAL);
        try {
            app.acceptStatus(status(88, 120, now.get()));
            now.addAndGet(1000); Beat old = beat(1, 120, 0, 1, now.get()); app.acceptBeat(old);
            assert app.outputTempo(now.get()) == 120;
            int[][] changes = {{89,1,7,1},{89,1,3,1},{89,2,3,1},{89,2,3,2},{0,2,3,2}};
            for (int[] c : changes) {
                CdjStatus prior = app.statuses.get(1);
                app.knownMetadata.put(1, SelfCheck.metadata(prior, "Known", prior.getRekordboxId()));
                var reference = DjLink.trackReference(prior);
                app.requestedWaves.put(1, new DjLink.CachedWave(app.sourceGeneration, reference, Map.of("available", true)));
                DjLink.LoopWindow loop = new DjLink.LoopWindow(); app.loops.put(1, loop);
                now.addAndGet(1000);
                CdjStatus next = status(1, c[0], 140, true, c[1], c[2], c[3], now.get()); app.acceptStatus(next);
                assert !app.beats.containsKey(1) && !app.beatTimes.containsKey(1);
                assert !app.knownMetadata.containsKey(1) && !app.requestedWaves.containsKey(1);
                assert app.loops.get(1) != loop;
                assert app.outputTempo(now.get()) == (c[0] == 0 ? 0 : 140);
                assert app.deck(1, now.get()).get("bpm").equals(140.0);
                app.acceptBeat(old);
                assert !app.beats.containsKey(1) : "A callback received before the track change cannot restore old beats";
                now.addAndGet(1000); app.acceptBeat(beat(1, 140, 0, 1, now.get()));
            }
            now.addAndGet(1000); app.acceptStatus(status(99, 140, now.get()));
            now.addAndGet(1000); Beat same = beat(1, 140, 0, 1, now.get()); app.acceptBeat(same);
            now.addAndGet(1000); app.acceptStatus(status(99, 140, now.get()));
            assert app.beats.get(1) == same : "An ordinary status update retains the current track's beat";
            String generation = app.sourceGeneration; app.selectNetwork(PlayerNetwork.EMPTY); app.selectNetwork(LOCAL);
            assert !generation.equals(app.sourceGeneration) && app.statuses.isEmpty();
        } finally { close(app); }
    }

    static void waveforms(Path root) throws Exception {
        AtomicLong now = new AtomicLong(10_000_000_000L);
        AtomicInteger calls = new AtomicInteger();
        CountDownLatch entered = new CountDownLatch(1), release = new CountDownLatch(1);
        DjLink app = new DjLink(root.resolve("waves"), ref -> {
            if (calls.getAndIncrement() == 0) {
                entered.countDown();
                try { if (!release.await(5, TimeUnit.SECONDS)) throw new AssertionError("Fetch was not released"); }
                catch (InterruptedException e) { throw new RuntimeException(e); }
            }
            return wave(ref);
        }, now::get);
        ExecutorService worker = Executors.newSingleThreadExecutor(), requests = Executors.newFixedThreadPool(8);
        try {
            app.selectNetwork(LOCAL); app.acceptStatus(status(88, 120, now.get()));
            Future<?> fetching = worker.submit(app::waveformTick);
            assert entered.await(1, TimeUnit.SECONDS);
            List<Future<Integer>> responses = new ArrayList<>();
            for (int i = 0; i < 12; i++) {
                String path = i % 3 == 0 ? "/api/state" : i % 3 == 1 ? "/api/settings" : "/api/waveform/1";
                responses.add(requests.submit(() -> {
                    Exchange e = new Exchange(path, path.equals("/api/settings") ? "POST" : "GET", "{}", "127.0.0.1");
                    app.http(e); return e.code;
                }));
            }
            for (Future<Integer> response : responses) assert response.get(1, TimeUnit.SECONDS) == 200;
            assert calls.get() == 1 && app.waveform(1).get("available").equals(false);
            now.addAndGet(1000); app.acceptStatus(status(89, 120, now.get()));
            release.countDown(); fetching.get(1, TimeUnit.SECONDS);
            assert app.waveform(1).get("available").equals(false) : "Old track fetch is discarded";
            app.waveformTick();
            assert app.waveform(1).get("trackId").equals(89L);
            assert ((List<?>)app.waveform(1).get("samples")).size() <= 12_000;
            app.waveformTick(); assert calls.get() == 2 : "Cached data does not refetch";
            String generation = app.sourceGeneration;
            app.selectNetwork(PlayerNetwork.EMPTY); app.selectNetwork(LOCAL); app.acceptStatus(status(89, 120, now.get()));
            assert app.waveform(1).get("available").equals(false);
            app.waveformTick();
            assert !generation.equals(app.waveform(1).get("sourceGeneration"));
            assert calls.get() == 3;
            close(app); app.waveformTick(); assert calls.get() == 3;
        } finally { release.countDown(); worker.shutdownNow(); requests.shutdownNow(); close(app); }
        AtomicInteger failed = new AtomicInteger();
        DjLink retry = new DjLink(root.resolve("retry"), ref -> { failed.incrementAndGet(); return null; }, now::get);
        try {
            retry.selectNetwork(LOCAL); retry.acceptStatus(status(88, 120, now.get())); retry.waveformTick();
            long first = now.get(); now.set(first + 2_999_999_999L);
            retry.acceptStatus(status(88, 120, now.get())); retry.waveformTick(); assert failed.get() == 1;
            now.set(first + 3_000_000_000L); retry.waveformTick(); assert failed.get() == 2;
        } finally { close(retry); }
        CountDownLatch waiting = new CountDownLatch(1), finish = new CountDownLatch(1);
        DjLink switching = new DjLink(root.resolve("switch"), ref -> {
            waiting.countDown();
            try { finish.await(); } catch (InterruptedException e) { throw new RuntimeException(e); }
            return wave(ref);
        }, now::get);
        ExecutorService switchWorker = Executors.newSingleThreadExecutor();
        try {
            switching.selectNetwork(LOCAL); switching.acceptStatus(status(88, 120, now.get()));
            Future<?> fetching = switchWorker.submit(switching::waveformTick);
            assert waiting.await(1, TimeUnit.SECONDS);
            switching.selectNetwork(PlayerNetwork.replay("192.0.2.1", 4)); switching.selectNetwork(LOCAL);
            switching.acceptStatus(status(88, 120, now.get())); finish.countDown(); fetching.get(1, TimeUnit.SECONDS);
            assert switching.waveform(1).get("available").equals(false) : "A to B to A rejects the old device generation";
        } finally { finish.countDown(); switchWorker.shutdownNow(); close(switching); }
    }

    static WaveformDetail wave(DataReference ref, WaveformFinder.WaveformStyle style, int... bytes) {
        byte[] data = new byte[bytes.length];
        for (int i = 0; i < data.length; i++) data[i] = (byte)bytes[i];
        return new WaveformDetail(ref, ByteBuffer.wrap(data), style);
    }
    static void assertRows(Object actual, int[]... expected) {
        assert Arrays.deepEquals(((List<?>)actual).toArray(), expected) : Arrays.deepToString(((List<?>)actual).toArray());
    }

    static void waveformBands(Path root) throws Exception {
        var blue = WaveformFinder.WaveformStyle.BLUE; var rgb = WaveformFinder.WaveformStyle.RGB;
        var three = WaveformFinder.WaveformStyle.THREE_BAND;
        DataReference ref = new DataReference(1, CdjStatus.TrackSourceSlot.USB_SLOT, 88, CdjStatus.TrackType.REKORDBOX);
        // RGB tag: 3 bits per color then 5 bits of height. PWV7 tag: mid, high, low.
        WaveformDetail color = wave(ref, rgb, 0xe0, 0x7c, 0, 0x28);
        int[] native3 = {50, 100, 20, 255, 255, 255};
        WaveformDetail bands = wave(ref, three, native3);

        var plain = DjLink.wavePayload(color, null, "g");
        assert plain.get("bandSource").equals("rgb") && !plain.containsKey("bands") : "RGB colors are not frequency bands";
        assertRows(plain.get("samples"), new int[]{31, 255, 0, 0}, new int[]{10, 0, 0, 0});
        var full = DjLink.wavePayload(color, bands, "g");
        assert full.get("bandSource").equals("three-band");
        assertRows(full.get("bands"), new int[]{2, 5, 2}, new int[]{31, 23, 5});
        assert DjLink.JSON.toJson(full.get("samples")).equals(DjLink.JSON.toJson(plain.get("samples")))
            && full.get("duration").equals(plain.get("duration")) : "Bands are additive";
        var old = DjLink.wavePayload(wave(ref, blue, 31, 1), null, "g");
        assert old.get("bandSource").equals("blue") && !old.containsKey("bands");
        var only = DjLink.wavePayload(bands, null, "g");
        assert only.get("bandSource").equals("three-band");
        assertRows(only.get("samples"), new int[]{5, 242, 170, 60}, new int[]{31, 32, 83, 217});
        assertRows(only.get("bands"), new int[]{2, 5, 2}, new int[]{31, 23, 5});

        // Long tracks: each column keeps the peak of its own half-frames; bands of another length are refused.
        int[] longBands = new int[24_001 * 3]; longBands[4 * 3 + 2] = 50; longBands[24_000 * 3] = 100;
        WaveformDetail longWave = wave(ref);
        var capped = DjLink.wavePayload(new WaveformDetail(ref, ByteBuffer.wrap(new byte[24_001]), blue), wave(ref, three, longBands), "g");
        List<?> rows = (List<?>)capped.get("bands");
        assert rows.size() == ((List<?>)capped.get("samples")).size() && rows.size() == 8_001;
        assert Arrays.equals((int[])rows.get(1), new int[]{20, 0, 0}) && Arrays.equals((int[])rows.get(8_000), new int[]{0, 30, 0});
        var mismatch = DjLink.wavePayload(longWave, wave(ref, three, longBands), "g");
        assert mismatch.get("bandSource").equals("blue") && !mismatch.containsKey("bands") : "Bands from other audio are refused";
        assert !DjLink.wavePayload(color, color, "g").containsKey("bands");

        // dbserver replies: 28 leading bytes before the entries, or an explicit refusal.
        byte[] tag = new byte[28 + native3.length];
        for (int i = 0; i < native3.length; i++) tag[28 + i] = (byte)native3[i];
        var zero = new NumberField(0);
        var reply = new Message(1, Message.KnownType.ANLZ_TAG, zero, zero, new NumberField(tag.length), new BinaryField(tag), zero);
        WaveformDetail decoded = DjLink.bandDetail(ref, reply);
        assert decoded.style == three && decoded.equals(bands);
        assert DjLink.bandDetail(ref, new Message(1, Message.KnownType.UNAVAILABLE, zero)) == null;
        assert DjLink.bandDetail(ref, new Message(1, Message.KnownType.ANLZ_TAG, zero, zero, zero, new BinaryField(new byte[28]), zero)) == null;
        assert DjLink.servesBands("CDJ-3000") && DjLink.servesBands("CDJ-3000X") && DjLink.servesBands("XDJ-AZ");
        assert !DjLink.servesBands("CDJ-2000NXS2") && !DjLink.servesBands(null);

        // Through the worker and HTTP. A failed or foreign band reply keeps the RGB waveform.
        AtomicLong now = new AtomicLong(10_000_000_000L);
        DataReference other = new DataReference(1, CdjStatus.TrackSourceSlot.USB_SLOT, 99, CdjStatus.TrackType.REKORDBOX);
        for (int mode = 0; mode < 3; mode++) {
            int test = mode;
            DjLink app = new DjLink(new MidiInputs(), root.resolve("bands" + mode), r -> wave(r, rgb, 0xe0, 0x7c, 0, 0x28), r -> {
                if (test == 1) throw new IllegalStateException(new IOException("synthetic"));
                return wave(test == 2 ? other : r, three, native3);
            }, now::get);
            try {
                app.selectNetwork(LOCAL); app.acceptStatus(status(88, 120, now.get())); app.waveformTick();
                assert "rgb".equals(app.waveform(1).get("bandSource")) : "Publish RGB before the optional fetch";
                assert !app.deck(1, now.get()).containsKey("bandsAvailable");
                app.bandTick();
                assert app.deck(1, now.get()).containsKey("bandsAvailable") == (mode == 0);
                assert app.requestedWaves.get(1).pending() == null;
                Exchange e = new Exchange("/api/waveform/1", "GET", "", "127.0.0.1");
                app.http(e);
                String body = e.output.toString(StandardCharsets.UTF_8);
                assert e.code == 200 && body.contains("\"samples\":[[31,255,0,0],[10,0,0,0]]") : body;
                assert body.contains(mode == 0 ? "\"bands\":[[2,5,2],[31,23,5]],\"bandSource\":\"three-band\"" : "\"bandSource\":\"rgb\"") : body;
                assert mode == 0 || !body.contains("\"bands\"") : body;
                assert app.networkEvents.stream().anyMatch(v -> v.toString().contains("waveform_bands_failed")) == (mode == 1);
            } finally { close(app); }
        }
    }

    static void diagnostics() throws Exception {
        for (double pitch : new double[]{-50, 0, 50}) {
            Beat beat = beat(1, 120, pitch, 1, 10_000_000_000L);
            long interval = DjLink.beatInterval(beat);
            assert interval == Math.round(60_000 / beat.getEffectiveTempo());
            DjLink.NetworkStats stats = new DjLink.NetworkStats();
            stats.observeBeat(10_000_000_000L, 1, interval, true);
            stats.observeBeat(10_000_000_000L + interval * 1_000_000L, 2, interval, true);
            assert stats.lateBeats == 0;
            stats.observeBeat(10_000_000_000L + interval * 3_000_000L, 4, interval, true);
            assert stats.lateBeats == 1 && stats.phaseSkips == 1;
        }
        assert DjLink.beatInterval(beat(1, 120, -100, 1, 10_000_000_000L)) == 0;
    }

    static void capturesAndLogs(Path root) throws Exception {
        AtomicLong now = new AtomicLong(10_000_000_000L);
        Path directory = root.resolve("logs"); LocalDate today = LocalDate.of(2026, 10, 9);
        DjLink app = app(directory, now);
        try {
            app.captureUntil = now.get() + 60_000_000_000L;
            CdjStatus status = status(88, 120, now.get());
            for (int i = 0; i < 300; i++) app.capture(status, "status");
            assert app.networkEvents.size() == 300 && app.captureDroppedPackets.get() == 0;
            app.diagnosticsTick(today, now.get());
            Path log = directory.resolve("network-" + today + ".jsonl");
            assert Files.readAllLines(log).size() == 300;
            for (int i = 0; i < 1100; i++) app.capture(status, "status");
            assert app.networkEvents.size() == 1024 && app.captureDroppedPackets.get() == 76;
            app.diagnosticsTick(today, now.get());
            var records = Files.readAllLines(log).stream().map(line -> DjLink.JSON.fromJson(line, Map.class)).toList();
            var dropped = records.stream().filter(r -> "capture_drop".equals(r.get("event"))).findFirst().orElseThrow();
            assert dropped.get("dropped").equals(76.0) && dropped.get("total").equals(76.0);
            app.capture(status, "status"); assert app.networkEvents.size() == 1 : "Capture continues after overflow";
            app.diagnosticsTick(today, now.get());
            int lines = Files.readAllLines(log).size();
            app.diagnostics.put(1, new DjLink.NetworkStats());
            app.diagnosticsTick(today, now.get()); assert Files.readAllLines(log).size() == lines;
            app.diagnosticsTick(today, now.addAndGet(5_000_000_000L)); assert Files.readAllLines(log).size() == lines + 1;
            try (RandomAccessFile large = new RandomAccessFile(log.toFile(), "rw")) { large.setLength(10_000_001); }
            app.networkEvents.offer(Map.of("event", "rotation")); app.diagnosticsTick(today, now.get());
            assert Files.size(directory.resolve("network-" + today + "-previous.jsonl")) == 10_000_001;
            assert Files.readString(log).contains("rotation");
            Path kept = directory.resolve("network-" + today.minusDays(29) + ".jsonl"); Files.writeString(kept, "keep");
            Path old = directory.resolve("network-" + today.minusDays(30) + ".jsonl"); Files.writeString(old, "old");
            Path archive = directory.resolve("network-" + today.minusDays(30) + "-previous.jsonl"); Files.writeString(archive, "old");
            Path future = directory.resolve("network-" + today.plusDays(1) + ".jsonl"); Files.writeString(future, "future");
            Path unrelated = directory.resolve("notes.jsonl"); Files.writeString(unrelated, "private");
            Path invalid = directory.resolve("network-2026-02-30.jsonl"); Files.writeString(invalid, "invalid date");
            Path folder = directory.resolve("network-2020-01-01.jsonl"); Files.createDirectory(folder);
            Path symlink = directory.resolve("network-2020-01-02.jsonl");
            boolean linked = false;
            try { Files.createSymbolicLink(symlink, unrelated); linked = true; }
            catch (UnsupportedOperationException | IOException ignored) { }
            app.cleanedLogDate = null; app.diagnosticsTick(today, now.get());
            assert Files.exists(kept) && !Files.exists(old) && !Files.exists(archive);
            assert Files.exists(future) && Files.exists(unrelated) && Files.exists(invalid) && Files.isDirectory(folder);
            if (linked) assert Files.isSymbolicLink(symlink);
            app.networkEvents.offer(Map.of("event", "midnight")); app.diagnosticsTick(today.plusDays(1), now.get());
            assert !Files.exists(kept);
            assert Files.readString(future).contains("midnight");
            if (Files.getFileStore(directory).supportsFileAttributeView("posix")) {
                var permissions = Files.getPosixFilePermissions(directory);
                try {
                    Files.setPosixFilePermissions(directory, Set.of(PosixFilePermission.OWNER_WRITE, PosixFilePermission.OWNER_EXECUTE));
                    app.cleanedLogDate = null; app.diagnosticsTick(today, now.get());
                    assert !app.logError.isEmpty() : "Retention errors must remain visible";
                } finally { Files.setPosixFilePermissions(directory, permissions); }
                app.diagnosticsTick(today, now.get()); assert app.logError.isEmpty();
            }
        } finally { close(app); }
        Path failedPath = root.resolve("failed-logs"); Files.createDirectory(failedPath);
        Path blocked = failedPath.resolve("network-" + today + ".jsonl"); Files.createDirectory(blocked);
        DjLink failing = app(failedPath, now);
        try {
            failing.networkEvents.offer(Map.of("event", "retry_batch")); failing.diagnosticsTick(today, now.get());
            assert !failing.logError.isEmpty() && failing.pendingLogBatch.size() == 1;
            failing.networkEvents.offer(Map.of("event", "next_batch")); failing.diagnosticsTick(today, now.get());
            assert failing.pendingLogBatch.size() == 1 && failing.networkEvents.size() == 1;
            Files.delete(blocked); failing.diagnosticsTick(today, now.get());
            assert failing.pendingLogBatch.isEmpty() && failing.logError.isEmpty();
            assert Files.readString(blocked).contains("retry_batch");
            failing.diagnosticsTick(today, now.get()); assert Files.readString(blocked).contains("next_batch");
        } finally { close(failing); }
    }

    static void http(Path root) throws Exception {
        AtomicLong now = new AtomicLong(10_000_000_000L); DjLink app = app(root.resolve("http"), now);
        try {
            for (String endpoint : List.of("/api/settings", "/api/capture")) {
                String body = endpoint.endsWith("settings") ? "{\"deck\":2}" : "{\"seconds\":5}";
                for (int bad = 0; bad < 3; bad++) {
                    Exchange e = new Exchange(endpoint, "POST", body, bad == 0 ? "192.0.2.1" : "127.0.0.1");
                    if (bad == 1) e.request.set("Host", "attacker.example:8080");
                    if (bad == 2) e.request.set("Origin", "http://attacker.example");
                    DjLink.Settings previous = app.settings; long capture = app.captureUntil;
                    app.http(e); assert e.code == 403 && app.settings == previous && app.captureUntil == capture;
                }
                for (String host : List.of("", "localhost:9090", "localhost:8080.attacker.example")) {
                    Exchange e = new Exchange(endpoint, "POST", body, "127.0.0.1");
                    if (host.isEmpty()) e.request.remove("Host"); else e.request.set("Host", host);
                    DjLink.Settings previous = app.settings; long capture = app.captureUntil;
                    app.http(e); assert e.code == 403 && app.settings == previous && app.captureUntil == capture;
                }
                for (String host : List.of("localhost:8080", "127.0.0.1:8080")) {
                    for (boolean origin : new boolean[]{true, false}) {
                        Exchange e = new Exchange(endpoint, "POST", body, "127.0.0.1");
                        e.request.set("Host", host); if (origin) e.request.set("Origin", "http://" + host);
                        app.http(e); assert e.code == 200;
                        assert !e.output.toString(StandardCharsets.UTF_8).contains("transportRevision");
                    }
                }
                Exchange oversized = new Exchange(endpoint, "POST", "x".repeat(4097), "127.0.0.1");
                app.http(oversized); assert oversized.code == 413;
                Exchange content = new Exchange(endpoint, "POST", body, "127.0.0.1"); content.request.set("Content-Type", "text/plain");
                app.http(content); assert content.code == 415;
            }
            for (String remote : List.of("127.0.0.1", "192.0.2.1")) {
                Exchange e = new Exchange("/api/state", "GET", "", remote); app.http(e); assert e.code == 200;
                var json = DjLink.JSON.fromJson(e.output.toString(StandardCharsets.UTF_8), com.google.gson.JsonObject.class);
                assert json.has("sourceGeneration");
                for (var item : json.getAsJsonArray("decks")) {
                    var deck = item.getAsJsonObject();
                    assert deck.get("positionAgeMs").isJsonNull() && deck.get("positionSampleMs").isJsonNull();
                    assert deck.get("transportRevision").getAsLong() == 0;
                }
                for (String field : List.of("logDirectory", "logError", "captureRemaining", "captureDroppedPackets", "loopChanges"))
                    assert json.has(field) == remote.equals("127.0.0.1");
            }
            Exchange invalid = new Exchange("/api/settings", "POST", "{\"note\":128}", "127.0.0.1");
            app.http(invalid); assert invalid.code == 400;
            Exchange home = new Exchange("/", "GET", "", "127.0.0.1");
            app.http(home);
            assert home.code == 200 && "media-src blob:".equals(home.response.getFirst("Content-Security-Policy"));
            for (String file : List.of("timecode", "local-player")) {
                Exchange asset = new Exchange("/" + file + ".js", "GET", "", "127.0.0.1");
                app.http(asset);
                if (DjLink.class.getResource("/web/" + file + ".js") == null)
                    assert asset.code == 404 && asset.output.toString(StandardCharsets.UTF_8).contains("Fichier absent");
                else assert asset.code == 200 && asset.response.getFirst("Content-Type").startsWith("application/javascript");
            }
            for (String file : List.of("waves", "wave-renderer", "palette", "simulation", "player", "motion", "app")) {
                Exchange asset = new Exchange("/" + file + ".js", "GET", "", "127.0.0.1");
                app.http(asset); assert asset.code == 200 && asset.output.size() > 0;
            }
        } finally { close(app); }
    }

    static final class Exchange extends HttpExchange {
        final Headers request = new Headers(), response = new Headers();
        final URI uri; final String method; final InetSocketAddress remote;
        final InputStream input; final ByteArrayOutputStream output = new ByteArrayOutputStream(); int code;
        Exchange(String path, String method, String body, String remote) {
            uri = URI.create(path); this.method = method; this.remote = new InetSocketAddress(remote, 12345);
            input = new ByteArrayInputStream(body.getBytes(StandardCharsets.UTF_8));
            request.set("Host", "localhost:8080"); request.set("Content-Type", "application/json");
        }
        public Headers getRequestHeaders() { return request; }
        public Headers getResponseHeaders() { return response; }
        public URI getRequestURI() { return uri; }
        public String getRequestMethod() { return method; }
        public HttpContext getHttpContext() { return null; }
        public void close() { }
        public InputStream getRequestBody() { return input; }
        public OutputStream getResponseBody() { return output; }
        public void sendResponseHeaders(int code, long length) { this.code = code; }
        public InetSocketAddress getRemoteAddress() { return remote; }
        public int getResponseCode() { return code; }
        public InetSocketAddress getLocalAddress() { return new InetSocketAddress("127.0.0.1", 8080); }
        public String getProtocol() { return "HTTP/1.1"; }
        public Object getAttribute(String name) { return null; }
        public void setAttribute(String name, Object value) { }
        public void setStreams(InputStream input, OutputStream output) { }
        public HttpPrincipal getPrincipal() { return null; }
    }
}
