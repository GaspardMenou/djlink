package local.djlink;

import javax.net.ssl.SSLSocket;
import java.io.*;
import java.nio.file.Path;
import java.util.*;
import java.util.function.LongFunction;

import static local.djlink.StageProtocol.*;

/** Standalone MIDI and Link observation process. No HTTP, DJ discovery, routing or MIDI output. */
public final class StageBridge {
    public static void main(String[] args) throws Exception {
        try (MidiInputs inputs = new MidiInputs()) {
            if (args.length == 1 && args[0].equals("--ports")) {
                for (var p : inputs.ports()) System.out.println(p.id() + "\t" + p.name() + "\t" + p.description());
                return;
            }
            boolean check = args.length == 2 && args[0].equals("--check");
            boolean managed = args.length == 2 && args[0].equals("--managed");
            Path runtime = managed ? Path.of(args[1]).toAbsolutePath().getParent() : null;
            if (!managed && !check && args.length != 1)
                throw new IllegalArgumentException("StageBridge --ports | [--check] fichier.properties");
            StageConfig config = StageConfig.read(Path.of(args[args.length - 1]));
            if (!managed && config.clock().isEmpty() && config.xone().isEmpty() && config.linkPort() == null)
                throw new IOException("Sélectionne une entrée MIDI ou le port local de Carabiner");
            if (check) {
                inputs.checkSelection(config.clock(), config.xone());
                System.out.println("Configuration lisible. Aucun port ouvert, disponibilité de Carabiner non vérifiée.");
                return;
            }
            inputs.configure(config.clock(), config.xone());
            try (LinkInput link = config.linkPort() == null ? null : new LinkInput(config.linkPort())) {
                Runtime.getRuntime().addShutdownHook(new Thread(() -> {
                    if (link != null) link.close();
                    inputs.close();
                }));
                if (link != null) link.start();
                inputs.startMonitoring();
                boolean[] reportedLoss = {false};
                connect(config, runtime, now -> {
                    var sources = new ArrayList<>(inputs.snapshots(now));
                    if (managed && !reportedLoss[0] && sources.stream().anyMatch(SourceState::portLost)) {
                        reportedLoss[0] = true;
                        System.out.println("MIDI_LOST");
                    }
                    if (link != null) sources.add(link.snapshot(now));
                    return sources;
                });
            }
        }
    }

    private static void connect(StageConfig config, Path runtime, LongFunction<List<SourceState>> snapshots)
        throws InterruptedException {
        String boot = UUID.randomUUID().toString();
        boolean retry = false;
        while (!Thread.currentThread().isInterrupted()) {
            try (var socket = (SSLSocket)config.tls().getSocketFactory().createSocket()) {
                var address = config.address();
                if (runtime != null) {
                    String ip = java.nio.file.Files.readString(runtime.resolve("address")).strip();
                    if (!ip.matches("[0-9.]{7,15}")) throw new IOException("Adresse invalide");
                    address = new java.net.InetSocketAddress(ip, address.getPort());
                }
                socket.connect(address, 2000);
                config.authenticate(socket);
                retry = false;
                System.err.println("Régie authentifiée pour " + config.id());
                if (runtime != null) System.out.println("CONNECTED");
                serve(socket, config.id(), boot, snapshots, runtime);
            } catch (IOException e) {
                if (runtime != null && !retry) System.out.println("DISCONNECTED");
                if (!retry) System.err.println("Régie indisponible, nouvelle tentative dans 2 s");
                retry = true;
                Thread.sleep(2000);
            }
        }
    }

    static void serve(SSLSocket socket, String id, String boot, LongFunction<List<SourceState>> inputs)
        throws IOException, InterruptedException {
        serve(socket, id, boot, inputs, null);
    }

    private static void serve(SSLSocket socket, String id, String boot, LongFunction<List<SourceState>> inputs,
                              Path runtime) throws IOException, InterruptedException {
        var in = new DataInputStream(socket.getInputStream());
        var out = new DataOutputStream(socket.getOutputStream());
        String link = null, lastSession = null, linkGeneration = null;
        for (long seq = 1; !socket.isClosed(); seq++) {
            Poll poll = read(in, Poll.class);
            require(poll.version() == VERSION && id.equals(poll.id()) && token(poll.link())
                && (link == null || link.equals(poll.link())) && poll.sequence() == seq);
            require(poll.kinds() != null && !poll.kinds().isEmpty() && poll.kinds().size() <= KINDS.size()
                && poll.kinds().stream().allMatch(k -> k != null && KINDS.contains(k)));
            link = poll.link();
            var snapshot = inputs.apply(System.nanoTime());
            // A callback may run during collection. Date all observations after taking the snapshot.
            long now = System.nanoTime();
            var observations = new ArrayList<Reading>();
            for (var source : snapshot) {
                if (!poll.accepts(source.kind())) continue;
                String session = source.sessionId();
                if (LINK.equals(source.kind())) {
                    // Scope each new session to its first poll on this connection. The receiver
                    // can reject an old generation without storing a history of reconnects.
                    if (!session.equals(lastSession)) {
                        lastSession = session;
                        linkGeneration = Long.toString(seq);
                    }
                    session = linkGeneration;
                }
                observations.add(Reading.from(source, now, session));
            }
            write(out, new Frame(VERSION, id, link, seq, boot, now, observations,
                runtime == null ? null : Levels.load(runtime.resolve("meters.json"))));
            Thread.sleep(50);
        }
    }
}
