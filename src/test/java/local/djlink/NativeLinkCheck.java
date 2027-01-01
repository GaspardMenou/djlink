package local.djlink;

import java.net.NetworkInterface;
import java.util.Collections;
import java.util.concurrent.TimeUnit;
import java.util.function.Predicate;

/** Deliberately separate from SelfCheck. Only run in the CI network namespace. */
public final class NativeLinkCheck {
    private static Process start(String executable, int port) throws Exception {
        return new ProcessBuilder(executable, "--daemon", "--port", Integer.toString(port)).inheritIO().start();
    }

    private static void stop(Process process) throws Exception {
        process.destroy();
        if (!process.waitFor(3, TimeUnit.SECONDS)) process.destroyForcibly().waitFor();
    }

    private static SourceState await(LinkInput input, Predicate<SourceState> condition) throws Exception {
        long start = System.nanoTime();
        while (true) {
            var state = input.snapshot(System.nanoTime());
            if (condition.test(state)) return state;
            if (System.nanoTime() - start > TimeUnit.SECONDS.toNanos(25))
                throw new AssertionError("Session did not reach expected state: " + state);
            Thread.sleep(25);
        }
    }

    public static void main(String[] args) throws Exception {
        var interfaces = Collections.list(NetworkInterface.getNetworkInterfaces());
        // An unnumbered veth end may be omitted from Java's interface list when IPv6 is disabled.
        var allowed = java.util.Set.of("lo", "stage0", "unplugged0");
        if (interfaces.stream().anyMatch(i -> !allowed.contains(i.getName()))
                || NetworkInterface.getByName("stage0") == null || NetworkInterface.getByName("lo") == null)
            throw new IllegalStateException("Only run inside the isolated Link CI network");
        var app = new DjLink();
        Process first = start(args[0], 17000);
        try {
            app.startLink("17000");
            LinkInput input = app.linkInput;
            var alone = await(input, s -> Integer.valueOf(0).equals(s.peers()));
            assert !alone.fresh() && alone.bpm() == null && alone.phase() == null;
            String previous = null;
            for (int attempt = 0; attempt < 2; attempt++) {
                Process second = start(args[0], 17001);
                try {
                    var joined = await(input, s -> s.fresh() && Integer.valueOf(1).equals(s.peers()));
                    assert joined.bpm() == 120.0 && joined.phase() != null && joined.transport().equals("unknown");
                    assert !joined.sessionId().equals(previous);
                    previous = joined.sessionId();
                    var next = await(input, s -> s.fresh() && s.sequence() > joined.sequence()
                        && s.phase() != null && !s.phase().equals(joined.phase()));
                    assert next.sessionId().equals(previous) && next.bpm().equals(joined.bpm());
                    assert ((java.util.List<?>)app.state().get("sources")).size() == 1;
                    assert app.state().get("outputBpm") == null;
                    app.selectNetwork(RegressionCheck.LOCAL);
                    app.acceptStatus(RegressionCheck.status(88, 150, System.nanoTime()));
                    var state = app.state();
                    assert state.get("referenceId") != null && state.get("outputBpm").equals(150.);
                    assert app.sentClock + app.sentBeat + app.sentOsc == 0;
                    app.selectNetwork(PlayerNetwork.EMPTY);
                    System.out.println("Joined one Link peer, phase advancing, tempo 120, transport unknown");
                } finally { stop(second); }
                var lost = await(input, s -> Integer.valueOf(0).equals(s.peers()));
                assert !lost.fresh() && lost.bpm() == null && lost.phase() == null && lost.transport().equals("unknown");
                System.out.println("Peer left, session invalidated");
            }
        } finally {
            if (app.linkInput != null) app.linkInput.close();
            app.oscSocket.close();
            stop(first);
        }
    }
}
