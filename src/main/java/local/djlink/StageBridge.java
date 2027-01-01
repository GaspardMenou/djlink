package local.djlink;

import javax.net.ssl.SSLSocket;
import java.io.*;
import java.nio.file.Path;
import java.util.*;
import java.util.function.LongFunction;

import static local.djlink.StageProtocol.*;

/** Standalone MIDI observation process. No HTTP, DJ discovery, routing or MIDI output. */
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
            if (config.clock().isEmpty() && config.xone().isEmpty())
                throw new IOException("Sélectionne au moins une entrée MIDI");
            if (check) {
                var ports = inputs.ports();
                for (String id : List.of(config.clock(), config.xone()))
                    if (!id.isEmpty() && ports.stream().noneMatch(p -> id.equals(p.id())))
                        throw new IOException("Entrée MIDI absente");
                System.out.println("Configuration lisible, entrées présentes. Aucun port ouvert.");
                return;
            }
            inputs.configure(config.clock(), config.xone());
            Runtime.getRuntime().addShutdownHook(new Thread(inputs::close));
            inputs.startMonitoring();
            String boot = UUID.randomUUID().toString();
            boolean retry = false;
            while (!Thread.currentThread().isInterrupted()) {
                try (var socket = (SSLSocket)config.tls().getSocketFactory().createSocket()) {
                    socket.connect(config.address(), 2000);
                    config.authenticate(socket);
                    retry = false;
                    System.err.println("Régie authentifiée pour " + config.id());
                    serve(socket, config.id(), boot, inputs::snapshots);
                } catch (IOException e) {
                    if (!retry) System.err.println("Régie indisponible, nouvelle tentative dans 2 s");
                    retry = true;
                    Thread.sleep(2000);
                }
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
            long now = System.nanoTime();
            var observations = inputs.apply(now).stream().filter(s -> poll.kinds().contains(s.kind()))
                .map(Reading::from).toList();
            write(out, new Frame(VERSION, id, link, seq, boot, now, observations));
            Thread.sleep(50);
        }
    }
}
