# Observer une session Ableton Link

La régie peut afficher une session Link captée sur l’ordinateur local ou sur le Pi de scène. La carte regroupe les autres participants vus par Carabiner. Elle ne permet pas de savoir quelle machine joue, sur quelle voie du Xone elle arrive, ni quel clip sera lancé ensuite. Elle ne change pas le master PRO DJ LINK. La [vue Régie LIVE](regie-live.md) permet une sélection explicite pour la lumière. Une session dont le transport est inconnu reste suspendue.

## Activer le suivi sur un banc isolé

1. Choisis **un seul point d’écoute par réseau Link**, en régie ou sur le Pi. Si deux instances de Carabiner sont lancées sur le même LAN, elles peuvent se voir mutuellement, même en l’absence de musicien.
2. Sur cet hôte, récupère séparément [Carabiner 1.3.0](https://github.com/Deep-Symmetry/carabiner/releases/tag/v1.3.0) pour ton architecture. Sur un système Linux ARM64, la distribution correspondante est `Carabiner_Linux_arm64.gz`. Décompresse-la. Garde le port TCP local accessible uniquement sur `127.0.0.1`. N’expose pas le service au LAN.
3. Lance Carabiner sur le réseau de test. **Ce programme rejoint lui-même le réseau Link** et peut donc apparaître comme participant sur les autres appareils. DJ Link demande seulement `status` sur la boucle locale. Il n’active ni la synchronisation Start/Stop ni une commande de tempo.
4. Active le suivi avec une des deux méthodes ci-dessous. Le réglage est désactivé par défaut. Pour le retirer, supprime le paramètre et redémarre le processus concerné. Arrête aussi Carabiner pour quitter le réseau Link.

### Sur le poste de régie

Exemple depuis le répertoire du JAR, une fois Carabiner lancé sur son port habituel. Ferme d’abord toute autre instance du moteur sur ce poste.

```sh
java -Ddjlink.linkPort=17000 -jar djlink-1.1.0.jar
```

La variable d’environnement `DJLINK_LINK_PORT` du moteur est également acceptée. La propriété Java est prioritaire. Le [validateur de Carabiner 1.3.0](https://github.com/Deep-Symmetry/carabiner/blob/v1.3.0/carabiner.cpp#L19-L24) accepte les ports 1 à 32767. Aucun hôte distant ne peut être indiqué.

### Sur le Raspberry Pi

Suis [l’appairage de la passerelle](entrees-midi-et-pi.md#appairage) puis ajoute cette ligne à `scene.properties` sur le Pi.

```properties
linkPort=17000
```

Les entrées `clock` et `xone` peuvent rester vides. Utilise le JAR du lot 3 ou ultérieur aux deux extrémités. Lance Carabiner sur le Pi, puis exécute les commandes suivantes.

```sh
java -cp djlink-1.1.0.jar local.djlink.StageBridge --check /chemin/prive/scene.properties
java -Djava.awt.headless=true -cp djlink-1.1.0.jar local.djlink.StageBridge /chemin/prive/scene.properties
```

Le contrôle préalable vérifie la configuration sans rejoindre de session. Seules les observations empruntent la liaison TLS de scène. La régie conserve le suivi MIDI et Xone des passerelles du lot 2. Deux points d’écoute sur des réseaux distincts sont affichés séparément.

## Lire la carte « Entrées en direct »

| Indication | Interprétation |
| --- | --- |
| Aucun participant | Carabiner répond avec zéro pair. Son tempo interne n’est pas affiché. |
| Service indisponible | Connexion locale absente ou aucun état valide depuis une seconde. Vérifie le processus et le numéro de port. Le client réessaie automatiquement. |
| Un ou plusieurs participants | Le tempo partagé est disponible. La phase est la fraction du temps musical observé dans le dernier message, sans projection sur une horloge distante. |
| Transport inconnu | Aucun état de lecture explicite n’a été reçu. Une phase qui avance ne prouve pas qu’un appareil joue. Le transport de session peut différer de celui des participants. |
| Liaison perdue | La passerelle ne répond plus. Les observations distantes sont retirées. Les entrées locales continuent à fonctionner. |

Le client interroge le service environ toutes les 100 ms. Le champ `peers` de la source `kind=link` dans `GET /api/state` vaut zéro, un nombre positif ou `null` si le service ne répond pas. Une reconnexion ou le retour du premier pair crée une nouvelle session. Un tempo valide sans beat reste visible sans phase. Le tempo est limité à la plage du moteur, de 20 à 400 BPM. La phase affichée expire après 150 ms, localement comme via le Pi. Il n’y a ni transfert audio ni garantie de précision à la frame.

## Vérifications reproductibles

- `./check.sh` utilise un faux serveur TCP local. Vérifier les messages fragmentés ou groupés, le tempo seul, le transport explicite ou absent, l’expiration et le retour. Le test échoue si le client envoie autre chose qu’une demande de statut. Le test TLS combine Link, MIDI et Xone.
- Le lancement manuel de la CI **macOS and Linux apps** ajoute un essai Linux ARM64. Il vérifie l’empreinte de Carabiner, démarre deux processus dans un espace réseau isolé et vérifie la phase, le maintien à 120 BPM, le départ et le retour d’un pair. Aucun binaire Carabiner n’est ajouté aux archives de DJ Link.
- Sur le Pi cible, hors spectacle, laisse les sorties coupées et connecte une seule application compatible. Vérifie l’apparition du pair puis modifie le tempo depuis cette application. Coupe le pair, relance-le et arrête ensuite Carabiner. Vérifie la distinction entre absence de participant et perte de service. Contrôle le maintien du master CDJ et mesure les délais au récepteur avant toute utilisation en régie.

Voir le [protocole Carabiner](https://github.com/Deep-Symmetry/carabiner/blob/v1.3.0/README.md#protocol), le [manuel Link d’Ableton](https://www.ableton.com/en/live-manual/12/synchronizing-with-link-tempo-follower-and-midi/) et [les licences](../THIRD_PARTY.md#service-ableton-link-facultatif).
