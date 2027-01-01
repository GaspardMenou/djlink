package local.djlink;

import javax.net.ssl.*;
import java.io.*;
import java.util.*;

import static local.djlink.StageProtocol.*;

/** A single paired stage. Only this worker handles network I/O, never the output or HTTP threads. */
final class StageReceiver implements AutoCloseable {
    record Status(String id, boolean connected, Long ageMs, Double rttMs, Double jitterMs,
                  long interruptions, String error) { }
    record View(Status status, List<SourceState> sources) { }
    private record Sample(Frame frame, long received, long rtt, double jitter, long interruptions, String error) { }

    private final StageConfig config;
    private final SSLServerSocket server;
    private final Thread worker;
    private volatile SSLSocket active;
    private volatile Sample latest = new Sample(null, 0, 0, 0, 0, "En attente");

    StageReceiver(StageConfig config) throws IOException {
        this.config = config;
        server = (SSLServerSocket)config.tls().getServerSocketFactory().createServerSocket();
        server.setNeedClientAuth(true);
        server.bind(config.address(), 2);
        worker = new Thread(this::accept, "stage-monitor");
        worker.setDaemon(true);
        worker.start();
    }

    int port() { return server.getLocalPort(); }

    View view(long now) {
        Sample sample = latest;
        Frame frame = sample.frame();
        Long age = frame == null ? null : Math.max(0, now - sample.received()) / MS;
        boolean connected = age != null && age < 1000;
        var status = new Status(config.id(), connected, age, connected ? sample.rtt() / (double)MS : null,
            connected ? sample.jitter() / MS : null, sample.interruptions(),
            frame == null ? sample.error() : connected ? "" : "Réponse tardive");
        if (!connected) return new View(status, List.of());
        // Age is estimated from a local round trip. Never subtract clocks on different machines.
        long elapsed = age + sample.rtt() / (2 * MS);
        return new View(status, frame.sources().stream().map(r ->
            r.observation("bridge:" + config.id(), frame.link(), now, elapsed)).toList());
    }

    private void accept() {
        while (!server.isClosed()) {
            try (SSLSocket socket = (SSLSocket)server.accept()) {
                active = socket;
                if (server.isClosed()) return;
                config.authenticate(socket);
                monitor(socket);
            } catch (IOException | RuntimeException e) {
                if (server.isClosed()) return;
                Sample last = latest;
                boolean lost = last.frame() != null;
                String error = lost ? "Liaison interrompue" : "Connexion refusée ou interrompue";
                if (lost || !last.error().equals(error)) System.err.println("Passerelle " + config.id() + " : " + error);
                latest = new Sample(null, 0, 0, 0, last.interruptions() + (lost ? 1 : 0), error);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                return;
            } finally { active = null; }
        }
    }

    private void monitor(SSLSocket socket) throws IOException, InterruptedException {
        var in = new DataInputStream(socket.getInputStream());
        var out = new DataOutputStream(socket.getOutputStream());
        String link = UUID.randomUUID().toString();
        Frame previous = null;
        for (long seq = 1; !server.isClosed(); seq++) {
            var poll = new Poll(VERSION, config.id(), link, seq, KINDS);
            long start = System.nanoTime();
            write(out, poll);
            Frame frame = read(in, Frame.class);
            long received = System.nanoTime();
            long rtt = received - start;
            validate(poll, previous, frame, rtt);
            Sample last = latest;
            double jitter = previous == null ? 0 : last.jitter() + (Math.abs(rtt - last.rtt()) - last.jitter()) / 16;
            latest = new Sample(frame, received, rtt, jitter, last.interruptions(), "");
            if (previous == null) System.err.println("Passerelle " + config.id() + " connectée");
            previous = frame;
            Thread.sleep(50);
        }
    }

    static void validate(Poll poll, Frame previous, Frame frame, long rtt) throws IOException {
        require(rtt >= 0 && rtt <= MAX_RTT && frame.version() == VERSION && poll.id().equals(frame.id())
            && poll.link().equals(frame.link()) && frame.sequence() == poll.sequence() && token(frame.boot()));
        require(frame.sources() != null && frame.sources().size() <= KINDS.size());
        if (previous != null) require(previous.boot().equals(frame.boot())
            && frame.sampledNanos() - previous.sampledNanos() > 0);
        Set<String> kinds = new HashSet<>();
        for (Reading r : frame.sources()) {
            require(r != null);
            r.validate();
            require(poll.kinds().contains(r.kind()) && kinds.add(r.kind()));
            if (previous != null) for (Reading old : previous.sources()) {
                if (r.kind().equals(old.kind()) && r.session().equals(old.session()))
                    require(r.sequence() >= old.sequence());
            }
        }
    }

    @Override public void close() {
        worker.interrupt();
        try { server.close(); } catch (IOException ignored) { }
        SSLSocket current = active;
        if (current != null) try { current.close(); } catch (IOException ignored) { }
    }
}
