package local.djlink;

import java.io.IOException;
import java.net.BindException;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.SocketTimeoutException;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.List;
import java.util.Objects;
import java.util.concurrent.ThreadLocalRandom;
import java.util.function.Predicate;

/** A fake Carabiner only. Bind the server before starting the input and keep it bound through close. */
final class LinkInputCheck {
    private static final long MS = 1_000_000L;
    private static final byte[] REQUEST = "status\n".getBytes(StandardCharsets.US_ASCII);
    private static final String LIVE = "status { :peers 2 :bpm 128.500000 :start 73743731220 :beat -2.250000 }\n";

    static void run() throws Exception {
        for (int port : List.of(-1, 0, 32768, 65535)) {
            try { new LinkInput(port); throw new AssertionError("Invalid port " + port); }
            catch (IllegalArgumentException expected) { }
        }
        for (int port : List.of(1, 32767)) new LinkInput(port).close();
        try (var server = server()) {
            var input = new LinkInput(server.getLocalPort());
            try (input) { lifecycle(server, input); }
            input.start();
            noConnection(server, 650);
        }
        System.out.println("OK — passive Link status, TCP framing, peers, expiry, reconnect and close.");
    }

    private static void lifecycle(ServerSocket server, LinkInput input) throws Exception {
        noConnection(server, 120);
        var initial = input.snapshot(System.nanoTime());
        unavailable(initial, null);
        assert initial.sequence() == 0 && initial.observedMs() == null && initial.ageMs() == null;
        input.start();
        input.start();
        SourceState previous;
        long lost;
        try (var socket = accept(server)) {
            previous = observations(socket, input);
            lost = System.nanoTime();
            socket.shutdownOutput();
            unavailable(await(input, s -> s.peers() == null), null);
            assert System.nanoTime() - lost < 500 * MS : "Socket loss must not wait for expiry";
            untilClosed(socket);
        }
        try (var socket = accept(server)) {
            assert System.nanoTime() - lost >= 300 * MS : "Missing reconnect delay";
            send(socket, LIVE);
            var resumed = await(input, SourceState::fresh);
            assert !previous.sessionId().equals(resumed.sessionId()) && resumed.sequence() == 1;
            expiry(socket, input, resumed);
        }
        for (String excess : List.of("x".repeat(1025), "\n".repeat(300))) {
            try (var socket = accept(server)) {
                send(socket, LIVE);
                previous = await(input, SourceState::fresh);
                send(socket, excess);
                untilClosed(socket);
                var lostInput = await(input, s -> s.peers() == null);
                unavailable(lostInput, null);
                assert lostInput.ageMs() < 500 : "Excessive input must close before normal expiry";
            }
        }
        try (var socket = accept(server)) {
            send(socket, LIVE);
            var resumed = await(input, SourceState::fresh);
            assert !previous.sessionId().equals(resumed.sessionId());
            input.close();
            unavailable(input.snapshot(System.nanoTime()), null);
            untilClosed(socket);
        }
    }

    private static SourceState observations(Socket socket, LinkInput input) throws Exception {
        send(socket, LIVE.substring(0, 25));
        long start = System.nanoTime();
        for (int i = 0; i < 3; i++) request(socket);
        assert System.nanoTime() - start >= 180 * MS : "Requests too frequent";
        assert input.snapshot(System.nanoTime()).sequence() == 0 : "Partial line accepted";
        send(socket, LIVE.substring(25));
        var first = await(input, SourceState::fresh);
        assert first.id().equals("link:session") && first.kind().equals("link") && first.label().equals("Ableton Link");
        assert first.origin().equals("direct") && first.position() == null && first.unit() == null;
        assert first.controls() == null && !first.portLost() && first.sequence() == 1 && first.peers() == 2;
        assert first.bpm() == 128.5 && first.phase() == .75 && first.transport().equals("unknown");
        assert first.capabilities().equals(List.of("tempo", "phase"));
        assert first.ageMs() >= 0 && first.observedMs() != null;
        assert input.snapshot(System.nanoTime()).sequence() == 1 && SourceState.reference(List.of(first), first.id()) == null;

        send(socket, "status {:peers 1 :bpm 120}\nstatus {:bpm 124 :peers 3 :playing true :beat 16.125}\n");
        var playing = await(input, s -> s.sequence() >= 3);
        assert playing.sequence() == 3 && first.sessionId().equals(playing.sessionId());
        assert playing.peers() == 3 && playing.phase() == .125 && playing.transport().equals("playing");
        assert playing.capabilities().equals(List.of("tempo", "phase", "transport"));

        send(socket, "status { :peers 1 :bpm 125 :playing false }\n");
        var stopped = await(input, s -> s.sequence() == 4);
        assert stopped.transport().equals("stopped") && stopped.phase() == null;
        assert stopped.capabilities().equals(List.of("tempo", "transport"));
        send(socket, "status {:peers 1 :bpm 120}\n");
        var tempo = await(input, s -> s.sequence() == 5);
        assert tempo.transport().equals("unknown") && tempo.bpm() == 120 && tempo.phase() == null;
        assert tempo.capabilities().equals(List.of("tempo"));

        send(socket, "other {:peers 2 :bpm 120}\nstatus {:peers 1 :bpm NaN}\nstatus {:peers 1 :bpm 123 :beat Infinity}\n"
            + "status {:peers -1 :bpm 123}\nstatus {:peers 2 :peers 1 :bpm 127}\nstatus {:bpm 120}\n"
            + "status {:peers 1 :bpm 124 :playing 1}\n");
        var unknown = await(input, s -> s.bpm() != null && s.bpm() == 124);
        assert unknown.sequence() == 6 && unknown.transport().equals("unknown");
        send(socket, "status {:peers 0 :bpm 124 :beat 13.25 :playing true}\n");
        var alone = await(input, s -> !s.fresh());
        unavailable(alone, 0);
        assert alone.sequence() == 7;
        send(socket, LIVE);
        var returned = await(input, SourceState::fresh);
        assert !first.sessionId().equals(returned.sessionId()) && returned.sequence() == 1;
        return returned;
    }

    private static void expiry(Socket socket, LinkInput input, SourceState state) throws Exception {
        long observed = state.observedMs() * MS;
        var delayed = input.snapshot(observed + 151 * MS);
        assert delayed.fresh() && delayed.bpm() != null && delayed.phase() == null;
        assert !delayed.capabilities().contains("phase");
        assert input.snapshot(observed + 999 * MS).fresh();
        unavailable(input.snapshot(observed + 1001 * MS), null);
        for (int i = 0; i < 5; i++) request(socket);
        send(socket, "status {:peers 1 :bpm invalid}\nstatus { :peers 2 :bpm 120 }"); // No final LF.
        untilClosed(socket);
        var stale = await(input, s -> !s.fresh());
        unavailable(stale, null);
        assert stale.ageMs() >= 1000 && stale.sequence() == state.sequence();
        assert stale.observedMs().equals(state.observedMs()) : "Invalid lines must not refresh status";
    }

    private static void unavailable(SourceState state, Integer peers) {
        assert !state.fresh() && state.capabilities().isEmpty() && Objects.equals(state.peers(), peers);
        assert state.bpm() == null && state.phase() == null && state.transport().equals("unknown") && !state.portLost();
    }

    private static SourceState await(LinkInput input, Predicate<SourceState> condition) throws Exception {
        long start = System.nanoTime();
        do {
            var state = input.snapshot(System.nanoTime());
            if (condition.test(state)) return state;
            Thread.sleep(2);
        } while (System.nanoTime() - start < 2000 * MS);
        throw new AssertionError("Unexpected Link state " + input.snapshot(System.nanoTime()));
    }

    private static ServerSocket server() throws IOException {
        var local = InetAddress.getByName("127.0.0.1");
        // OS-assigned ephemeral ports are often outside the configured Carabiner range.
        for (int i = 0; i < 50; i++) {
            try { return new ServerSocket(ThreadLocalRandom.current().nextInt(20000, 32768), 2, local); }
            catch (BindException busy) { }
        }
        throw new IOException("No free loopback port");
    }

    private static void noConnection(ServerSocket server, int timeout) throws IOException {
        server.setSoTimeout(timeout);
        try (Socket socket = server.accept()) { throw new AssertionError("Unexpected connection " + socket); }
        catch (SocketTimeoutException expected) { }
    }

    private static Socket accept(ServerSocket server) throws IOException {
        server.setSoTimeout(3000);
        Socket socket = server.accept();
        socket.setSoTimeout(2000);
        assert socket.getInetAddress().getHostAddress().equals("127.0.0.1");
        request(socket);
        return socket;
    }

    private static void send(Socket socket, String text) throws IOException {
        socket.getOutputStream().write(text.getBytes(StandardCharsets.US_ASCII));
    }

    private static boolean readRequest(Socket socket) throws IOException {
        byte[] bytes = socket.getInputStream().readNBytes(REQUEST.length);
        if (bytes.length == 0) return false;
        if (!Arrays.equals(bytes, REQUEST)) throw new AssertionError("Expected only status followed by LF");
        return true;
    }

    private static void request(Socket socket) throws IOException {
        if (!readRequest(socket)) throw new AssertionError("Connection closed before poll");
    }

    private static void untilClosed(Socket socket) throws IOException {
        for (int i = 0; i < 20; i++) {
            if (!readRequest(socket)) return;
        }
        throw new AssertionError("Client failed to close");
    }
}
