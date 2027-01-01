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
            if (!check && args.length != 1)
                throw new IllegalArgumentException("StageBridge --ports | [--check] fichier.properties");
            StageConfig config = StageConfig.read(Path.of(args[args.length - 1]));
            if (config.clock().isEmpty() && config.xone().isEmpty() && config.linkPort() == null)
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
                connect(config, now -> {
                    var sources = new ArrayList<>(inputs.snapshots(now));
                    if (link != null) sources.add(link.snapshot(now));
                    return sources;
                });
            }
        }
    }

    private static void connect(StageConfig config, LongFunction<List<SourceState>> snapshots)
        throws InterruptedException {
        String boot = UUID.randomUUID().toString();
        boolean retry = false;
        while (!Thread.currentThread().isInterrupted()) {
            try (var socket = (SSLSocket)config.tls().getSocketFactory().createSocket()) {
                socket.connect(config.address(), 2000);
                config.authenticate(socket);
                retry = false;
                System.err.println("Régie authentifiée pour " + config.id());
                serve(socket, config.id(), boot, snapshots);
            } catch (IOException e) {
                if (!retry) System.err.println("Régie indisponible, nouvelle tentative dans 2 s");
                retry = true;
                Thread.sleep(2000);
            }
        }
    }

    static void serve(SSLSocket socket, String id, String boot, LongFunction<List<SourceState>> inputs)
        throws IOException, InterruptedException {
        var in = new DataInputStream(socket.getInputStream());
        var out = new DataOutputStream(socket.getOutputStream());
        String link = null;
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
            var observations = snapshot.stream().filter(s -> poll.accepts(s.kind()))
                .map(s -> Reading.from(s, now)).toList();
            write(out, new Frame(VERSION, id, link, seq, boot, now, observations));
            Thread.sleep(50);
        }
    }
}
