package local.djlink;

import com.google.gson.JsonObject;
import org.deepsymmetry.beatlink.CdjStatus;
import org.deepsymmetry.beatlink.PrecisePosition;
import org.deepsymmetry.beatlink.data.TrackPositionUpdate;

import java.net.DatagramPacket;
import java.net.InetAddress;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.util.Map;
import java.util.concurrent.atomic.AtomicLong;

import static local.djlink.RegressionCheck.*;

/** Synthetic status and absolute-position packets only. No discovery, devices or live server. */
final class DeckTransportCheck {
    private static final long MS = 1_000_000L;

    private static PrecisePosition sample(long at, int value, String address) throws Exception {
        byte[] bytes = new byte[60];
        bytes[0x21] = 1;
        ByteBuffer.wrap(bytes).putInt(0x24, 240).putInt(0x28, value);
        return new PrecisePosition(new DatagramPacket(bytes, bytes.length, InetAddress.getByName(address), 50001)) {
            @Override public long getTimestamp() { return at; }
        };
    }

    private static PrecisePosition sample(long at, int value) throws Exception {
        return sample(at, value, "127.0.0.1");
    }

    private static CdjStatus packet(long at, int track, int mode, int direction, int beat) throws Exception {
        var original = status(1, track, 120, mode != 5 && mode != 17 && mode != 0, 1, 7, 1, at);
        byte[] bytes = original.getPacketBytes();
        bytes[0x7b] = (byte)mode;
        bytes[0x9d] = (byte)direction;
        ByteBuffer.wrap(bytes).putInt(0xa0, beat);
        return new CdjStatus(new DatagramPacket(bytes, bytes.length, original.getAddress(), 50002)) {
            @Override public long getTimestamp() { return at; }
        };
    }

    private static CdjStatus playing(long at) throws Exception { return packet(at, 88, 3, 9, 8); }

    private static long revision(Map<String, Object> deck) { return (Long)deck.get("transportRevision"); }

    private static void absent(Map<String, Object> deck) {
        assert deck.get("position") == null && Boolean.FALSE.equals(deck.get("positionPrecise"));
        assert deck.containsKey("positionAgeMs") && deck.get("positionAgeMs") == null;
        assert deck.containsKey("positionSampleMs") && deck.get("positionSampleMs") == null;
    }

    private static void loopPositions(Path root) throws Exception {
        PositionLoopCheck.run();
        AtomicLong now = new AtomicLong(20_000 * MS);
        DjLink app = new DjLink(root, ref -> null, now::get);
        try {
            app.selectNetwork(LOCAL);
            // The first loop status can already contain both boundaries. Zero is a valid IN.
            byte[] direct = packet(now.get(), 88, 4, 9, 8).getPacketBytes();
            ByteBuffer.wrap(direct).putInt(0x1b6, 0).putInt(0x1be, 31).putShort(0x1c8, (short) 4);
            final long initial = now.get();
            app.acceptStatus(new CdjStatus(new DatagramPacket(direct, direct.length, InetAddress.getByName("127.0.0.1"), 50002)) {
                @Override public long getTimestamp() { return initial; }
            });
            var first = app.deck(1, initial);
            assert Boolean.TRUE.equals(first.get("looping")) && "player".equals(first.get("loopSource"));
            assert first.get("loopStart").equals(0L) && first.get("loopEnd").equals(2031L);
            for (int scenario = 0; scenario < 4; scenario++) {
                int mode = scenario == 0 ? 3 : 4;
                for (int i = 0; i <= 40; i++) {
                    long at = now.addAndGet(30 * MS);
                    if (i % 5 == 0) app.acceptStatus(packet(at, 88, mode, 9, 8));
                    if (i == 0 && mode == 4) {
                        var active = app.deck(1, at);
                        assert Boolean.TRUE.equals(active.get("looping")) && "status".equals(active.get("loopSource"));
                        assert active.get("loopEnd") == null : "Immediate flag, no speculative OUT";
                    }
                    app.acceptPosition(sample(at, 2000 + i % 10 * 30));
                }
                Map<String,Object> d = app.deck(1, now.get());
                if (mode == 3) {
                    assert d.get("loopStart") == null : "No loop status, even with repeated seeks";
                } else {
                    assert "position".equals(d.get("loopSource")) && Boolean.TRUE.equals(d.get("loopInferred")) : d;
                    assert (long)d.get("loopEnd") - (long)d.get("loopStart") == 300;
                    assert d.get("position").equals(2000L) && d.get("loopBeats") == null;
                    if (scenario == 1) {
                        app.acceptStatus(packet(now.addAndGet(10 * MS), 88, 5, 1, 8));
                        assert app.deck(1, now.get()).get("loopEnd") == null : "Pause";
                    } else if (scenario == 2) {
                        var lost = app.deck(1, now.addAndGet(100 * MS));
                        assert lost.get("loopEnd") == null && Boolean.TRUE.equals(lost.get("looping")) : "Position gap";
                    }
                }
            }
            app.acceptStatus(packet(now.addAndGet(10 * MS), 88, 4, 11, 8));
            assert app.deck(1, now.get()).get("loopStart") == null : "Slip clears the estimate";
            app.acceptStatus(packet(now.addAndGet(10 * MS), 88, 4, 9, 8));
            assert app.deck(1, now.get()).get("loopStart") == null : "Rebuild after Slip";
        } finally { close(app); }
    }

    static void run(Path root) throws Exception {
        loopPositions(root);
        AtomicLong now = new AtomicLong(20_000 * MS);
        DjLink app = new DjLink(root, ref -> null, now::get, t -> {
            now.addAndGet(25 * MS); // Another input holds up GET before the deck snapshot.
            return SourceState.player(5, "CDJ-3000", "test", "direct", null, null, false, t, 0, null);
        });
        try {
            app.selectNetwork(LOCAL);
            app.acceptPosition(sample(now.get(), 1234));
            app.acceptStatus(playing(now.get()));
            absent(app.deck(1, now.get()));
            long initial = revision(app.deck(1, now.get()));
            long other = revision(app.deck(2, now.get()));
            long at = now.addAndGet(25 * MS);
            app.acceptPosition(sample(at, 5000));
            app.acceptBeat(beat(1, 120, 0, 1, now.addAndGet(50 * MS)));
            app.acceptStatus(playing(now.addAndGet(50 * MS)));
            app.acceptPosition(sample(at - MS, 9999));
            app.acceptPosition(sample(now.get() + MS, 9999));
            app.acceptPosition(sample(now.get(), 9999, "192.0.2.1"));
            var deck = app.deck(1, now.get());
            assert revision(deck) == initial;
            assert deck.get("position").equals(5100L) && deck.get("positionPrecise").equals(true);
            assert deck.get("positionAgeMs").equals(100L) && deck.get("positionSampleMs").equals(at / MS);
            var request = new Exchange("/api/state", "GET", "", "127.0.0.1");
            app.http(request);
            var state = DjLink.JSON.fromJson(request.output.toString(StandardCharsets.UTF_8), JsonObject.class);
            assert request.code == 200 && state.get("outputBpm").getAsDouble() == 120;
            var live = state.getAsJsonArray("decks").get(0).getAsJsonObject();
            assert live.get("positionAgeMs").getAsLong() == 125 && live.get("positionSampleMs").getAsLong() == at / MS;
            assert live.get("position").getAsLong() == 5125;
            assert live.get("transportRevision").getAsLong() == initial;
            assert !state.get("sources").toString().contains("transportRevision");

            now.set(at + 500 * MS);
            assert revision(app.deck(1, now.get())) == initial;
            now.addAndGet(MS);
            var lost = app.deck(1, now.get());
            assert revision(lost) != initial && lost.get("positionAgeMs").equals(501L);
            assert revision(app.deck(1, now.get())) == revision(lost);
            app.acceptPosition(sample(now.get(), 5501));
            long resumed = revision(app.deck(1, now.get()));
            assert resumed != revision(lost);
            app.acceptPosition(sample(now.addAndGet(600 * MS), 6101));
            assert revision(app.deck(1, now.get())) != resumed : "Dropped absolute position between polls";
            long before = revision(app.deck(1, now.get()));
            app.acceptPosition(sample(now.addAndGet(30 * MS), 6131));
            assert revision(app.deck(1, now.get())) == before;
            app.acceptPosition(sample(now.addAndGet(30 * MS), 6350));
            app.acceptPosition(sample(now.addAndGet(30 * MS), 6191));
            assert revision(app.deck(1, now.get())) != before : "Sub-beat seek and return between polls";
            assert app.outputTempo(now.get()) == 120 && app.beatTimes.containsKey(1);
            before = revision(app.deck(1, now.get()));
            app.acceptPosition(sample(now.addAndGet(MS), -1));
            var invalid = app.deck(1, now.get());
            absent(invalid);
            assert revision(invalid) != before;
            app.acceptPosition(sample(now.addAndGet(MS), 6193));
            assert revision(app.deck(1, now.get())) != revision(invalid);
            before = revision(app.deck(1, now.get()));
            app.acceptStatus(playing(now.addAndGet(MS)));
            assert revision(app.deck(1, now.get())) != before : "Status gap despite precise updates";
            absent(app.deck(1, now.get()));

            // Two transitions between successive observations, including a return to the same medium.
            for (int[] change : new int[][] {
                {88,5,9,8}, {89,3,9,8}, {88,3,9,24}, {88,0,9,8}, {88,4,9,8},
                {88,3,1,8}, {88,3,11,8}, {88,17,9,8}, {88,18,9,8}
            }) {
                long t = now.addAndGet(20 * MS);
                app.acceptPosition(sample(t, 7000));
                before = revision(app.deck(1, t));
                app.acceptStatus(packet(now.addAndGet(MS), change[0], change[1], change[2], change[3]));
                app.acceptStatus(playing(now.addAndGet(MS)));
                app.acceptPosition(sample(t, 7000)); // delayed callback from the previous transport
                deck = app.deck(1, now.get());
                assert revision(deck) >= before + 2;
                absent(deck);
                assert revision(app.deck(2, now.get())) == other;
            }
            app.acceptPosition(sample(now.addAndGet(MS), 9000));
            before = revision(app.deck(1, now.get()));
            now.addAndGet(2000 * MS);
            deck = app.deck(1, now.get());
            absent(deck);
            assert revision(deck) != before && revision(app.deck(1, now.get())) == revision(deck);
            app.acceptPosition(sample(now.get(), 11000));
            app.acceptStatus(playing(now.addAndGet(MS)));
            absent(app.deck(1, now.get()));
            assert revision(app.deck(1, now.get())) != revision(deck);
            before = revision(app.deck(1, now.get()));
            app.acceptStatus(playing(now.addAndGet(2000 * MS)));
            assert revision(app.deck(1, now.get())) != before : "Status expiry and recovery without a poll";
            app.acceptPosition(sample(now.addAndGet(MS), 15000));
            before = revision(app.deck(1, now.get()));
            app.selectNetwork(PlayerNetwork.EMPTY);
            app.selectNetwork(LOCAL);
            app.acceptStatus(playing(now.addAndGet(MS)));
            assert revision(app.deck(1, now.get())) != before;
            absent(app.deck(1, now.get()));
            assert app.sentBeat == 0 && app.sentClock == 0 && app.sentOsc == 0;
        } finally { close(app); }

        var motion = new DeckTransport();
        var status = playing(0);
        motion.accept(sample(0, 5000), status);
        long start = motion.revision();
        motion.accept(sample(30 * MS, 4990), status);
        motion.accept(sample(60 * MS, 5020), status);
        assert motion.revision() != start : "A short backward move can happen between two GETs";
        long afterRewind = motion.revision();
        for (int i = 3; i <= 30; i++) motion.accept(sample(i * 30 * MS, 5020), status);
        assert motion.revision() != afterRewind : "Identical packets cannot refresh transport";
        assert motion.precise(status, 905 * MS) == null : "Do not extrapolate frozen playback";
        long frozen = motion.revision();
        motion.accept(sample(930 * MS, 5050), status);
        assert motion.revision() != frozen && motion.precise(status, 935 * MS) != null;

        var transport = new DeckTransport();
        var beatBased = new TrackPositionUpdate(0, 100, 1, true, true, 1, false, null, true, true);
        assert transport.estimate(beatBased, MS) == null : "Beat-inherited precision is not a measurement";
        var grid = new TrackPositionUpdate(0, 100, 1, false, true, 1.1, false, null);
        var estimate = transport.estimate(grid, 100 * MS);
        assert estimate.value() == 210 && estimate.ageMs() == null && estimate.sampleMs() == null;
        transport.reset(MS);
        assert transport.estimate(grid, 100 * MS) == null : "Do not reuse a pre-seek estimate";
        System.out.println("OK — position age, precise packets, transport revisions, seeks, gaps and sessions.");
    }
}
