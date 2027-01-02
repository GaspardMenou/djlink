# DJ Link

**Branche V2 · Alpha 1** — [Lancer la régie de simulation sur PC](v2/README.md). Quatre platines, plusieurs écrans et une disposition partagée. Les instructions ci-dessous concernent la génération Java et la bêta 7.

DJ Link suit les lecteurs **XDJ-AZ, CDJ-3000 et CDJ-3000X** sur Ethernet et envoie le tempo à une régie lumière. Il affiche titres, artistes, waves couleur, position de lecture, pitch, master, sync, boucles et cues lorsque le lecteur les transmet.

**CDJ-3000 et CDJ-3000X** · La bêta 7 inclut la prise en charge expérimentale des platines, vérifiée sur des paquets simulés. Consulte le [guide CDJ](#brancher-les-cdj) et fais un [essai hors spectacle](docs/banc-regie.md) avant toute utilisation en régie.

[Premier démarrage](#premier-démarrage) · [Guides](docs/README.md) · [Aide](https://github.com/GaspardMenou/djlink/blob/main/SUPPORT.md) · [Contribuer](https://github.com/GaspardMenou/djlink/blob/main/CONTRIBUTING.md) · [Licence EPL-2.0](LICENSE)

**Raspberry Pi 4 et 5** · [Télécharge l’image Ethernet ARM64](https://github.com/GaspardMenou/djlink/releases/download/v1.1.0-beta.7/DJLink-Pi-arm64-beta7.img.xz) et [son empreinte SHA-256](https://github.com/GaspardMenou/djlink/releases/download/v1.1.0-beta.7/DJLink-Pi-arm64-beta7.img.xz.sha256). Branche le Pi directement au PC ou via un switch. Il utilise le DHCP si disponible et passe en Auto-IP sans serveur DHCP. Laisse la carte Ethernet du PC en IPv4 automatique avec prise en charge des adresses locales 169.254.x.x. [Prépare le premier accès sur écran ou clé USB](docs/image-pi.md), ouvre la gestion HTTPS sur le PC choisi et associe la régie dans **Entrées → Raspberry Pi**. Un seul PC de régie peut être autorisé à la fois. [Boutons et faders Xone](docs/xone-midi.md) · [Mesures audio USB facultatives](docs/mesures-xone.md). Essais sur matériel encore nécessaires.

**Régie hybride expérimentale** · DJ Link propose le suivi en lecture seule de MIDI Clock et des faders Xone:96, en local ou via une passerelle de scène facultative. [Installation et essais hors spectacle](docs/entrees-midi-et-pi.md). Le [suivi facultatif d’Ableton Link](docs/ableton-link.md) affiche aussi le tempo, la phase et les participants de la session via Carabiner, à installer séparément. La [vue Régie LIVE](docs/regie-live.md) compare les sources, estime les prochaines pulsations et permet de choisir puis de verrouiller la référence lumière. Pour l’essayer hors ligne depuis les sources, lance `python3 scripts/build-demo.py --regie` et ouvre `target/DJ-Link-Regie.html`.

**Séquences** · Sur le poste local, [prépare un segment de timecode visuel ou lis un fichier audio sur le PC](docs/sequences.md). Les deux fonctions demandent un armement explicite. Pour tester sans platine depuis les sources, lance `python3 scripts/build-demo.py --sequences` et ouvre `target/DJ-Link-Sequences.html`. La [fiche de compatibilité](docs/compatibilite-timecode-cdj.md) distingue le lecteur intégré, les commandes CDJ et la synchronisation grandMA2.

## Télécharger DJ Link 1.1.0 bêta 7

Choisis l’archive de ton système sur la [page de la version](https://github.com/GaspardMenou/djlink/releases/tag/v1.1.0-beta.7) ou utilise un lien direct ci-dessous. Java est inclus dans les applications de bureau. Conserve le dossier complet après extraction.

| Système | Téléchargement | Démarrage |
| --- | --- | --- |
| Windows 11 x64 | [ZIP Windows](https://github.com/GaspardMenou/djlink/releases/download/v1.1.0-beta.7/DJLink-Windows-beta7.zip) | Lance `DJLink/DJLink.exe` avec Edge installé. |
| Mac Apple Silicon | [ZIP Mac série M](https://github.com/GaspardMenou/djlink/releases/download/v1.1.0-beta.7/DJLink-macOS-arm64-beta7.zip) | Glisse **DJ Link.app** dans Applications. |
| Mac Intel | [ZIP Mac Intel](https://github.com/GaspardMenou/djlink/releases/download/v1.1.0-beta.7/DJLink-macOS-x86_64-beta7.zip) | Glisse **DJ Link.app** dans Applications. |
| Linux x86_64 | [Archive Linux](https://github.com/GaspardMenou/djlink/releases/download/v1.1.0-beta.7/DJLink-Linux-x86_64-beta7.tar.gz) | Lance `./DJLink/bin/DJLink` depuis un terminal. |

Pour la [passerelle de scène expérimentale](docs/entrees-midi-et-pi.md), le [JAR seul](https://github.com/GaspardMenou/djlink/releases/download/v1.1.0-beta.7/djlink-1.1.0.jar) nécessite Java 17 ou ultérieur. Il ne contient pas de runtime.

Les fichiers `.sha256` servent à vérifier les téléchargements. Sur Mac, la signature locale ne comporte ni certificat Developer ID ni notarisation Apple. macOS peut bloquer cette version de test. Vérifie la provenance et l’empreinte de l’archive avant installation.

## Premier démarrage

1. **Sans lecteur**, ouvre **Simulateur**. La bêta 7 propose un XDJ-AZ à quatre decks, une régie de deux ou six CDJ ou une simulation hybride avec machine MIDI et Xone. Utilise **Retour au direct** pour quitter la simulation.
2. **Avec les lecteurs**, branche les platines et l’ordinateur sur le même réseau Ethernet de confiance. Ouvre DJ Link, charge un morceau analysé et vérifie le panneau **Réseau**.
3. **Depuis un autre écran**, ouvre `http://ADRESSE_DU_SERVEUR:8080/` sur le même réseau. Le monitoring est accessible sans authentification. Réserve ce réseau à la régie.
4. **Pour envoyer le tempo**, choisis une destination dans [Régie lumière](#lumière) sur le poste serveur. Les sorties sont coupées au lancement. Vérifie le résultat côté réception avant le spectacle.

Pour une première installation, consulte la [fiche d’essai en régie](docs/recette-regie.md). Pour mesurer le moteur sans matériel, utilise les [essais logiciels isolés](docs/qualification-logicielle.md). Pour compiler le projet, choisis [macOS](#construire-sur-mac), [Linux](#linux) ou [Windows](#windows).

## Brancher les CDJ

1. Relie les ports LAN des platines et l’ordinateur au même switch PRO DJ LINK. Donne à chaque platine un **Player No.** distinct de 1 à 6, correspondant à sa voie de mixage. Ferme les autres moniteurs qui utilisent les ports UDP 50000 à 50002.
2. Lance le moteur compilé. Dans **Réseau**, vérifie le modèle et l’adresse de chaque platine. Les numéros restent ceux de la régie, même avec seulement les lecteurs 1 et 6. Si un numéro est en double, DJ Link signale le conflit et suspend le suivi du deck concerné.
3. Charge un morceau analysé sur une clé USB compatible avec le lecteur. Dans **Régie lumière**, choisis le master automatique ou un deck fixe. Vérifie le tempo et la position avant d’activer MIDI ou OSC. Contrôle le résultat sur le récepteur pendant l’[essai en régie](docs/recette-regie.md#essai-des-cdj-3000-et-cdj-3000x).

En mode LINK, la platine qui joue fournit le tempo et celle qui héberge le morceau fournit le catalogue. Le panneau peut donc afficher le BPM avant le titre ou la wave. La position précise dépend des paquets reçus. Le catalogue OneLibrary du 3000X et les sources en streaming restent à vérifier sur matériel. Les requêtes Lighting visent uniquement le XDJ-AZ.

L’API `/api/state` conserve les quatre premières entrées et s’étend jusqu’au plus grand numéro détecté, au maximum six. Utilise `number`, `model`, `address` et `conflict` pour identifier la platine, `sourcePlayer` pour l’origine du morceau et `statusAvailable` pour la fraîcheur de l’état. Le champ `target` récapitule les adresses. Pour vérifier une réponse de `/api/waveform/N`, compare son champ `sourceGeneration` à celui du deck N.

[Branchements AlphaTheta du CDJ-3000X](https://downloads.support.alphatheta.com/manuals/dj-players/CDJ-3000X/CDJ-3000X_DRI1956B_manual.pdf#page=32) · [Historique du CDJ-3000](https://downloads.support.alphatheta.com/firmwares/dj-players/CDJ-3000/CDJ-3000-Firmware-Change-History-Ver322-en.pdf) · [Position précise dans Beat Link](https://deepsymmetry.org/beatlink/apidocs/org.deepsymmetry.beatlink/org/deepsymmetry/beatlink/PrecisePosition.html)

Les entrées se règlent avec `GET` et `POST /api/inputs` depuis le même loopback autorisé. Le POST exige deux chaînes `clock` et `xone`, vides pour désactiver, sinon identifiants renvoyés par le GET. **Clients de sortie MIDI** · Pour activer une sortie, envoyer dans `POST /api/settings` le couple `midi` et `midiPort` correspondant à `id` et `port` du même résultat de `GET /api/midi`. Un indice seul est désormais refusé pour éviter un changement de destination USB. La désactivation conserve `midi: -1`.

DJ Link expose dans `/api/state` les champs `sources`, `referenceId` et `lightReference`. Le [contrat local de sélection](docs/regie-live.md#contrat-local) décrit `POST /api/reference`. Chaque appareil annoncé ou deck AZ observé dispose d’une identité de session, d’un âge et d’un état de lecture. Une source peut être présente sans tempo ni position connus. [Contrat et vérifications](docs/regie-hybride.md#contrat-des-sources)

## Affichage de la régie

**Mix** aligne les formes d’onde sous une même tête de lecture. Pour l’essayer sur PC seul, exécute `python3 scripts/build-demo.py --mix` et ouvre `target/DJ-Link-Mix.html`. Choisis **Uptempo · 200 BPM**, clique sur **D** pour atteindre les kicks puis sur **↻ Loop**. Le menu **Boucle simulée** règle la taille de la prochaine boucle ou simule une platine qui ne donne pas les bornes. Le curseur de session rétablit le scénario. Les Hot Cues et le bouton Loop agissent uniquement sur le deck simulé. Les repères des vraies platines restent en lecture seule.

**3 bandes** applique la même convention à chaque piste. Les graves sont bleus, les médiums orange et les aigus blancs. Une voix ne se déduit pas de la quantité de médiums. Les noms « Drop » et « Break » de la démo viennent de ses repères écrits à l’avance. Le mode **Original** rétablit les couleurs reçues. Sur matériel, la lecture supplémentaire PWV7 est expérimentale. Le navigateur garde le rendu d’origine en l’absence de bandes. Voir les [divergences entre décodeurs](docs/comparatif-protocoles.md).

Dans **Séquences → Lecteur local**, ouvre ton fichier puis clique sur **Analyser la forme d’onde**. Le navigateur prépare silencieusement l’aperçu en mono à 22 050 Hz, avec des coupures à 200 Hz et 2,5 kHz. Limite de 10 minutes et 64 Mio par fichier. Les canaux en opposition de phase peuvent s’annuler. La lecture audio reste séparée et requiert l’armement du lecteur local.

**Grille** place les decks sur deux colonnes à partir de 940 px de largeur. **Bandes** permet de comparer les morceaux sur toute la largeur. L’interface garde le choix en mémoire et adapte la hauteur des waves à la fenêtre et aux decks affichés. Une fenêtre plus étroite passe sur une colonne. Les boutons numérotés masquent ou réaffichent chaque deck. Les decks vides sont réduits au démarrage.

Le voyant rouge **ON AIR** suit le routage signalé par le lecteur. **OFF AIR** indique un routage inactif et **AIR —** une information inconnue. Ce voyant est indépendant de la lecture, du tempo master et du niveau sonore.

**Couleurs** permet de conserver la wave d’origine, de teinter chaque deck ou de choisir une palette. **Personnalisé** règle les couleurs des pics faibles, moyens et forts dans la vue détaillée et la vue d’ensemble. Le réglage est local au navigateur. Le zoom commun va de **0,5 à 32 secondes** avec le curseur, les boutons +/− ou Ctrl + molette.

**Simulateur** propose cinq configurations avec des morceaux fictifs. Hors mode hybride, le master passe au deck suivant toutes les 30 secondes. Utilise **Pause** ou le curseur pour examiner une transition.

| Configuration | Durée | À observer |
| --- | --- | --- |
| XDJ-AZ · 4 decks | 2 min | Boucle du deck 3 à 1 min 05 |
| Uptempo · 200 BPM | 2 min | Quatre pistes, un temps de 300 ms et un quart de temps de 75 ms |
| 2 CDJ · 3000 et 3000X | 1 min | Passage du master au CDJ-3000X à 30 s |
| 6 CDJ · 3000 et 3000X | 3 min | Decks 5 et 6 au master à 2 min puis 2 min 30 |
| Hybride · 2 CDJ, live, Xone:96 | 40 s | Deux CDJ à 150 BPM et une machine qui passe de 148 à 132 BPM |

Dans **Hybride**, clique sur **Choisir** sous **Machine live**. Le CDJ 1 reste master des platines. La référence lumière simulée attend le Start à 6,25 s, suit le changement de tempo à 12,5 s, se suspend à 17,5 s et reprend à 20 s. À 22,5 s, le signal disparaît. À 35 s, la clock revient seule et la référence reste suspendue. Choisis l’un des CDJ pour reprendre immédiatement sur sa pulsation. Les curseurs du Xone représentent des positions de commande fictives.

Changer de configuration relance la démo. Cette page ne commande aucune sortie et ne coupe pas celles du moteur en direct. **Retour au direct** rouvre la régie. Pour obtenir une page autonome utilisable sans serveur, exécute `python3 scripts/build-demo.py` puis ouvre `target/DJ-Link-Simulateur.html`.

Le bouton **Mixer** ajoute une rangée sous chaque forme d’onde pour le niveau, les positions HI/MID/LOW, Sound Color FX et Beat FX. Avec la source Ethernet actuelle, ces valeurs et le niveau audio master sont indisponibles. Le badge **Master** identifie le deck qui donne le tempo. **Mixer → Démo** affiche des exemples fictifs en lecture seule dans cette fenêtre, même sans lecteur. Les formes d’onde et les sorties MIDI/OSC continuent de suivre le moteur live. Fermer le Mixer désactive la démo. Les sources envisageables et les essais nécessaires sont détaillés dans l’[étude du mixeur XDJ-AZ](docs/etude-mixeur-xdj-az.md).

## Construire sur Mac

Pour construire : macOS, outils Xcode avec Swift 6.2 ou ultérieur, JDK 17 ou supérieur (`javac`, `jlink`), Python 3. Les dépendances Java proviennent de Maven Central ; aucun framework web à installer.

```sh
python3 build-app.py
open 'target/DJ Link.app'
```

Pour créer aussi un ZIP avec contrôle de la signature locale, de l’architecture et du runtime après extraction, utilise `python3 build-app.py --archive`.

On peut ensuite ouvrir directement **DJ Link.app**, ou utiliser **Lancer DJ Link.command**. L’app contient son runtime Java et ne nécessite plus le JDK pour fonctionner. La construction produit une app pour l’architecture du Mac qui la compile. Il s’agit d’une app locale, sans signature Developer ID ni notarisation.

Branche le Mac et les lecteurs au même réseau. Autorise **DJLink** dans Réglages Système → Confidentialité et sécurité → Réseau local si macOS le demande. Les requêtes Lighting sont retentées après une erreur d’envoi, même si l’autorisation arrive après le démarrage. Le mode quatre decks du XDJ-AZ est conservé. Ferme les autres moniteurs PRO DJ LINK qui occupent les ports UDP 50000–50002. Aucune adresse du lecteur n’est codée dans le projet. Si plusieurs AZ sont présents, l’app garde celui déjà sélectionné, sinon le premier dans l’ordre des adresses.

La fenêtre utilise WebKit natif, avec un moteur Java local. L’app arrête le moteur qu’elle a démarré quand on la quitte. Si un moteur DJ Link tourne déjà sur 8080, elle le réutilise sans l’arrêter. Elle relance son propre moteur en cas d’arrêt inattendu.

Sur le poste serveur, le monitoring et les réglages sont accessibles via **http://localhost:8080**.

Pour utiliser le moteur sans fenêtre macOS :

```sh
python3 build.py
java -Dorg.slf4j.simpleLogger.defaultLogLevel=warn -jar target/djlink-1.1.0.jar
```

## Linux

Télécharge aussi [l’empreinte SHA-256 Linux](https://github.com/GaspardMenou/djlink/releases/download/v1.1.0-beta.7/DJLink-Linux-x86_64-beta7.tar.gz.sha256) dans le même dossier que l’archive. Vérifie puis décompresse le paquet.

```sh
sha256sum -c DJLink-Linux-x86_64-beta7.tar.gz.sha256
tar -xzf DJLink-Linux-x86_64-beta7.tar.gz
./DJLink/bin/DJLink
```

Le lanceur ouvre le navigateur par défaut via `xdg-open`. Si nécessaire, ouvre **http://127.0.0.1:8080/**. Fermer l’onglet laisse tourner le moteur. Utilise **Ctrl+C** dans le terminal qui l’a lancé pour l’arrêter. Les journaux vont dans `${XDG_STATE_HOME:-$HOME/.local/state}/djlink/logs`.

L’option `--no-browser` démarre le moteur seul. `--check` vérifie la page et l’API sur une adresse locale temporaire sans activer la découverte PRO DJ LINK. Pour reconstruire le paquet sur Linux x86_64, exécute `./build-linux.sh` avec un JDK 17+ comprenant `jlink` et `jpackage`, Python 3, Bash, GNU tar et les outils GNU usuels. La CI utilise Ubuntu 22.04.

## Windows

Le moteur Java et l’interface sont communs aux trois plateformes. Le lanceur Windows ouvre une fenêtre d’application Edge dédiée, avec son propre profil, sans barre d’adresse. Il ne ferme pas les autres fenêtres Edge. La version macOS utilise WebKit.

Pour le **PC de régie Windows 11 x64**, télécharge [DJLink-Windows-beta7.zip](https://github.com/GaspardMenou/djlink/releases/download/v1.1.0-beta.7/DJLink-Windows-beta7.zip), extrais toute l’archive dans un dossier local puis lance **DJLink\DJLink.exe**. Java est inclus : aucun JDK ni Python à installer. Microsoft Edge doit être présent. Branche le PC sur le même switch que les lecteurs et autorise l’application sur le réseau privé si le pare-feu le demande. Ferme les autres moniteurs PRO DJ LINK qui occupent les ports 50000–50002.

Pour compiler toi-même sur **Windows 10/11**, installe Python 3 et un JDK 17+ avec `javac`, `jlink` et `jpackage` dans PATH. Puis, dans PowerShell :

```powershell
./build-windows.ps1
```

Chaque compilation crée un dossier `target/beta7-windows-<identifiant>/` contenant l’image, **DJLink-Windows-beta7.zip** et son empreinte SHA-256. Garde tout le dossier DJLink : l’EXE dépend de son runtime et de ses ressources, déjà intégrés. Il ne nécessite ni Python ni JDK sur le PC destinataire. Les logs sont dans `%LOCALAPPDATA%\DJLink\logs`.

Voir la [procédure de préparation Windows](docs/beta-7-windows.md). Le workflow **Windows app** construit aussi l’archive Windows et exécute les vérifications Java/JavaScript dans GitHub Actions. Le résultat est disponible dans ses artefacts. **Le lancement Edge, le MIDI Windows et l’accès au lecteur restent à valider sur le PC de régie.** Pour les sorties MIDI, choisis un port de l’interface ou un bus virtuel existant ; le pilote IAC est spécifique à macOS. Le pare-feu doit autoriser DJ Link sur le réseau local privé.

## Lumière

Les sorties sont désactivées au démarrage. Dans **Régie lumière**, choisis la source du tempo, puis le port et le format MIDI.

Si un envoi MIDI échoue, DJ Link signale l’erreur et ferme la sortie MIDI. Le suivi des decks et l’envoi OSC restent indépendants. Après reconnexion de l’interface, clique sur **Actualiser les ports**, vérifie la destination puis clique sur **Appliquer les sorties**. Si le port manque, choisis une autre destination ou sélectionne explicitement **Désactivé**.

- **Daslight 5** : MIDI Clock (24 ticks par beat). Sur Mac, active un bus du pilote IAC dans Configuration audio et MIDI, sélectionne ce bus ici et active son entrée dans Daslight, avec `MIDI Clock Sync` comme source BPM. Entre ordinateurs, utilise une session MIDI réseau ou une interface MIDI.
- **grandMA2** : une note MIDI par beat. Mappe le canal et la note dans `Setup → Remote Input Setup → MIDI Remotes`, type CMD, vers `Learn SpecialMaster 3.1` pour le Speed Master 1. Active les MIDI Remotes. La console doit recevoir cette entrée MIDI ; l’app ne crée pas de connexion native grandMA2 sur Ethernet.
- **OSC** : IPv4 et port UDP configurables. `/djlink/bpm` (float), `/djlink/playing` et `/djlink/deck` (int) à 5 Hz ; `/djlink/beat` (int 1–4) à chaque beat numéroté du lecteur suivi. Pour une référence MIDI ou Link, le deck vaut 0 et aucun numéro de temps n’est envoyé. Il faut un mapping dans le destinataire. OSC n’est pas une entrée native grandMA2.

Le tempo automatique suit le deck master annoncé. Pause, perte de données pendant deux secondes ou BPM invalide coupent la clock. Un changement de morceau invalide les anciens beats ; le nouveau BPM de statut est utilisé jusqu’au prochain beat. La clock conserve 24 ticks par beat malgré les petits retards de réveil, sans rafale de rattrapage après une interruption du système. Aucun master n’est inventé. Le compteur OSC compte les envois, sans accusé de réception UDP. Le MIDI reste soumis à la précision de l’ordonnanceur du système ; ce n’est pas une horloge matérielle.

## Waves, boucles et réseau

Les données viennent de PRO DJ LINK et du dbserver du lecteur. Les CDJ envoient les états standard. Le XDJ-AZ utilise aussi les requêtes Lighting pour ses quatre decks internes.

- Les bornes exactes de boucle sont utilisées lorsqu’elles sont transmises. Sinon, deux retours identiques dans la grille permettent d’estimer les bornes en beats entiers : **≈ et cadre pointillé**. Les boucles manuelles non alignées et celles inférieures à un beat ne sont pas déterminées précisément par cette estimation.
- Le compteur `h:m:s.ms` affiche une position de morceau. Il est signalé comme estimé lorsqu’il provient de la grille ; ce n’est pas une sortie SMPTE. Les hot cues ne sont affichés que lorsqu’ils sont réellement fournis.
- Le lissage **Direct / Normal / Fort** réduit les petits écarts de position. Les corrections de vitesse sont limitées à ±15 % en Normal et ±8 % en Fort pour empêcher les paquets groupés de secouer la wave. Seeks détectés, changement de morceau, pause et reverse se recalent immédiatement. Les retours de boucle utilisent le modulo. Une interruption est extrapolée au maximum une seconde, puis figée ; la dernière wave reste visible. Le lissage n’altère pas les beats MIDI/OSC.
- Les réponses de titre vides sont réessayées toutes les trois secondes en arrière-plan. Le dernier titre connu est conservé pour la même référence chargée pendant une interruption, puis invalidé lors du changement de morceau ou de lecteur. Si le catalogue ne contient plus cette référence, aucun titre n’est inventé.
- La forme d’onde de base est publiée avant la requête facultative des bandes sur une tâche séparée. Beat Link peut partager une connexion au catalogue du même lecteur. La tâche de base travaille sur une requête à la fois, avec trois secondes avant de réessayer une référence en échec. L’API renvoie immédiatement le cache ou `available:false` ; une réponse lente du catalogue ne bloque pas le monitoring ni les réglages. Un changement de lecteur ou un redémarrage du moteur invalide les waves et le lissage du navigateur, même si les identifiants de morceau sont identiques. Sans données disponibles, l’interface l’indique. L’application ne reçoit ni audio ni stems, et ne reconstitue pas les gestes du jog qui ne sont pas transmis par le lecteur.
- La découverte reste active et la connexion est retentée automatiquement après un échec de démarrage. Les caches sont réinitialisés lors d’un changement de lecteur.

## Boucles et relecture hors ligne

Le statut de boucle est affiché dès sa réception par l’interface. Les points **IN et OUT** apparaissent sur grand écran en vue Mix, au survol du voyant ou dans le diagnostic réseau. OUT est le point de retour dans le morceau. Le voyant s’éteint dès le premier statut hors boucle. [Comparaison des bibliothèques et du format des paquets](docs/comparatif-protocoles.md). **AZ** ou **CDJ** indique des bornes fournies par le lecteur, **≈** une estimation et **Boucle active** une boucle dont les bornes sont inconnues. L’option **Réseau → Boucles du lecteur uniquement** masque les estimations et suspend leur utilisation pour le lissage dans cette fenêtre. Elle laisse les données de l’API et les autres écrans inchangés.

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

Avant de diffuser une nouvelle archive Windows, suivre la [fiche d’essai en régie](docs/recette-regie.md) avec les modèles concernés et le PC cible.

`GET /api/state`, `/api/bpm`, `/api/waveform/1` à `/6`, `/api/midi`. `POST /api/settings` accepte du JSON depuis le loopback avec Host/Origin localhost:8080 ou 127.0.0.1:8080. Les paramètres sont validés et ne sont pas conservés entre deux démarrages. Les réponses de statut et de wave incluent `sourceGeneration`, un identifiant opaque renouvelé au changement de lecteur et au redémarrage du moteur ; les références de morceau incluent aussi `trackType`. `captureDroppedPackets`, le chemin des logs et les détails de capture sont réservés au loopback.

```sh
./check.sh
```

Vérifications sans framework : décodage AZ/USB 2, BPM, source master, pause et données périmées, encodage OSC, validation des entrées, estimation de boucle, reset de morceau, conservation des titres après réponse vide et lissage (jitter, seek, reverse, wrap et interruption). Les régressions vérifient aussi la cadence de clock avec réveils retardés, les resets de source, les récupérations de wave en arrière-plan, les réponses de navigateur arrivant dans le désordre, les diagnostics avec pitch, les débordements de capture, les erreurs disque, la rétention de 30 jours et les contrôles HTTP de Host/Origin/loopback. Ces vérifications utilisent des récepteurs MIDI et paquets simulés, sans envoyer au matériel. Node.js est facultatif pour le moteur mais nécessaire pour exécuter la vérification JavaScript.

Depuis la racine du dépôt, `node src/test/browser-check.js` vérifie aussi la page avec quatre decks simulés sur 17 formats de 320 × 740 à 2 560 × 1 440, avec titres longs, couleur personnalisée, états ON AIR, boucle et vérification de la place du quatrième deck en grille. Il vérifie également les numéros discontinus et les conflits de lecteurs avec jusqu’à six CDJ simulés. Le test utilise Edge sur Windows et Chrome sur macOS. La variable `BROWSER` permet de choisir le chemin d’un autre exécutable Chromium. Le workflow Windows exécute ce test en plus de la suite Java/JavaScript.

## Participer au projet

- [Obtenir de l’aide](https://github.com/GaspardMenou/djlink/blob/main/SUPPORT.md) ou [signaler un bug, poser une question et proposer une amélioration](https://github.com/GaspardMenou/djlink/issues/new/choose).
- [Préparer une contribution](https://github.com/GaspardMenou/djlink/blob/main/CONTRIBUTING.md) et lire le [code de conduite](https://github.com/GaspardMenou/djlink/blob/main/CODE_OF_CONDUCT.md).
- [Signaler un problème de sécurité](https://github.com/GaspardMenou/djlink/security/policy). Ne publie aucune capture de régie brute dans une issue.

## Sources et licence

DJ Link est un projet indépendant d’AlphaTheta et de TimecodeLink, distribué sous [Eclipse Public License 2.0](LICENSE). Les [sources de chaque version](https://github.com/GaspardMenou/djlink/tags) sont disponibles sur GitHub. Les bibliothèques conservent leurs licences respectives. Consulte [les notices et les correctifs Beat Link](THIRD_PARTY.md) ainsi que les [textes complémentaires](https://github.com/GaspardMenou/djlink/tree/main/LICENSES).

Références : [Beat Link](https://github.com/Deep-Symmetry/beat-link), [analyse PRO DJ LINK](https://djl-analysis.deepsymmetry.org/djl-analysis/vcdj.html), [Daslight 5](https://www.daslight.com/en/daslight5), [grandMA2 MIDI Remotes](https://help.malighting.com/grandMA2/en/help/key_remote_control_input.html).
