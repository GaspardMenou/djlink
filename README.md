# DJ Link

Application pour suivre un **XDJ-AZ en mode quatre decks** sur Ethernet et envoyer son tempo à une régie lumière. Détection automatique, titres et artistes, waves couleur, position de lecture, pitch, master, sync, boucles et cues lorsqu’ils sont transmis.

[Premier démarrage](#premier-démarrage) · [Guides](docs/README.md) · [Aide](https://github.com/GaspardMenou/djlink/blob/main/SUPPORT.md) · [Contribuer](https://github.com/GaspardMenou/djlink/blob/main/CONTRIBUTING.md) · [Licence EPL-2.0](LICENSE)

## Télécharger DJ Link 1.1.0 bêta 4

Choisis l’archive de ton système sur la [page de la version](https://github.com/GaspardMenou/djlink/releases/tag/v1.1.0-beta.4) ou utilise un lien direct ci-dessous. Java est inclus. Conserve le dossier complet après extraction.

| Système | Téléchargement | Démarrage |
| --- | --- | --- |
| Windows 11 x64 | [ZIP Windows](https://github.com/GaspardMenou/djlink/releases/download/v1.1.0-beta.4/DJLink-Windows-beta4.zip) | Lance `DJLink/DJLink.exe` avec Edge installé. |
| Mac Apple Silicon | [ZIP Mac série M](https://github.com/GaspardMenou/djlink/releases/download/v1.1.0-beta.4/DJLink-macOS-arm64-beta4.zip) | Glisse **DJ Link.app** dans Applications. |
| Mac Intel | [ZIP Mac Intel](https://github.com/GaspardMenou/djlink/releases/download/v1.1.0-beta.4/DJLink-macOS-x86_64-beta4.zip) | Glisse **DJ Link.app** dans Applications. |
| Linux x86_64 | [Archive Linux](https://github.com/GaspardMenou/djlink/releases/download/v1.1.0-beta.4/DJLink-Linux-x86_64-beta4.tar.gz) | Lance `./DJLink/bin/DJLink` depuis un terminal. |

Les fichiers `.sha256` servent à vérifier les téléchargements. Sur Mac, la signature locale ne comporte ni certificat Developer ID ni notarisation Apple. macOS peut bloquer cette version de test. Vérifie la provenance et l’empreinte de l’archive avant installation.

## Premier démarrage

1. **Sans lecteur**, ouvre **Simulateur** pour essayer les quatre decks, le zoom et les couleurs. À 1 min 05, le deck 3 entre en boucle. Utilise **Retour au direct** pour quitter la simulation.
2. **Avec le XDJ-AZ**, branche le lecteur et l’ordinateur sur le même réseau de confiance. Ouvre DJ Link, charge un morceau analysé et vérifie le panneau **Réseau**.
3. **Depuis un autre écran**, ouvre `http://ADRESSE_DU_SERVEUR:8080/` sur le même réseau. Le monitoring est accessible sans authentification. Réserve ce réseau à la régie.
4. **Pour envoyer le tempo**, choisis une destination dans [Régie lumière](#lumière) sur le poste serveur. Les sorties sont coupées au lancement. Vérifie le résultat côté réception avant le spectacle.

Pour une première installation, consulte la [fiche d’essai en régie](docs/recette-regie.md). Pour compiler le projet, choisis [macOS](#construire-sur-mac), [Linux](#linux) ou [Windows](#windows).

## Régie bêta 4

**Grille** place les quatre decks en carré à partir de 940 px de largeur. **Bandes** permet de comparer les morceaux sur toute la largeur. L’interface garde le choix en mémoire et adapte la hauteur des waves à la fenêtre et aux decks affichés. Une fenêtre plus étroite passe sur une colonne. Les boutons 1 à 4 masquent ou réaffichent chaque deck. Les decks vides sont réduits au démarrage.

Le voyant rouge **ON AIR** suit le routage signalé par le lecteur. **OFF AIR** indique un routage inactif et **AIR —** une information inconnue. Ce voyant est indépendant de la lecture, du tempo master et du niveau sonore.

**Couleurs** permet de conserver la wave d’origine, de teinter chaque deck ou de choisir une palette. **Personnalisé** règle les couleurs des pics faibles, moyens et forts dans la vue détaillée et la vue d’ensemble. Le réglage est local au navigateur. Le zoom commun va de **0,5 à 32 secondes** avec le curseur, les boutons +/− ou Ctrl + molette.

**Simulateur** lance une session de deux minutes avec quatre morceaux fictifs, des passages de master, des pauses et une boucle sur le deck 3 à 1 min 05. Utilise Pause ou le curseur pour examiner une transition. Cette page ne commande aucune sortie et ne coupe pas celles du moteur en direct. **Retour au direct** rouvre la régie. Pour obtenir une page autonome utilisable sans serveur, exécute `python3 scripts/build-demo.py` puis ouvre `target/DJ-Link-Simulateur.html`.

Le bouton **Mixer** ajoute une rangée sous chaque forme d’onde pour le niveau, les positions HI/MID/LOW, Sound Color FX et Beat FX. Avec la source Ethernet actuelle, ces valeurs et le niveau audio master sont indisponibles. Le badge **Master** identifie le deck qui donne le tempo. **Mixer → Démo** affiche des exemples fictifs en lecture seule dans cette fenêtre, même sans XDJ-AZ. Les formes d’onde et les sorties MIDI/OSC continuent de suivre le moteur live. Fermer le Mixer désactive la démo. Les sources envisageables et les essais nécessaires sont détaillés dans l’[étude du mixeur XDJ-AZ](docs/etude-mixeur-xdj-az.md).

## Construire sur Mac

Pour construire : macOS, outils Xcode avec Swift 6.2 ou ultérieur, JDK 17 ou supérieur (`javac`, `jlink`), Python 3. Les dépendances Java proviennent de Maven Central ; aucun framework web à installer.

```sh
python3 build-app.py
open 'target/DJ Link.app'
```

Pour créer aussi un ZIP avec contrôle de la signature locale, de l’architecture et du runtime après extraction, utilise `python3 build-app.py --archive`.

On peut ensuite ouvrir directement **DJ Link.app**, ou utiliser **Lancer DJ Link.command**. L’app contient son runtime Java et ne nécessite plus le JDK pour fonctionner. La construction produit une app pour l’architecture du Mac qui la compile. Il s’agit d’une app locale, sans signature Developer ID ni notarisation.

Branche le Mac et le XDJ-AZ au même réseau. Autorise **DJLink** dans Réglages Système → Confidentialité et sécurité → Réseau local si macOS le demande. Les requêtes Lighting sont retentées après une erreur d’envoi, même si l’autorisation arrive après le démarrage. Le mode quatre decks du XDJ-AZ est conservé. Ferme les autres moniteurs PRO DJ LINK qui occupent les ports UDP 50000–50002. Aucune adresse du lecteur n’est codée dans le projet. Si plusieurs AZ sont présents, l’app garde celui déjà sélectionné, sinon le premier dans l’ordre des adresses.

La fenêtre utilise WebKit natif, avec un moteur Java local. L’app arrête le moteur qu’elle a démarré quand on la quitte. Si un moteur DJ Link tourne déjà sur 8080, elle le réutilise sans l’arrêter. Elle relance son propre moteur en cas d’arrêt inattendu.

Sur le poste serveur, le monitoring et les réglages sont accessibles via **http://localhost:8080**.

Pour utiliser le moteur sans fenêtre macOS :

```sh
python3 build.py
java -Dorg.slf4j.simpleLogger.defaultLogLevel=warn -jar target/djlink-1.1.0.jar
```

## Linux

Télécharge aussi [l’empreinte SHA-256 Linux](https://github.com/GaspardMenou/djlink/releases/download/v1.1.0-beta.4/DJLink-Linux-x86_64-beta4.tar.gz.sha256) dans le même dossier que l’archive. Vérifie puis décompresse le paquet.

```sh
sha256sum -c DJLink-Linux-x86_64-beta4.tar.gz.sha256
tar -xzf DJLink-Linux-x86_64-beta4.tar.gz
./DJLink/bin/DJLink
```

Le lanceur ouvre le navigateur par défaut via `xdg-open`. Si nécessaire, ouvre **http://127.0.0.1:8080/**. Fermer l’onglet laisse tourner le moteur. Utilise **Ctrl+C** dans le terminal qui l’a lancé pour l’arrêter. Les journaux vont dans `${XDG_STATE_HOME:-$HOME/.local/state}/djlink/logs`.

L’option `--no-browser` démarre le moteur seul. `--check` vérifie la page et l’API sur une adresse locale temporaire sans activer la découverte PRO DJ LINK. Pour reconstruire le paquet sur Linux x86_64, exécute `./build-linux.sh` avec un JDK 17+ comprenant `jlink` et `jpackage`, Python 3, Bash, GNU tar et les outils GNU usuels. La CI utilise Ubuntu 22.04.

## Windows

Le moteur Java et l’interface sont communs aux trois plateformes. Le lanceur Windows ouvre une fenêtre d’application Edge dédiée, avec son propre profil, sans barre d’adresse. Il ne ferme pas les autres fenêtres Edge. La version macOS utilise WebKit.

Pour le **PC de régie Windows 11 x64**, télécharge [DJLink-Windows-beta4.zip](https://github.com/GaspardMenou/djlink/releases/download/v1.1.0-beta.4/DJLink-Windows-beta4.zip), extrais toute l’archive dans un dossier local puis lance **DJLink\DJLink.exe**. Java est inclus : aucun JDK ni Python à installer. Microsoft Edge doit être présent. Branche le PC sur le même switch que le XDJ-AZ et autorise l’application sur le réseau privé si le pare-feu le demande. Ferme les autres moniteurs PRO DJ LINK qui occupent les ports 50000–50002.

Pour compiler toi-même sur **Windows 10/11**, installe Python 3 et un JDK 17+ avec `javac`, `jlink` et `jpackage` dans PATH. Puis, dans PowerShell :

```powershell
./build-windows.ps1
```

Chaque compilation crée un dossier `target/beta4-windows-<identifiant>/` contenant l’image, **DJLink-Windows-beta4.zip** et son empreinte SHA-256. Garde tout le dossier DJLink : l’EXE dépend de son runtime et de ses ressources, déjà intégrés. Il ne nécessite ni Python ni JDK sur le PC destinataire. Les logs sont dans `%LOCALAPPDATA%\DJLink\logs`.

Voir la [procédure de préparation Windows](docs/beta-4-windows.md). Le workflow **Windows app** construit aussi l’archive Windows et exécute les vérifications Java/JavaScript dans GitHub Actions. Le résultat est disponible dans ses artefacts. La [CI Windows du 12 décembre 2026](https://github.com/GaspardMenou/djlink/actions/runs/49025579105) a vérifié la construction du paquet bêta 4, son empreinte et les tests automatisés sous Edge. **Le lancement Edge, le MIDI Windows et l’accès au lecteur restent à valider sur le PC de régie.** Pour les sorties MIDI, choisis un port de l’interface ou un bus virtuel existant ; le pilote IAC est spécifique à macOS. Le pare-feu doit autoriser DJ Link sur le réseau local privé.

## Lumière

Les sorties sont désactivées au démarrage. Dans **Régie lumière**, choisis la source du tempo, puis le port et le format MIDI.

Si un envoi MIDI échoue, DJ Link signale l’erreur et ferme la sortie MIDI. Le suivi des decks et l’envoi OSC restent indépendants. Après reconnexion de l’interface, clique sur **Actualiser les ports**, vérifie la destination puis clique sur **Appliquer les sorties**. Si le port manque, choisis une autre destination ou sélectionne explicitement **Désactivé**.

- **Daslight 5** : MIDI Clock (24 ticks par beat). Sur Mac, active un bus du pilote IAC dans Configuration audio et MIDI, sélectionne ce bus ici et active son entrée dans Daslight, avec `MIDI Clock Sync` comme source BPM. Entre ordinateurs, utilise une session MIDI réseau ou une interface MIDI.
- **grandMA2** : une note MIDI par beat. Mappe le canal et la note dans `Setup → Remote Input Setup → MIDI Remotes`, type CMD, vers `Learn SpecialMaster 3.1` pour le Speed Master 1. Active les MIDI Remotes. La console doit recevoir cette entrée MIDI ; l’app ne crée pas de connexion native grandMA2 sur Ethernet.
- **OSC** : IPv4 et port UDP configurables. `/djlink/bpm` (float), `/djlink/playing` et `/djlink/deck` (int) à 5 Hz ; `/djlink/beat` (int 1–4) à chaque beat reçu. Il faut un mapping dans le destinataire. OSC n’est pas une entrée native grandMA2.

Le tempo automatique suit le deck master annoncé. Pause, perte de données pendant deux secondes ou BPM invalide coupent la clock. Un changement de morceau invalide les anciens beats ; le nouveau BPM de statut est utilisé jusqu’au prochain beat. La clock conserve 24 ticks par beat malgré les petits retards de réveil, sans rafale de rattrapage après une interruption du système. Aucun master n’est inventé. Le compteur OSC compte les envois, sans accusé de réception UDP. Le MIDI reste soumis à la précision de l’ordonnanceur du système ; ce n’est pas une horloge matérielle.

## Waves, boucles et réseau

Les données viennent de PRO DJ LINK et du dbserver du lecteur. Le handshake Lighting permet de demander les états du mode quatre decks. La prise en charge de l’AZ est expérimentale.

- Les bornes exactes de boucle sont utilisées lorsqu’elles sont transmises. Sinon, deux retours identiques dans la grille permettent d’estimer les bornes en beats entiers : **≈ et cadre pointillé**. Les boucles manuelles non alignées et celles inférieures à un beat ne sont pas déterminées précisément par cette estimation.
- Le compteur `h:m:s.ms` affiche une position de morceau. Il est signalé comme estimé lorsqu’il provient de la grille ; ce n’est pas une sortie SMPTE. Les hot cues ne sont affichés que lorsqu’ils sont réellement fournis.
- Le lissage **Direct / Normal / Fort** réduit les petits écarts de position. Les corrections de vitesse sont limitées à ±15 % en Normal et ±8 % en Fort pour empêcher les paquets groupés de secouer la wave. Seeks détectés, changement de morceau, pause et reverse se recalent immédiatement. Les retours de boucle utilisent le modulo. Une interruption est extrapolée au maximum une seconde, puis figée ; la dernière wave reste visible. Le lissage n’altère pas les beats MIDI/OSC.
- Les réponses de titre vides sont réessayées toutes les trois secondes en arrière-plan. Le dernier titre connu est conservé pour la même référence chargée pendant une interruption, puis invalidé lors du changement de morceau ou de lecteur. Si le catalogue ne contient plus cette référence, aucun titre n’est inventé.
- Les waves sont récupérées sur un worker dédié, une requête à la fois, avec trois secondes avant de réessayer une référence en échec. L’API renvoie immédiatement le cache ou `available:false` ; une réponse lente du catalogue ne bloque pas le monitoring ni les réglages. Un changement de lecteur ou un redémarrage du moteur invalide les waves et le lissage du navigateur, même si les identifiants de morceau sont identiques. Sans données disponibles, l’interface l’indique. L’application ne reçoit ni audio ni stems, et ne reconstitue pas les gestes du jog qui ne sont pas transmis par le lecteur.
- La découverte reste active et la connexion est retentée automatiquement après un échec de démarrage. Les caches sont réinitialisés lors d’un changement de lecteur.

## Boucles et relecture hors ligne

Le statut de boucle est affiché dès sa réception. **AZ** indique des bornes fournies par le lecteur, **≈** une estimation et **Boucle active** une boucle dont les bornes sont inconnues. L’option **Réseau → Boucles du lecteur uniquement** masque les estimations et suspend leur utilisation pour le lissage dans cette fenêtre. Elle laisse les données de l’API et les autres écrans inchangés.

Sur le poste serveur, **Réseau → Boucles en direct** montre le format des statuts, leur taille et les bornes reçues. **Capturer 20 s** enregistre localement les statuts et beats traités. La colonne des octets modifiés compare deux statuts successifs du même morceau et du même format lors d’un changement de boucle. Les écarts sont exprimés en hexadécimal. Un changement simultané peut aussi venir d’un compteur. Ce diagnostic couvre les paquets que le moteur reçoit. [Essai sur AZ](docs/recette-regie.md)

Pour préparer une session depuis le journal du jour, avec un JDK 17+ et le JAR compilé, adapte le chemin du fichier et choisis un nom de sortie libre. Un fichier de sortie existant est remplacé.

```sh
java -cp target/djlink-1.1.0.jar local.djlink.ReplayExport chemin/vers/network-AAAA-MM-JJ.jsonl session.json
```

**Simulateur → Ouvrir une session** relit ensuite le JSON local. Par défaut, la dernière capture est choisie. Un numéro à partir de 1 en dernier argument sélectionne une autre session. Deux groupes séparés de plus de cinq secondes sont traités séparément. La limite est de 32 Mio en entrée, quatre minutes par session et 16 Mio pour l’import dans l’interface. Les états sont échantillonnés toutes les 100 ms. La relecture préserve les positions disponibles, sans inventer titres ou waves absents du journal. Les identifiants de morceau peuvent subsister dans l’export.

## Diagnostic réseau et logs

Le bouton **Réseau** ouvre les compteurs par deck : âge du dernier état, intervalle moyen, gigue, plus grand intervalle, nombre de retards et trous de séquence. Le panneau distingue aussi les retards de beats et une estimation des beats absents, calculée à partir du tempo effectif, pitch compris, et des sauts de phase. Elle est suspendue pour les boucles non confirmées ou non multiples de quatre beats. Ce compteur ne prouve pas une perte sur le câble. Les retards sont des intervalles supérieurs à 500 ms (ou 2,5 fois l’intervalle moyen). Les compteurs de séquence ne sont exploités qu’après vingt incréments unitaires observés. Un intervalle irrégulier ne prouve pas une perte réseau : le lecteur ou le système peuvent aussi retarder l’envoi ou la réception.

Un résumé est enregistré en JSONL toutes les cinq secondes ; les événements et captures sont vidés sur disque toutes les 250 ms, hors du thread de réception UDP. Les logs contiennent les timings et les numéros de deck, sans titres ni adresses. Dans l’app : `~/Library/Application Support/DJLink/logs`. Avec le moteur en ligne de commande : `data/`, ou le dossier défini par `-Ddjlink.dataDir=...`. Un fichier par jour, rotation à 10 Mo avec une archive précédente par jour. Les logs réseau du jour et des 29 jours précédents sont conservés ; les fichiers plus anciens sont supprimés au démarrage du writer et au changement de date, selon la date locale du serveur. Les fichiers étrangers, dossiers, liens symboliques et fichiers datés dans le futur sont conservés. Une capture temporaire des paquets traités peut être demandée depuis le loopback par `POST /api/capture` avec `{"seconds":20}` (5–60 secondes). Elle enregistre les octets et timestamps reçus dans le log local pour analyser la cadence ; elle n’observe pas les datagrammes qui n’atteignent pas l’app et ne prouve donc pas à elle seule leur perte sur le réseau. Les captures peuvent contenir des identifiants de morceau ; elles restent locales. La file contient au maximum 1 024 événements et ne bloque jamais la réception. Une capture continue si la file déborde : chaque paquet rejeté est compté dans `captureDroppedPackets`, affiché dans le diagnostic local comme cumul depuis le démarrage du moteur et enregistré par un événement `capture_drop` (`dropped`, `total`). Une erreur disque reste affichée ; un seul lot en échec est conservé pour réessai. Un échec après une écriture partielle peut répéter des lignes lors du réessai.

Les logs sont exclus du dépôt et ne sont pas téléchargeables sur le réseau. Leur chemin est affiché uniquement depuis le poste serveur.

## API et vérification

Avant de diffuser une nouvelle archive Windows, suivre la [fiche d’essai en régie](docs/recette-regie.md) sur le XDJ-AZ et le PC cible.

`GET /api/state`, `/api/bpm`, `/api/waveform/1` à `/4`, `/api/midi`. `POST /api/settings` accepte du JSON depuis le loopback avec Host/Origin localhost:8080 ou 127.0.0.1:8080. Les paramètres sont validés et ne sont pas conservés entre deux démarrages. Les réponses de statut et de wave incluent `sourceGeneration`, un identifiant opaque renouvelé au changement de lecteur et au redémarrage du moteur ; les références de morceau incluent aussi `trackType`. `captureDroppedPackets`, le chemin des logs et les détails de capture sont réservés au loopback.

```sh
./check.sh
```

Vérifications sans framework : décodage AZ/USB 2, BPM, source master, pause et données périmées, encodage OSC, validation des entrées, estimation de boucle, reset de morceau, conservation des titres après réponse vide et lissage (jitter, seek, reverse, wrap et interruption). Les régressions vérifient aussi la cadence de clock avec réveils retardés, les resets de source, les récupérations de wave en arrière-plan, les réponses de navigateur arrivant dans le désordre, les diagnostics avec pitch, les débordements de capture, les erreurs disque, la rétention de 30 jours et les contrôles HTTP de Host/Origin/loopback. Ces vérifications utilisent des récepteurs MIDI et paquets simulés, sans envoyer au matériel. Node.js est facultatif pour le moteur mais nécessaire pour exécuter la vérification JavaScript.

Depuis la racine du dépôt, `node src/test/browser-check.js` vérifie aussi la page avec quatre decks simulés sur 17 formats de 320 × 740 à 2 560 × 1 440, avec titres longs, couleur personnalisée, états ON AIR, boucle et vérification de la place du quatrième deck en grille. Le test utilise Edge sur Windows et Chrome sur macOS. La variable `BROWSER` permet de choisir le chemin d’un autre exécutable Chromium. Le workflow Windows exécute ce test en plus de la suite Java/JavaScript.

## Participer au projet

- [Obtenir de l’aide](https://github.com/GaspardMenou/djlink/blob/main/SUPPORT.md) ou [signaler un bug, poser une question et proposer une amélioration](https://github.com/GaspardMenou/djlink/issues/new/choose).
- [Préparer une contribution](https://github.com/GaspardMenou/djlink/blob/main/CONTRIBUTING.md) et lire le [code de conduite](https://github.com/GaspardMenou/djlink/blob/main/CODE_OF_CONDUCT.md).
- [Signaler un problème de sécurité](https://github.com/GaspardMenou/djlink/security/policy). Ne publie aucune capture de régie brute dans une issue.

## Sources et licence

DJ Link est un projet indépendant d’AlphaTheta et de TimecodeLink, distribué sous [Eclipse Public License 2.0](LICENSE). Les [sources de chaque version](https://github.com/GaspardMenou/djlink/tags) sont disponibles sur GitHub. Les bibliothèques conservent leurs licences respectives. Consulte [les notices et les correctifs Beat Link](THIRD_PARTY.md) ainsi que les [textes complémentaires](https://github.com/GaspardMenou/djlink/tree/main/LICENSES).

Références : [Beat Link](https://github.com/Deep-Symmetry/beat-link), [analyse PRO DJ LINK](https://djl-analysis.deepsymmetry.org/djl-analysis/vcdj.html), [Daslight 5](https://www.daslight.com/en/daslight5), [grandMA2 MIDI Remotes](https://help.malighting.com/grandMA2/en/help/key_remote_control_input.html).
