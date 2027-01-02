package local.djlink;

import java.util.Random;

/** Synthetic positions only: the simulated player knows the true bounds, the detector never does. */
final class PositionLoopCheck {
    private static final double MS = 1e6;

    private static final class Player {
        final PositionLoop loop = new PositionLoop();
        final Random random = new Random(7);
        double at = -5_000, position, start, end, pitch = 1, step = 30, jitter;
        long stamp;
        int wraps;

        Player(double start, double length) {
            this.start = start;
            end = start + length;
            position = start + length * .4;
        }

        void move() {
            at += step;
            position += step * pitch;
            while (position >= end) { position -= end - start; wraps++; }
        }

        void send() {
            stamp = Math.round((at + (random.nextDouble() * 2 - 1) * jitter) * MS);
            loop.observe(stamp, (long)position, pitch);
        }

        long[] bounds() { return loop.bounds(stamp + 1_000_000); }

        void play(int packets) {
            for (int i = 0; i < packets; i++) { move(); send(); check(); }
        }

        void check() {
            long[] found = bounds();
            if (found == null) return;
            double tolerance = step * pitch / 2 + 2 + 2 * jitter;
            assert found.length == 3 && found[2] == 0 && found[0] >= 0;
            assert wraps >= 3 : "too early: " + wraps;
            assert Math.abs(found[0] - start) <= tolerance && Math.abs(found[1] - end) <= tolerance
                : found[0] + ".." + found[1] + " instead of " + start + ".." + end;
        }

        void settle() {
            play((int)Math.ceil((end - start) / (step * pitch) * 5) + 5);
            assert bounds() != null : "not found: " + (end - start) + " pitch " + pitch;
        }
    }

    private static Player settled() {
        Player p = new Player(60_123, 300);
        p.settle();
        return p;
    }

    static void run() {
        // One beat at 200 BPM is exactly ten packets: the phases never vary.
        settled();
        for (double length : new double[]{75, 100, 150, 300, 461.5, 600, 2_000, 8_000})
            for (double pitch : new double[]{.84, 1, 1.06, 1.16})
                for (double jitter : new double[]{0, 2.5}) {
                    Player p = new Player(60_123.4, length);
                    p.pitch = pitch;
                    p.jitter = jitter;
                    p.settle();
                    p.play(500);
                }
        new Player(0, 300).settle();

        // Plain playback, two returns only, and loops hidden by the packet rate prove nothing.
        Player p = new Player(0, 1e9);
        p.play(1_000);
        assert p.bounds() == null;
        p = new Player(1_000, 300);
        while (p.wraps < 2) p.play(1);
        assert p.bounds() == null;
        for (double length = 5; length <= 60; length += .5)
            for (double step = 20; step <= 48; step++) {
                p = new Player(1_000, length);
                p.step = step;
                p.play(300); // Silence is allowed here, a multiple of the length is not.
            }

        // Hot Cues: outside, and back or forth inside the loop.
        for (double target : new double[]{5_000, 90_000, 60_130, 60_400}) {
            p = settled();
            do p.play(1); while (p.position < 60_260 || p.position >= 60_290); // Mid-loop, away from its own return.
            p.move();
            p.position = target;
            p.send();
            assert p.bounds() == null : "cue " + target;
        }
        // Irregular repeated cues never make a loop.
        Random random = new Random(11);
        for (int run = 0; run < 200; run++) {
            p = new Player(0, 1e9);
            for (int i = 0; i < 20; i++) {
                p.position = 10_000;
                p.send();
                int packets = 5 + (i % 2) * 3 + random.nextInt(3);
                for (int j = 0; j < packets; j++) { p.move(); p.send(); assert p.bounds() == null; }
            }
        }

        // Halved, doubled, moved and left loops: the old bounds go, then the new ones are found.
        for (double[] next : new double[][]{{60_123, 60_273}, {60_123, 60_723}, {60_423, 60_723}, {59_823, 60_123}}) {
            p = settled();
            p.start = next[0];
            p.end = next[1];
            p.wraps = 0;
            p.position = Math.max(p.start, p.position);
            boolean lost = false;
            for (int i = 0; i < 200; i++) {
                p.move(); p.send();
                lost |= p.bounds() == null;
                if (lost) p.check();
                assert lost || i < 25 : "old bounds kept";
            }
            assert lost && p.bounds() != null;
        }
        p = settled();
        p.end = 1e9;
        for (int i = 0; i < 12; i++) { p.move(); p.send(); }
        assert p.bounds() == null : "left loop";

        // One lost packet, a stall, late or duplicate packets, and invalid input.
        p = settled(); p.move(); p.move(); p.send();
        assert p.bounds() == null : "lost";
        p.wraps = 0; p.settle();
        p = settled(); p.at += p.step; p.send();
        assert p.bounds() == null : "stall";
        for (long late : new long[]{0, 30_000_000}) {
            p = settled();
            p.loop.observe(p.stamp - late, (long)p.position, 1);
            assert p.bounds() == null : "order";
            p.wraps = 0; p.settle();
        }
        for (double bad : new double[]{0, -1, Double.NaN, Double.POSITIVE_INFINITY}) {
            p = settled(); p.move(); p.loop.observe(Math.round(p.at * MS), (long)p.position, bad);
            assert p.loop.bounds(Math.round(p.at * MS)) == null : "pitch";
        }
        p = settled(); p.move(); p.loop.observe(Math.round(p.at * MS), -1, 1);
        assert p.loop.bounds(Math.round(p.at * MS)) == null : "position";

        // Silence, an earlier clock and an explicit reset.
        p = settled();
        assert p.loop.bounds(p.stamp) != null && p.loop.bounds(p.stamp - 1) == null;
        assert p.loop.bounds(p.stamp + 51_000_000) == null;
        p.loop.reset();
        assert p.loop.bounds(p.stamp) == null;
        assert new PositionLoop().bounds(0) == null;
    }
}
