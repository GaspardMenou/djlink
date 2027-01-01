package local.djlink;

import javax.net.ssl.*;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.KeyStore;
import java.security.cert.CertificateFactory;
import java.security.cert.X509Certificate;
import java.util.Arrays;
import java.util.Properties;

/** One explicitly paired endpoint. Never use the platform's public trust store for the stage link. */
record StageConfig(String id, InetSocketAddress address, SSLContext tls, X509Certificate peer,
                   String clock, String xone, Integer linkPort) {
    static Integer linkPort(String value) {
        if (value == null || value.isBlank()) return null;
        int port = Integer.parseInt(value.strip());
        if (port < 1 || port > LinkInput.MAX_PORT) throw new IllegalArgumentException("Port Carabiner invalide");
        return port;
    }

    static StageConfig read(Path file) throws Exception {
        Properties p = new Properties();
        try (var reader = Files.newBufferedReader(file)) { p.load(reader); }
        String id = required(p, "id");
        if (!id.matches("[A-Za-z0-9_-]{1,48}")) throw new IOException("Identifiant de passerelle invalide");
        int port = Integer.parseInt(p.getProperty("port", "8443"));
        var address = new InetSocketAddress(required(p, "address"), port);
        if (port == 0 || address.isUnresolved() || address.getAddress().isAnyLocalAddress()
            || address.getAddress().isMulticastAddress()) throw new IOException("Adresse de régie invalide");

        Path dir = file.toAbsolutePath().getParent();
        var identity = KeyStore.getInstance("PKCS12");
        var keys = KeyManagerFactory.getInstance(KeyManagerFactory.getDefaultAlgorithm());
        char[] password = Files.readString(dir.resolve(required(p, "passwordFile"))).stripTrailing().toCharArray();
        if (password.length == 0) throw new IOException("Mot de passe absent");
        try (var input = Files.newInputStream(dir.resolve(required(p, "identity")))) {
            identity.load(input, password);
            if (identity.size() != 1 || !identity.isKeyEntry(identity.aliases().nextElement()))
                throw new IOException("Le fichier PKCS12 doit contenir une seule identité");
            if (!(identity.getCertificate(identity.aliases().nextElement()) instanceof X509Certificate local))
                throw new IOException("Certificat local absent");
            local.checkValidity();
            keys.init(identity, password);
        } finally { Arrays.fill(password, '\0'); }

        X509Certificate peer;
        try (var input = Files.newInputStream(dir.resolve(required(p, "peer")))) {
            peer = (X509Certificate) CertificateFactory.getInstance("X.509").generateCertificate(input);
        }
        peer.checkValidity();
        if (identity.getCertificateAlias(peer) != null) throw new IOException("Les deux identités doivent être distinctes");
        var trust = KeyStore.getInstance("PKCS12");
        trust.load(null, null);
        trust.setCertificateEntry("peer", peer);
        var trusted = TrustManagerFactory.getInstance(TrustManagerFactory.getDefaultAlgorithm());
        trusted.init(trust);
        var context = SSLContext.getInstance("TLSv1.3");
        context.init(keys.getKeyManagers(), trusted.getTrustManagers(), null);
        return new StageConfig(id, address, context, peer, p.getProperty("clock", ""), p.getProperty("xone", ""),
            linkPort(p.getProperty("linkPort")));
    }

    private static String required(Properties options, String key) throws IOException {
        String value = options.getProperty(key, "").strip();
        if (value.isEmpty()) throw new IOException("Paramètre de passerelle manquant : " + key);
        return value;
    }

    void authenticate(SSLSocket socket) throws IOException {
        socket.setEnabledProtocols(new String[]{"TLSv1.3"});
        socket.setTcpNoDelay(true);
        socket.setSoTimeout(3000);
        socket.startHandshake();
        // Pin the provisioned leaf even if a CA certificate was supplied by mistake.
        if (!peer.equals(socket.getSession().getPeerCertificates()[0]))
            throw new SSLPeerUnverifiedException("Certificat inattendu");
        try { peer.checkValidity(); }
        catch (java.security.cert.CertificateException e) { throw new SSLPeerUnverifiedException("Certificat expiré"); }
        socket.setSoTimeout(1500);
    }
}
