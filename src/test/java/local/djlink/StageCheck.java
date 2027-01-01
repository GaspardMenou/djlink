package local.djlink;

import javax.net.ssl.SSLSocket;
import javax.sound.midi.ShortMessage;
import java.io.*;
import java.net.*;
import java.nio.file.*;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicLong;
import java.util.function.BooleanSupplier;
import static local.djlink.StageProtocol.*;

final class StageCheck {
    private static final String LOCAL = "127.0.0.1";
    private static final String REMOTE = "192.0.2.2";
    private static final String DISABLE = "{\"clock\":\"\",\"xone\":\"\"}";

    public static void main(String[] args) throws Exception {
        if (!StageCheck.class.desiredAssertionStatus()) throw new IllegalStateException("Use java -ea");
        run(true);
    }

    static void run() throws Exception { run(false); }

    private static void run(boolean measure) throws Exception {
        api();
        protocol();
        Path dir = Files.createTempDirectory("stage-test");
        try {
            Files.writeString(dir.resolve("password"), UUID.randomUUID().toString());
            identity(dir, "server", "client");
            identity(dir, "client", "server");
            identity(dir, "unknown", "server");
            var server = StageConfig.read(dir.resolve("server.properties"));
            assert server.linkPort() == null;
            Files.writeString(dir.resolve("client.properties"), "linkPort=17000\n", StandardOpenOption.APPEND);
            StageBridge.main(new String[] { "--check", dir.resolve("client.properties").toString() });
            StageConfig local = new StageConfig(server.id(), new InetSocketAddress(LOCAL, 0), server.tls(), server.peer(), "", "", null);
            try (var receiver = new StageReceiver(local)) {
                var stranger = StageConfig.read(dir.resolve("unknown.properties"));
                try (var socket = connect(stranger, receiver)) {
                    stranger.authenticate(socket);
                    // TLS 1.3 may finish on the client before the server rejects the client certificate.
                    assert socket.getInputStream().read() == -1 : "Unauthorized peer received a poll";
                } catch (SocketTimeoutException e) { throw e; }
                catch (IOException expected) { }
                assert !receiver.view(System.nanoTime()).status().connected();
                var paired = StageConfig.read(dir.resolve("client.properties"));
                SourceState before = session(receiver, paired, 1);
                SourceState after = session(receiver, paired, 2);
                assert before.id().equals(after.id()) && !before.sessionId().equals(after.sessionId());
                recovery(dir, receiver, paired);
                if (measure) {
                    roundTrips(receiver, paired, false);
                    roundTrips(receiver, paired, true);
                }
            }
        } finally {
            try (var files = Files.list(dir)) {
                for (Path file : files.toList()) Files.delete(file);
            }
            Files.delete(dir);
        }
        System.out.println("OK — local input API, mutual TLS, session replay, expiry and manual MIDI/OSC recovery.");
    }

    private static void api() throws Exception {
        var app = new DjLink();
        try {
            app.startLink("");
            app.startLink("65535");
            assert app.linkInput == null && app.state().get("sources").equals(List.of());
            assert app.stage == null && app.state().get("bridge") == null;
            app.startStage("missing-stage-file.properties");
            assert app.stage == null && !((StageReceiver.Status)app.state().get("bridge")).connected();
            for (String method : List.of("GET", "POST")) {
                var remote = new RegressionCheck.Exchange("/api/inputs", method, DISABLE, REMOTE);
                app.http(remote); assert remote.code == 403;
                for (String header : List.of("Origin", "Host")) {
                    var wrong = new RegressionCheck.Exchange("/api/inputs", method, DISABLE, LOCAL);
                    wrong.request.set(header, "http://example.invalid");
                    app.http(wrong); assert wrong.code == 403;
                }
            }
            for (String body : List.of("{", "null", "{}", "{\"clock\":1,\"xone\":\"\"}", "x".repeat(4097))) {
                var bad = new RegressionCheck.Exchange("/api/inputs", "POST", body, LOCAL);
                app.http(bad); assert bad.code == (body.length() > 4096 ? 413 : 400) : bad.code;
            }
            var lan = new RegressionCheck.Exchange("/api/state", "GET", "", REMOTE);
            app.http(lan); assert lan.code == 200 && !lan.output.toString().contains("inputError");
        } finally { app.oscSocket.close(); }
    }

    interface Attempt { void execute() throws IOException; }
    private static void reject(Attempt attempt) {
        try { attempt.execute(); throw new AssertionError("Invalid snapshot accepted"); }
        catch (IOException expected) { }
    }

    private static void protocol() throws Exception {
        // A message arrives 3 ms after sampling starts, while the callback and snapshot overlap.
        var mixer = new MidiDecoder.Mixer();
        mixer.receive(new byte[]{(byte)0xbf, 0, 0}, 103 * MS, -1);
        var first = Reading.from(mixer.snapshot(100 * MS), 104 * MS, mixer.session);
        var next = Reading.from(mixer.snapshot(150 * MS), 154 * MS, mixer.session);
        assert first.ageMs() == 1 && next.ageMs() == 51;
        var poll = new Poll(1, "pi", "link", 2, KINDS, true);
        assert !new Poll(1, "pi", "link", 2, KINDS, false).accepts(LINK);
        var link = new Reading(LINK, "1", 1, true, 10L, 131., .4, "unknown", null, false, 2);
        link.validate();
        var offline = new Reading(LINK, "1", 1, false, 60L, null, null, "unknown", null, false, null);
        var connected = new Frame(1, "pi", "link", 1, "boot", 10 * MS, List.of(link));
        var disconnected = new Frame(1, "pi", "link", 2, "boot", 60 * MS, List.of(offline));
        StageReceiver.validate(poll, connected, disconnected, MS);
        var replay = new Reading(LINK, "1", 1, true, 110L, 131., .4, "unknown", null, false, 2);
        reject(() -> StageReceiver.validate(new Poll(1, "pi", "link", 3, KINDS, true), disconnected,
            new Frame(1, "pi", "link", 3, "boot", 110 * MS, List.of(replay)), MS));
        Frame prior = null;
        for (int i = 1; i <= 300; i++) {
            var reading = new Reading(LINK, Integer.toString(i), 1, true, 0L, 131., .4, "unknown", null, false, 1);
            var frame = new Frame(1, "pi", "link", i, "boot", i * MS, List.of(reading));
            StageReceiver.validate(new Poll(1, "pi", "link", i, KINDS, true), prior, frame, MS);
            prior = frame;
        }
        var last = prior;
        reject(() -> StageReceiver.validate(new Poll(1, "pi", "link", 301, KINDS, true), last,
            new Frame(1, "pi", "link", 301, "boot", 301 * MS, List.of(link)), MS));
        var phase = link.observation("pi", "link", 1, 50);
        assert phase.phase() == .4 && phase.transport().equals("unknown") && phase.peers() == 2;
        var late = link.observation("pi", "link", 1, 990);
        assert !late.fresh() && late.peers() == null && late.phase() == null && late.bpm() == null;
        new Reading(LINK, "1", 1, true, 10L, 131., null, "stopped", null, false, 1).validate();
        reject(() -> new Reading(LINK, "1", 1, true, 10L, 131., .4, "playing", null, false, 0).validate());
        reject(() -> new Reading(LINK, "1", 0, false, null, null, null, "playing", null, false, null).validate());
        reject(() -> new Reading(LINK, "1", 0, false, null, null, null, "unknown", null, false, -1).validate());
        StageReceiver.validate(poll, new Frame(1, "pi", "link", 1, "boot", 104 * MS, List.of(first)),
            new Frame(1, "pi", "link", 2, "boot", 154 * MS, List.of(next)), MS);
        var r = new Reading("midi", "clock", 8, true, 10L, 148., .5, "playing", null, false, null);
        var prev = new Frame(1, "pi", "link", 1, "boot", 9, List.of(r));
        var good = new Frame(1, "pi", "link", 2, "boot", 10, List.of(r));
        StageReceiver.validate(poll, prev, good, 4 * MS);
        reject(() -> StageReceiver.validate(poll, prev, good, MAX_RTT + 1));
        var unknown = new Reading("other", "clock", 8, true, 10L, 148., .5, "playing", null, false, null);
        reject(() -> StageReceiver.validate(new Poll(VERSION, "pi", "link", 1, KINDS, true), null,
            new Frame(VERSION, "pi", "link", 1, "boot", 10, List.of(r, unknown)), MS));

        // Polls carry snapshots, so skipped input events are normal. A repeated observation must age
        // even when a new poll arrives promptly, and it cannot regain its phase by resetting the age.
        var skipped = new Reading("midi", "clock", 20, true, 10L, 148., .0, "playing", null, false, null);
        var gap = new Frame(VERSION, "pi", "link", 2, "boot", 250 * MS, List.of(skipped));
        StageReceiver.validate(poll, prev, gap, MS);
        var nextPoll = new Poll(VERSION, "pi", "link", 3, KINDS, true);
        var held = new Reading("midi", "clock", 20, true, 160L, 148., .0, "playing", null, false, null);
        StageReceiver.validate(nextPoll, gap, new Frame(VERSION, "pi", "link", 3, "boot", 400 * MS, List.of(held)), MS);
        var delayed = held.observation("bridge:pi", "link", 400 * MS, 0);
        assert delayed.externalTempo() && delayed.phase() == null && !delayed.capabilities().contains("phase");
        reject(() -> StageReceiver.validate(nextPoll, gap,
            new Frame(VERSION, "pi", "link", 3, "boot", 400 * MS, List.of(skipped)), MS));
        var older = new Reading("midi", "clock", 7, true, 10L, 148., .5, "playing", null, false, null);
        var changed = new Reading("midi", "clock", 8, true, 10L, 120., .5, "playing", null, false, null);
        for (var bad : List.of(prev, new Frame(1, "pi", "link", 2, "boot", 10, List.of(changed)),
                new Frame(1, "pi", "link", 2, "boot", 10, List.of()), new Frame(1, "pi", "old", 2, "boot", 10, List.of(r)),
                new Frame(1, "other", "link", 2, "boot", 10, List.of(r)),
                new Frame(1, "pi", "link", 2, "boot", 9, List.of(r)),
                new Frame(1, "pi", "link", 2, "boot", 10, List.of(r, r)),
                new Frame(1, "pi", "link", 2, "boot", 10, List.of(older)),
                new Frame(1, "pi", "link", 2, "new", 10, List.of(r))))
            reject(() -> StageReceiver.validate(poll, prev, bad, MS));
        reject(() -> read(new DataInputStream(new ByteArrayInputStream(new byte[]{0, 0, 16, 1})), Frame.class));
        reject(() -> new Reading("mixer", "x", 1, true, 0L, null, null, "unknown",
            new SourceState.Controls(128, null), false, null).validate());
        assert r.observation("pi", "link", 1, 200).phase() == null;
        assert !r.observation("pi", "link", 1, 1990).fresh();
    }

    private static SSLSocket connect(StageConfig c, StageReceiver receiver) throws IOException {
        var socket = (SSLSocket)c.tls().getSocketFactory().createSocket();
        try {
            socket.connect(new InetSocketAddress(LOCAL, receiver.port()), 3000);
            return socket;
        } catch (IOException e) { socket.close(); throw e; }
    }

    private static void reply(SSLSocket socket, Poll poll, String boot, String session, double bpm) throws IOException {
        var clock = new Reading("midi", session, 24, true, 0L, bpm, .9, "playing", null, false, null);
        write(new DataOutputStream(socket.getOutputStream()), new Frame(VERSION, poll.id(), poll.link(),
            poll.sequence(), boot, poll.sequence() * 50 * MS, List.of(clock)));
    }

    /** The next poll confirms the receiver has published the preceding reply. */
    private static void roundTrips(StageReceiver receiver, StageConfig paired, boolean delayed) throws Exception {
        var times = new ArrayList<Long>();
        var differences = new ArrayList<Long>();
        try (var socket = connect(paired, receiver)) {
            paired.authenticate(socket);
            var in = new DataInputStream(socket.getInputStream());
            var out = new DataOutputStream(socket.getOutputStream());
            Poll poll = read(in, Poll.class);
            for (int i = 0; i < 120; i++) {
                long sequence = poll.sequence();
                var clock = new Reading("midi", "clock", sequence, true, 0L, 120., .0, "playing", null, false, null);
                var frame = new Frame(VERSION, poll.id(), poll.link(), sequence, "bench", System.nanoTime(), List.of(clock));
                if (delayed && i % 4 == 0) Thread.sleep(25);
                write(out, frame);
                poll = read(in, Poll.class);
                var view = receiver.view(System.nanoTime());
                assert poll.sequence() == sequence + 1 && view.status().connected();
                assert view.sources().get(0).sequence() == sequence;
                long rtt = Math.round(view.status().rttMs() * MS);
                if (i > 0) differences.add(Math.abs(rtt - times.get(i - 1)));
                times.add(rtt);
            }
        }
        System.out.println(DjLink.JSON.toJson(Map.of("loopbackDelayEveryFourthMs", delayed ? 25 : 0,
            "rttMs", Qualification.ms(times), "absoluteSuccessiveDifferenceMs", Qualification.ms(differences))));
    }

    private static void oscState(DjLink app, DatagramSocket socket, float bpm, int deck) throws IOException {
        long before = app.sentOsc;
        app.oscTick();
        for (byte[] expected : List.of(DjLink.oscMessage("/djlink/playing", bpm > 0 ? 1 : 0),
                DjLink.oscMessage("/djlink/bpm", bpm), DjLink.oscMessage("/djlink/deck", deck))) {
            var packet = new DatagramPacket(new byte[256], 256);
            socket.receive(packet);
            assert Arrays.equals(Arrays.copyOf(packet.getData(), packet.getLength()), expected);
        }
        assert app.sentOsc == before + 3;
    }

    /** Keep one live routing decision across a replaced MIDI input, rejected replay and bridge reboot. */
    private static void recovery(Path dir, StageReceiver receiver, StageConfig paired) throws Exception {
        var now = new AtomicLong(System.nanoTime());
        var app = RegressionCheck.app(dir, now);
        var midi = new RegressionCheck.TestMidiReceiver();
        var schedule = new ClockSchedule();
        long interruptions = receiver.view(now.get()).status().interruptions();
        try (var osc = new DatagramSocket(0, InetAddress.getByName(LOCAL))) {
            osc.setSoTimeout(1000);
            app.stage = receiver;
            app.selectNetwork(RegressionCheck.LOCAL);
            app.settings.midiMode = "both";
            app.midiReceiver = midi;
            app.settings.oscHost = LOCAL;
            app.settings.oscPort = osc.getLocalPort();
            app.settings.osc = true;
            SourceState original;
            try (var socket = connect(paired, receiver)) {
                paired.authenticate(socket);
                var in = new DataInputStream(socket.getInputStream());
                reply(socket, read(in, Poll.class), "boot1", "A", 125);
                // The next poll confirms publication. Withhold its response while inspecting this frame.
                var second = read(in, Poll.class);
                now.set(System.nanoTime());
                app.acceptStatus(RegressionCheck.status(88, 130, now.get()));
                original = receiver.view(now.get()).sources().get(0);
                LightReferenceCheck.choose(app, original, true, 0, 200);
                app.clockStep(schedule, now.get());
                oscState(app, osc, 125, 0);

                reply(socket, second, "boot1", "B", 140);
                var third = read(in, Poll.class);
                now.set(System.nanoTime());
                var replacement = receiver.view(now.get()).sources().get(0);
                assert replacement.id().equals(original.id()) && !replacement.sessionId().equals(original.sessionId());
                assert replacement.externalTempo() && replacement.bpm() == 140;
                app.acceptBeat(RegressionCheck.beat(1, 130, 0, 1, now.get()));
                assert app.clockStep(schedule, now.get()) == 0 && !app.clockRunning;
                assert app.sentBeat == 0 && app.sentOsc == 3 : "Local master leaked through the suspended reference";
                oscState(app, osc, 0, 0);

                // Valid poll sequence and timestamps, but the retired input session cannot return.
                reply(socket, third, "boot1", "A", 125);
                assert in.read() == -1 : "Retired MIDI session accepted";
                await(() -> receiver.view(System.nanoTime()).status().interruptions() == interruptions + 1);
                assert receiver.view(now.get()).sources().isEmpty();
                assert app.clockStep(schedule, now.get()) == 0;
            }
            try (var socket = connect(paired, receiver)) {
                paired.authenticate(socket);
                var in = new DataInputStream(socket.getInputStream());
                reply(socket, read(in, Poll.class), "boot2", "A", 145);
                read(in, Poll.class);
                now.set(System.nanoTime());
                var view = receiver.view(now.get());
                var restarted = view.sources().get(0);
                assert restarted.id().equals(original.id()) && !restarted.sessionId().equals(original.sessionId());
                assert app.clockStep(schedule, now.get()) == 0 && app.state().get("outputBpm") == null;
                assert midi.attempts.equals(List.of(ShortMessage.START, ShortMessage.TIMING_CLOCK, ShortMessage.STOP));
                oscState(app, osc, 0, 0);
                LightReferenceCheck.choose(app, restarted, true, 1, 409);
                LightReferenceCheck.choose(app, original, false, 1, 200);
                LightReferenceCheck.choose(app, original, true, 2, 409);
                LightReferenceCheck.choose(app, restarted, true, 2, 200);
                app.clockStep(schedule, now.get());
                oscState(app, osc, 145, 0);

                // Lose the pending response. Advance only the application clock, without waiting for TCP.
                now.addAndGet((999 - view.status().ageMs()) * MS);
                assert app.outputTempo(now.get()) == 145;
                var expired = receiver.view(now.addAndGet(MS));
                assert !expired.status().connected() && expired.sources().isEmpty();
                assert expired.status().interruptions() == interruptions + 1 && expired.status().rttMs() == null;
                app.acceptStatus(RegressionCheck.status(88, 130, now.get()));
                for (int i = 0; i < 3; i++) {
                    assert app.clockStep(schedule, now.get()) == 0;
                    now.addAndGet(25 * MS);
                }
                oscState(app, osc, 0, 0);
                assert midi.attempts.equals(List.of(ShortMessage.START, ShortMessage.TIMING_CLOCK, ShortMessage.STOP,
                    ShortMessage.START, ShortMessage.TIMING_CLOCK, ShortMessage.STOP));
                LightReferenceCheck.choose(app, restarted, false, 3, 200);
                LightReferenceCheck.choose(app, null, false, 4, 200);
                app.clockStep(schedule, now.get());
                assert app.clockRunning && app.sentClock == 3 && app.sentBeat == 0;
                oscState(app, osc, 130, 1);
            }
        } finally { RegressionCheck.close(app); }
    }

    private static void await(BooleanSupplier done) throws Exception {
        long start = System.nanoTime();
        while (!done.getAsBoolean()) {
            if (System.nanoTime() - start > 5000 * MS) throw new AssertionError("Stage timeout");
            Thread.sleep(10);
        }
    }

    private static SourceState session(StageReceiver receiver, StageConfig paired, int number) throws Exception {
        var mixer = new MidiDecoder.Mixer();
        mixer.receive(new byte[]{(byte)0xbf, 0, 0}, System.nanoTime(), -1);
        var clock = new MidiDecoder.Clock();
        var present = new java.util.concurrent.atomic.AtomicBoolean(true);
        var playing = new java.util.concurrent.atomic.AtomicBoolean();
        var linkSequence = new java.util.concurrent.atomic.AtomicLong();
        SourceState.Input link = now -> {
            boolean joined = present.get();
            return new SourceState("link:session", LINK, "Ableton Link", joined ? "session" : "empty", "direct",
                List.of(), joined, now / MS, 0L, linkSequence.incrementAndGet(), joined ? 133. : null,
                joined ? .25 : null, joined && playing.get() ? "playing" : "unknown", null, null, null, false, joined ? 2 : 0);
        };
        var pool = Executors.newSingleThreadExecutor();
        var app = new DjLink();
        app.stage = receiver;
        try (var socket = connect(paired, receiver)) {
            paired.authenticate(socket);
            var closing = new java.util.concurrent.atomic.AtomicBoolean();
            var task = pool.submit(() -> {
                try {
                    StageBridge.serve(socket, paired.id(), "boot", now ->
                        List.of(clock.snapshot(now), mixer.snapshot(now), link.snapshot(now)));
                } catch (IOException e) { if (!closing.get()) throw e; }
                return null;
            });
            await(() -> receiver.view(System.nanoTime()).status().connected() || task.isDone());
            if (task.isDone()) task.get();
            var view = receiver.view(System.nanoTime());
            assert view.status().rttMs() != null && view.sources().size() == 3;
            var session = view.sources().get(2);
            assert session.id().equals("bridge:stage:link:session") && session.origin().equals("bridge");
            assert session.peers() == 2 && session.bpm() == 133. && session.transport().equals("unknown");
            assert app.state().get("outputBpm") == null && app.state().get("referenceId") == null;
            LightReferenceCheck.choose(app, session, true, 0, 409);
            present.set(false);
            await(() -> receiver.view(System.nanoTime()).sources().stream().anyMatch(s ->
                LINK.equals(s.kind()) && !s.fresh() && Integer.valueOf(0).equals(s.peers()) && s.bpm() == null));
            assert !view.sources().get(0).fresh() && view.sources().get(0).ageMs() == null;
            var xone = view.sources().get(1);
            assert xone.fresh() && xone.origin().equals("bridge") && xone.controls().fader1() == 0;
            assert xone.controls().crossfader() == null;
            mixer.receive(new byte[]{(byte)0xbf, 5, 64}, System.nanoTime(), -1);
            await(() -> receiver.view(System.nanoTime()).sources().stream().anyMatch(s ->
                s.controls() != null && Integer.valueOf(64).equals(s.controls().crossfader())));
            clock.receive(new byte[]{(byte)0xfa}, System.nanoTime(), -1);
            await(() -> receiver.view(System.nanoTime()).sources().stream().anyMatch(s -> s.transport().equals("playing")));
            var state = app.state();
            assert ((List<?>)state.get("sources")).size() == 3 && state.get("referenceId") == null;
            assert state.get("outputBpm") == null && app.sentClock + app.sentBeat + app.sentOsc == 0;
            assert receiver.view(System.nanoTime() + 1200 * MS).sources().isEmpty();
            playing.set(true);
            present.set(true);
            await(() -> receiver.view(System.nanoTime()).sources().stream().anyMatch(s ->
                LINK.equals(s.kind()) && "playing".equals(s.transport())));
            var returned = receiver.view(System.nanoTime()).sources().get(2);
            assert !session.sessionId().equals(returned.sessionId());
            LightReferenceCheck.choose(app, session, true, 0, 409);
            LightReferenceCheck.choose(app, returned, true, 0, 200);
            assert app.outputTempo(System.nanoTime()) == 133 && app.midiReceiver == null && !app.settings.osc;
            closing.set(true);
            socket.close();
            task.get(3, TimeUnit.SECONDS);
            await(() -> receiver.view(System.nanoTime()).status().interruptions() == number);
            assert receiver.view(System.nanoTime()).sources().isEmpty();
            assert app.state().get("referenceId").equals(returned.id()) && app.outputTempo(System.nanoTime()) == 0;
            LightReferenceCheck.choose(app, returned, false, 1, 200);
            return xone;
        } finally { pool.shutdownNow(); app.oscSocket.close(); }
    }

    private static void identity(Path dir, String alias, String peer) throws Exception {
        keytool(dir, "-genkeypair", "-alias", alias, "-keyalg", "EC", "-groupname", "secp256r1",
            "-keystore", alias + ".p12", "-dname", "CN=" + alias, "-validity", "1");
        keytool(dir, "-exportcert", "-rfc", "-alias", alias, "-keystore", alias + ".p12", "-file", alias + ".cer");
        Files.writeString(dir.resolve(alias + ".properties"), "id=stage\naddress=127.0.0.1\nidentity=" + alias +
            ".p12\npasswordFile=password\npeer=" + peer + ".cer\n");
    }

    private static void keytool(Path dir, String... args) throws Exception {
        var exe = File.separatorChar == '\\' ? "keytool.exe" : "keytool";
        var command = new ArrayList<>(List.of(Path.of(System.getProperty("java.home"), "bin", exe).toString()));
        command.addAll(List.of(args));
        command.addAll(List.of("-storetype", "PKCS12", "-storepass:file", "password"));
        var process = new ProcessBuilder(command).directory(dir.toFile()).redirectErrorStream(true).start();
        if (!process.waitFor(20, TimeUnit.SECONDS)) {
            process.destroyForcibly();
            throw new AssertionError("keytool timeout");
        }
        if (process.exitValue() != 0) throw new AssertionError(new String(process.getInputStream().readAllBytes()));
    }
}
