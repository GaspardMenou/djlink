# Entrées MIDI et passerelle de scène · lot 2

**Version expérimentale pour essais hors spectacle.** Une machine live et un Xone:96 peuvent être suivis sur l’ordinateur de régie. Une passerelle facultative peut en observer deux autres sur scène. Le Pi fonctionne seul en Java, sans interface graphique ni découverte PRO DJ LINK. Les lecteurs restent gérés par le moteur de régie.

Activer ces entrées laisse le master CDJ et le routage lumière inchangés. Pour utiliser le tempo de la machine en sortie, choisis explicitement sa session dans la [vue Régie LIVE](regie-live.md). Pour les essais, laisse MIDI et OSC désactivés et déconnecte le DMX. Aucun pilotage artiste, transfert audio, Ableton Link natif ou timecode sur la passerelle. Le [repère visuel de segment CDJ](sequences.md) reste local à la régie.

## Essai local sans Pi

1. Relie la **sortie** MIDI de la machine à une entrée USB-MIDI dédiée, avec l’adaptateur DIN ou TRS adapté. Laisse le retour vers l’artiste débranché. Pour le Xone, utilise l’USB MIDI. **Ne branche jamais X:LINK à Ethernet, au Pi ou au PC.** Voir [l’avertissement d’Allen & Heath](https://support.allen-heath.com/hc/en-gb/articles/24249679937297-Xone-96-X-link-with-K-series).
2. Sur l’hôte de DJ Link, ouvre [la régie locale](http://localhost:8080), puis **Entrées**. Sélectionne deux ports distincts ou laisse une entrée désactivée. Confirme. Au redémarrage du moteur, les deux entrées locales sont désactivées.
3. Vérifie **Entrées en direct**. Déplace chaque fader du Xone. Associe chaque voie à la machine ou au lecteur voulu. L’association vaut pour cette page et ces sessions uniquement. Reconfirme-la après remplacement, perte de session ou reconnexion de la passerelle.
4. Si un port disparaît, vérifie le câblage, actualise la liste, puis confirme à nouveau le port. Le contrôle de présence s’effectue toutes les 500 ms. Deux ports portant la même identité sont refusés. Un pilote peut masquer un remplacement très rapide ou nommer différemment les deux directions d’un même appareil. Le blocage par nom ne remplace donc pas le câblage à sens unique. **Avant un échange USB**, désactive le port ou arrête la passerelle. Si le nombre de ports reste identique entre deux contrôles, Java Sound peut conserver son cache et les anciennes valeurs. En cas de doute, redémarre le processus concerné puis vérifie chaque mouvement sur la régie.

| Ce que tu vois | Comment l’interpréter |
| --- | --- |
| BPM sans lecture | La clock à 24 impulsions par temps suffit pour estimer le tempo après 12 intervalles. Sans ordre de transport, la lecture reste inconnue. |
| Phase inconnue | Start ou une position MIDI suivie de lecture est nécessaire. La phase observée disparaît après 150 ms sans impulsion. Un trou dans la clock peut exiger un nouveau Start ou une position. |
| Signal perdu | Après 2 s sans événement de la machine, le tempo et le transport sont invalidés. Une clock qui continue après Stop peut afficher un BPM à l’arrêt. |
| Fader inconnu ou 0 | Sur le canal 16, les CC 0 à 3 décrivent les quatre voies, le CC 5 le crossfader. Avant le premier mouvement, la position est inconnue. Zéro est une vraie mesure. Un fader immobile garde sa position tant que le port et la liaison sont valides. Aucun niveau audio n’est déduit. [Table MIDI Xone:96](https://support.allen-heath.com/hc/en-gb/articles/43084536824849-Xone-96-MIDI-Implementation) |

## Option Raspberry Pi

**Bêta 6** · Le plus simple est d’utiliser l’[image dédiée avec administration web et appairage persistant](image-pi.md). Le guide ci-dessous décrit l’autre méthode, à réserver aux installations qui maintiennent déjà leurs certificats. Une configuration manuelle du serveur désactive l’appairage automatique. Pour le détail des nouveaux boutons et des niveaux audio, consulte les guides [MIDI Xone:96](xone-midi.md) et [mesures USB](mesures-xone.md).

### Configuration manuelle

Prévoir un réseau technique filaire isolé, une adresse fixe sur la régie, un Pi ARM64 avec Java 17 ou ultérieur et accès aux entrées [Java Sound](https://docs.oracle.com/en/java/javase/17/docs/api/java.desktop/javax/sound/midi/MidiDevice.html). La compatibilité du pilote et du système du Pi reste à qualifier. Utilise le même `djlink-1.1.0.jar` des deux côtés, disponible dans la [bêta 6](https://github.com/GaspardMenou/djlink/releases/tag/v1.1.0-beta.6) avec son empreinte SHA-256 ou compilé dans `target/` avec `python3 build.py`. Le paquet Linux de bureau x86_64 ne convient pas au Pi.

Le Pi ouvre une connexion vers le port TCP 8443 de la régie. Filtre ce port pour le Pi uniquement. Garde le serveur HTTP 8080 sur un réseau de confiance, sans accès public ni redirection de port. L’authentification mutuelle couvre la liaison de scène. Les pages de suivi HTTP restent lisibles sur le LAN. N’active aucun routage entre les réseaux.

### Appairage

Sur chaque machine, dans un répertoire privé hors dépôt, crée une identité distincte. Utilise un mot de passe aléatoire différent dans le fichier local `password`, accessible au seul compte du service. Exemple sous macOS ou Linux avec un JDK et [keytool](https://docs.oracle.com/en/java/javase/17/docs/specs/man/keytool.html). Exécute une fois avec `role=regie` en régie et une fois avec `role=scene` sur le Pi.

```sh
umask 077
role=regie
keytool -genkeypair -alias "$role" -keyalg EC -groupname secp256r1 \
  -storetype PKCS12 -keystore "$role.p12" -storepass:file password \
  -dname "CN=$role" -validity 365
keytool -exportcert -rfc -alias "$role" -keystore "$role.p12" \
  -storepass:file password -file "$role.cer"
keytool -printcert -file "$role.cer"
```

Échange seulement les certificats publics `.cer`. Compare leurs empreintes SHA-256 avec celles lues directement sur la machine d’origine. Conserve les fichiers `.p12` et les mots de passe sur leur hôte. Vérifie les dates des deux machines. Pour révoquer un Pi perdu, coupe son accès réseau et redémarre la régie avec la passerelle désactivée. Pour un remplaçant, utilise une nouvelle identité et remplace le certificat autorisé avant réactivation.

### Régie

Exemple de `regie.properties`. Remplace l’adresse d’exemple par **l’adresse de la régie** sur le réseau technique. Les chemins relatifs partent du dossier du fichier de configuration.

```properties
id=scene-1
address=192.0.2.10
port=8443
identity=regie.p12
passwordFile=password
peer=scene.cer
```

Lance un seul moteur de régie. Depuis le répertoire du JAR, avec un chemin de configuration adapté à la machine, utilise la commande suivante.

```sh
java -Ddjlink.stageConfig=/chemin/prive/regie.properties -jar djlink-1.1.0.jar
```

L’alternative est la variable d’environnement `DJLINK_STAGE_CONFIG` du moteur. Sans configuration, aucun port de passerelle n’est ouvert. Une configuration invalide laisse le moteur local disponible et signale l’erreur. Corrige-la puis redémarre le moteur.

### Scène

Sur le Pi, liste les entrées sans les ouvrir. **Utilise la classe StageBridge**. Un lancement avec `java -jar` sur le Pi démarrerait un deuxième moteur de régie.

```sh
java -cp djlink-1.1.0.jar local.djlink.StageBridge --ports
```

Crée `scene.properties` avec le même identifiant et la même adresse de régie. Copie les identifiants de la première colonne dans `clock` et `xone`. Laisse vide le rôle inutilisé. Au moins une entrée est nécessaire. À partir du lot 3, [une session Link](ableton-link.md) peut aussi être suivie seule avec le paramètre `linkPort`.

```properties
id=scene-1
address=192.0.2.10
port=8443
identity=scene.p12
passwordFile=password
peer=regie.cer
clock=IDENTIFIANT_MACHINE
xone=IDENTIFIANT_XONE
```

```sh
java -cp djlink-1.1.0.jar local.djlink.StageBridge --check /chemin/prive/scene.properties
java -Djava.awt.headless=true -cp djlink-1.1.0.jar local.djlink.StageBridge /chemin/prive/scene.properties
```

La première commande contrôle les fichiers et l’unicité des entrées sans ouvrir de port MIDI ni tester le réseau. La seconde lance le suivi. En cas de perte USB, vérifie les appareils avec `--ports`, corrige la configuration si nécessaire puis relance **le processus StageBridge** pour confirmer. Une coupure réseau seule provoque de nouvelles tentatives toutes les deux secondes, sans rouvrir les ports MIDI.

### Diagnostic et recette

- La régie exige [TLS 1.3 avec certificat client](https://docs.oracle.com/en/java/javase/17/docs/api/java.base/javax/net/ssl/SSLServerSocket.html) et vérifie le certificat prévu. Le Pi vérifie également celui de la régie. La liaison accepte un seul Pi. Le protocole v1 demande un état complet au plus 20 fois par seconde, avec une seule requête en cours et 4 096 octets au maximum par message. Les identifiants de liaison, de démarrage et de source, les séquences et les temps monotones sont vérifiés. Aucune commande MIDI ne transite.
- L’écran affiche le temps aller-retour, la variation lissée de ce temps et le nombre de connexions établies puis interrompues. Ce compteur ne mesure pas les pertes de paquets TCP. L’âge affiché ajoute une estimation du trajet égale à la moitié de l’aller-retour. Les horloges des deux hôtes ne sont pas synchronisées. La phase affichée est une observation, sans garantie de précision à la frame.
- Coupe le câble réseau sur un banc isolé. Après une seconde sans état valide, les sources distantes disparaissent. Les lecteurs et les entrées locales doivent rester disponibles. Au retour, contrôle la nouvelle session et les positions actuelles des faders. Aucun rattrapage de beats. Recommence après un redémarrage de chaque côté.
- Les tests automatisés de `./check.sh` utilisent des ports fictifs et une liaison TLS sur loopback. Avant tout usage en spectacle, vérifier le matériel réel, les pertes et reprises USB, la charge pendant une heure et les écarts de temps au récepteur. Consigner médiane, p95 et maximum, avec le matériel et la charge utilisés.
