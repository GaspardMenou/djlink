# DJ Link V2 · Alpha 1

La branche `v2` contient une régie de simulation locale et un décodeur Rust hors ligne indépendant. La [bêta 7](https://github.com/GaspardMenou/djlink/releases/tag/v1.1.0-beta.7) conserve le moteur Java pour les essais sur matériel.

## Essayer la régie

Avec l’archive PC de la CI, extraire le ZIP puis exécuter `node src/start.ts` dans le dossier extrait. Le serveur requiert Node.js 22.18 ou une version LTS plus récente. Depuis le dépôt, installer les dépendances et construire le site une première fois.

```sh
cd v2
npm ci
npm run build
npm start
```

Ouvrir [la régie locale](http://127.0.0.1:8282) et garder le terminal ouvert. L'adresse exacte est aussi affichée au lancement. Le port peut être changé avec `DJLINK_V2_PORT`. Ctrl+C arrête le moteur. Par défaut, le serveur écoute uniquement sur la boucle locale IPv4. Seuls les navigateurs de ce PC peuvent prendre la main.

### Suivre la régie sur iPad

1. Relier le PC au réseau privé de régie, de préférence par Ethernet. Connecter la tablette au Wi-Fi du même sous-réseau IPv4. Le routeur doit autoriser les échanges entre appareils. Un câble direct entre le Pi et le PC ne crée pas de Wi-Fi.
2. Sur le PC, ouvrir **Configuration → Tablette**, sélectionner l’adresse du réseau de régie et cliquer sur **Activer le partage**. Éviter les interfaces VPN. Si nécessaire, autoriser le port TCP affiché dans le pare-feu uniquement pour le réseau privé.
3. Scanner le QR code dans l’appareil photo et ouvrir dans Safari. Le lien est aussi disponible sous **Afficher le lien**. Tourner la tablette pour changer de format. Écarter ou rapprocher deux doigts sur une onde pour zoomer toutes les pistes de cet écran. Toucher deux fois pour réinitialiser.
4. **Arrêter le partage** coupe les écrans distants et invalide leur invitation. Un redémarrage du serveur désactive le partage. Si le PC change d’adresse, arrêter et réactiver le partage puis scanner le nouveau code.

En arrière-plan, la tablette suspend le flux. À la réouverture, elle demande un état frais avec l’invitation de l’onglet et conserve sa vue. Un simple changement d’onglet sur le PC laisse les commandes au pilote. La page espace les tentatives de reconnexion en cas d’échec répété. **Réessayer** permet de relancer la connexion sans attendre. Si l’adresse de partage disparaît, le PC masque le QR code devenu inutilisable et permet d’arrêter le partage.

Sur la tablette, **Configuration → Liaison avec la régie** affiche les plus longs intervalles observés par le navigateur pendant les 30 dernières secondes. La réception mesure l’écart entre deux états acceptés. Le rafraîchissement mesure le temps entre deux appels d’animation du navigateur. Une hausse de la première valeur seule signale une réception irrégulière. Une hausse de la seconde indique que le navigateur n’a pas tenu le rythme. Ces valeurs ne mesurent ni le ping ni le retard audio. Le compteur de coupures ignore les mises en veille volontaires. Les intervalles sont remis à zéro au réveil, les mesures restent locales et s’effacent au rechargement.

Le deuxième serveur écoute sur l’adresse privée choisie et le même port TCP. L’invitation est créée sur le PC et reste valable jusqu’à l’arrêt. Le navigateur la garde pour cet onglet. Le serveur refuse les commandes distantes, y compris les publications de disposition. **Garder ici** enregistre un écran propre au navigateur et à l’adresse du serveur. L’iPad suit la simulation ou les entrées LINK du serveur. Le MIDI USB local d’un onglet PC ne lui est pas transmis.

**Confidentialité** · Le transport HTTP et WebSocket est en clair. Toute personne du sous-réseau qui obtient l’invitation peut lire le flux. Réserver ce mode au réseau de régie de confiance, sans redirection de port, sans Wi-Fi public et sans partage du QR code. Il ne donne aucun accès à la gestion HTTPS du Pi.

### Les quatre vues

- **Mix** rassemble les pistes et leurs ondes. La barre du haut sert uniquement à naviguer. Le bas de l’écran indique la source des données.
- **Cabine** aligne chaque lecteur avec sa voie de mixeur. L’onde défilante, la vue complète du morceau, le temps restant, le BPM et le témoin de diffusion remplacent la jog. Le mode compact affiche moins de détails. Les titres, transports et BPM restent simulés, même avec une table connectée.
- **Mon écran** affiche une composition personnalisable et verrouillée en dehors de l’édition.
- **Configuration** regroupe l’affichage du Mix et ses raccourcis, les entrées de la table, la simulation et les droits de commande. Les anciens liens `#vue` et `#diagnostic` ouvrent les réglages correspondants.

### Essayer les faders

Dans **Cabine**, **Activer les faders** prend les commandes de la simulation si aucun autre écran ne les détient. Glisser le curseur vertical à la souris ou au doigt. Au clavier, utiliser Tab, les flèches ou les touches Début et Fin. **Initialiser** place un fader simulé inconnu en bas. Le changement est visible dans les autres vues et sur les écrans connectés. **Passer en lecture seule** rend les commandes disponibles.

Le module Mixeur de **Mon écran** accepte lui aussi les gestes du pilote hors édition. La diffusion ON AIR reste indépendante de la position. La simulation est silencieuse. Les entrées LINK et MIDI sont toujours en lecture seule. Le XDJ-AZ en LINK affiche la diffusion sans fader.

### Composer son écran

Dans **Mon écran → Personnaliser**, glisser un module depuis la barre ou cliquer pour l’ajouter. Choisir la platine avec le sélecteur du module. Déplacer par la poignée du haut, redimensionner par le coin inférieur droit. Les flèches du clavier agissent sur la poignée sélectionnée. L’aperçu se réorganise pendant le geste, les lecteurs continuent à défiler. Échap interrompt le geste. La flèche de retour annule la dernière modification. Le bouton **Annuler** quitte le brouillon.

Ouvrir les réglages d’un module pour choisir sa largeur et sa hauteur ou passer directement au format **Compact**. Les compteurs et la diffusion peuvent occuper une case. Une onde ou un morceau utilisent au minimum deux colonnes sur une ligne. Une platine ou un mixeur tiennent sur deux colonnes et deux lignes.

Dans **Personnaliser → Réglages du module → Source**, choisir une platine fixe ou un suivi automatique. Le modèle initial propose deux ondes pour les groupes **1–2** et **3–4**, la diffusion simultanée et le décompte principal. Les écrans déjà enregistrés gardent leurs affectations. Le bouton **Modèle initial** permet d’essayer ce réglage dans un brouillon.

- **Auto · 1–2** et **Auto · 3–4** suivent la platine ON AIR de la paire. Sans diffusion confirmée, elles privilégient une platine en lecture, puis une platine en ligne. L’état OFF AIR ou inconnu reste affiché.
- **ON AIR · principale** et **ON AIR · seconde** suivent uniquement les diffusions confirmées. Pendant un fondu, le master a priorité s’il est diffusé, puis le plus petit numéro. La position des faders ne décide jamais de la diffusion.
- **Toutes les ON AIR** affiche les platines diffusées simultanément dans un module Diffusion ou Temps restant. Le décompte reste associé à son numéro. En l’absence de source confirmée, aucun décompte n’est inventé.
- **Tempo master** suit le master même s’il n’est pas à l’antenne.

Le mixeur et le tempo master sont uniques. À la restauration d’un ancien écran avec des doublons, seule la première instance de chacun est retenue. Dans les réglages du mixeur, choisir les voies manuellement ou activer **Voies reçues**. Ce filtre conserve toute platine en ligne dont la position ou la diffusion est connue, y compris un fader fermé ou une voie OFF AIR. La sélection manuelle suit les platines si le routage change.

L’éditeur accepte jusqu’à 24 modules sur une grille de 12 colonnes et 48 lignes. Sur un petit écran, la grille d’édition défile horizontalement et la vue verrouillée empile les modules dans l’ordre de lecture.

- **Garder ici** mémorise la composition dans ce navigateur. **Suivre le serveur** efface cette préférence locale et rétablit l’écran publié.
- **Publier** enregistre la composition sur le serveur et l’applique aux écrans qui le suivent. Seul le pilote peut publier. Un brouillon en cours sur un autre écran est conservé en cas de conflit. La disposition et le zoom du Mix restent indépendants.
- La flèche vers le bas exporte un fichier `djlink-ecran.json` sur le PC. La flèche vers le haut importe une copie en brouillon. Ce fichier ne contient ni commandes ni droits de pilotage.

### Suivre les platines

Chaque piste occupe toute la largeur. Dans **Configuration → Affichage du Mix**, choisir **Infos en haut** ou **Infos en bas**. Le navigateur mémorise ce choix et la palette. Tous les lecteurs utilisent le même code couleur.

| Palette | Lecture |
|---|---|
| 3Band | Graves en bleu, médiums en ambre, aigus en blanc, selon le [principe des trois bandes](https://djl-analysis.deepsymmetry.org/djl-analysis/track_metadata.html). |
| RGB | Les contributions des graves, médiums et aigus se mélangent. Les attaques graves tirent vers le rouge, les médiums vers le jaune ou le vert et les aigus vers le bleu. |
| Contraste | Graves rouges, médiums jaunes, aigus bleus. Cette palette est propre à DJ Link. |

Les formes d’onde sont synthétiques. Elles ne détectent ni voix ni drops. La molette ou le défilement vertical du trackpad sur une onde règle progressivement le zoom de **toutes les pistes de cet écran**, même en lecture seule. Une seconde occupe la même largeur partout, avec ou sans fader. Un double-clic rétablit le zoom initial pour toutes les pistes. Au clavier, sélectionner l’onde avec Tab puis utiliser +, − ou 0. Le zoom du navigateur reste disponible avec Ctrl ou Cmd. Le raccourci **S** masque les commandes et agrandit les identifiants. **Échap** revient à la régie. Le plein écran reste celui du navigateur.

Une bande ambre entre deux traits verticaux marque **IN** et **OUT**. Une boucle conserve le zoom commun, même à ¼ de temps. Si elle dépasse la largeur visible, l’onde défile avec la lecture et les chevrons signalent les bornes hors champ. Sans bornes connues, seule la mention **Boucle active** apparaît.

### Distinguer diffusion, lecture et fader

**ON AIR** en rouge indique une voie à l’antenne. **OFF AIR** indique une voie hors antenne. **AIR ?** indique que la diffusion est inconnue. Le master donne le tempo. La lecture décrit le transport. Le repère vert à droite de l’onde suit la position du fader de voie, de fermé en bas à ouvert en haut. Il est en lecture seule et disparaît entièrement si la position manque. Aucun de ces trois derniers indices ne garantit la diffusion ou le niveau sonore. Deux voies peuvent être à l’antenne pendant une transition.

Dans **Configuration → Mixeur et entrées**, le pilote peut changer séparément l’antenne et les faders de la simulation partagée. Pour les tester sur un seul ordinateur, garder le Mix ouvert dans un deuxième onglet. La perte d’un lecteur efface son état de diffusion et sa position simulée, même après reconnexion.

**Essai USB facultatif** · Sur un navigateur compatible Web MIDI, choisir une entrée MIDI locale dans **Configuration → Mixeur et entrées** puis affecter chaque platine à une voie et déplacer le fader. Cette écoute ne concerne que cet onglet. Seuls les ports dont le nom identifie une DJM-A9 ou une DJM-V10 utilisent cette correspondance MIDI. Les autres entrées, dont le XDJ-AZ, laissent les faders masqués. Le navigateur n’ouvre aucune sortie MIDI. Les valeurs sont oubliées au changement de port ou à sa déconnexion. Les platines restent simulées. L’entrée MIDI seule laisse toutes les indications de diffusion à **AIR ?**. Sélectionner **Simulation** pour revenir aux états partagés.

Les messages Control Change reconnus ont les numéros hexadécimaux 11 à 14 pour CH1 à CH4 et 6D, 6E pour CH5 et CH6 de la [DJM-V10](https://www.omikron.gr/wp-content/uploads/productfiles/EngineeringFiles/E015843.pdf). La [table MIDI DJM-A9 du fabricant](https://www.pioneerdj.com/-/media/pioneerdj/downloads/midi-mapping/djm-a9/djm-a9_midi_message_list_e_10.pdf) indique pour CH2 une note 9n 12 à deux états. Le moniteur ne convertit pas une note en position. Un éventuel CC 12 sur cette voie doit être vérifié sur matériel. Les essais automatisés utilisent un port MIDI virtuel.

### Écoute Ethernet facultative

Par défaut, le simulateur n’ouvre aucun port UDP. Pour surveiller une table sur un banc, définir les variables suivantes au lancement avec son adresse IPv4 réelle. Le bas de l’écran indique alors **Sim + LINK**. Les titres, ondes et transports restent fictifs. Seuls les retours de diffusion et de position viennent du réseau, en lecture seule, sur tous les onglets. Dans ce mode, la simulation et l’entrée MIDI ne peuvent pas alimenter ces deux indications. Les deux informations expirent indépendamment après 1,5 seconde sans actualisation.

Exemples pour un terminal macOS ou Linux, depuis le dossier de l’alpha, avec des adresses fictives à remplacer. Choisir une seule commande.

```sh
DJLINK_MIXER_MODEL=XDJ-AZ DJLINK_MIXER_IP=192.0.2.10 node src/start.ts
DJLINK_MIXER_MODEL=DJM-A9 DJLINK_MIXER_IP=192.0.2.11 DJLINK_MIXER_CHANNELS=1,2,3,4 node src/start.ts
DJLINK_MIXER_MODEL=DJM-V10 DJLINK_MIXER_IP=192.0.2.12 DJLINK_MIXER_CHANNELS=5,2,1,0 node src/start.ts
```

- **XDJ-AZ** · Le moniteur lit le bit ON AIR du statut de chaque deck (UDP 50002, type 0x0a, 292 octets). Aucun fader n’est affiché. Les 105 statuts de la [capture locale du 27 novembre](../docs/etude-mixeur-xdj-az.md) ont été rejoués. Aucun flux identifié de positions de voie dans ces 800 paquets. Cela ne permet pas de conclure sur d’autres modes de l’appareil.
- **DJM-A9 et DJM-V10** · Chaque nombre de `DJLINK_MIXER_CHANNELS` indique la voie physique associée à la platine de même rang. Zéro ignore une platine. L’exemple V10 associe la platine 1 à CH5 et laisse la 4 sans affectation. Les statuts [Channels On Air](https://djl-analysis.deepsymmetry.org/djl-analysis/mixer_integration.html) (UDP 50001, type 0x03) et les positions [décrites dans Super Timecode Converter](https://github.com/fiverecords/SuperTimecodeConverter/blob/859b128aba3b1c55dce8d07754d18edda346e241/ProDJLinkInput.h#L3816-L3950) (UDP 50001 ou 50002, type 0x39, 248 octets) sont indépendants. Les positions sont ramenées de 0–255 à 0–127 pour le rendu.
- **Limite de réception** · Cette écoute filtre les datagrammes reçus par adresse source et modèle. Elle n’émet ni annonce de passerelle ni commande. Le [flux de positions est généralement envoyé en unicast à une passerelle](https://github.com/fiverecords/SuperTimecodeConverter/blob/859b128aba3b1c55dce8d07754d18edda346e241/ProDJLinkInput.h#L2783-L2791). Brancher un câble ne garantit donc pas sa réception. Le décodeur DJM a été testé sur trames synthétiques, sans table physique.

### Essai en deux minutes

1. Ouvrir deux onglets. Sur le premier, choisir **Configuration → Piloter la simulation**, puis revenir au Mix. Le second suit en lecture seule. **Passer en lecture seule** rend les commandes disponibles pour l’autre onglet sans arrêter la lecture. La platine 2 tourne à 200 BPM sur une boucle de quatre temps.
2. Sur cette platine, cliquer sur **¼** pour passer à 75 ms, puis sur **?** pour simuler l’absence de bornes. Le moteur simule alors huit temps et ne publie ni IN ni OUT. **Sortir** quitte la boucle. Les touches A à D déplacent la tête de lecture. La miniature dans le bandeau de la piste permet de se déplacer dans le morceau. Une platine en pause reste en pause après un saut.
3. Dans **Configuration → Affichage du Mix**, déplacer les pistes par glisser-déposer ou avec les flèches. Masquer une piste et choisir le zoom. Enregistrer et vérifier le deuxième onglet. Le zoom du Mix est temporaire. Le zoom par défaut s’applique aux écrans à l’enregistrement. Exporter une copie JSON sur le PC. L’import crée un brouillon.
4. Dans **Configuration → Simulation**, déconnecter le master puis le reconnecter. La platine revient en pause sans reprendre le rôle de master. Réinitialiser la simulation si besoin.
5. Fermer tous les onglets et rouvrir le site. La simulation continue en fonction du temps passé. La main reste libre. Au redémarrage, le serveur restaure la disposition et le navigateur conserve ses préférences locales. Les titres simulés s’arrêtent en fin de morceau.

Les morceaux et les formes d’onde sont fictifs. L’alpha reste silencieuse et ne pilote aucun appareil. Les commandes de transport modifient seulement la simulation.

## Fonctionnement

Le serveur Node héberge le moteur TypeScript. Le client React et les tests utilisent le même [contrat](src/protocol.ts). Le serveur attribue un identifiant par WebSocket, puis émet un état complet contenant la session, une séquence et le temps monotone du serveur. Les commandes sont validées et produisent une mise à jour immédiate. Hors commande, un état arrive toutes les 100 ms. Les vues Mix, Cabine et Mon écran utilisent la même horloge locale pour les ondes, les miniatures, les témoins de temps et les décomptes.

Le [suivi temporel](web/playback.ts) s’appuie sur l’horodatage du serveur. L’écran estime le décalage entre les horloges à partir des arrivées les plus rapides, puis corrige sa vitesse de défilement de 2 % au maximum. Pendant une brève irrégularité Wi-Fi, il prolonge la lecture et tient compte des tours de boucle si les bornes sont connues. Les états reçus en rafale sont regroupés avant chaque affichage. Un changement de morceau, une pause, un cue, une information ON AIR ou une perte signalée par la source s’appliquent dès le prochain affichage. Aucune commande n’est extrapolée.

Après 1,5 s sans données fraîches ou à la fermeture de la connexion, la page signale la coupure et tente de se reconnecter. Ce lissage compense les variations de délai, sans mesurer la latence absolue du réseau ou d’une platine. Pendant une interruption, une commande passée sur un autre écran ne peut être connue qu’à réception de sa mise à jour.

La perte de connexion libère la commande dès que le serveur la constate. La page se reconnecte en observation. Les ordres ne sont jamais mis en attente pour la reconnexion. Le serveur conserve `layout.json` (Mix) et `board.json` (écran personnalisé) dans `~/.djlink/v2-simulation/`. Chaque sauvegarde vérifie la révision correspondante, puis remplace le fichier par renommage. Un fichier invalide est conservé à part. Utiliser un seul processus pour ce répertoire.

### Vérifications depuis les sources

Dans ce dossier, lancer `npm test`, puis `npm run test:browser` après la construction. Le second test lance Chrome en mode sans fenêtre ou Edge sur Windows. La variable `CHROME_PATH` permet d’indiquer un autre binaire Chromium. `python3 bundle.py` produit le ZIP hors ligne dans le dossier target du dépôt après la construction.

Depuis la racine du dépôt, pour comparer Rust et Java avec un JDK 17+, Python 3 et Cargo dans le PATH, exécuter les commandes suivantes.

```sh
cargo test --locked --offline --manifest-path v2/rust/Cargo.toml
python3 build.py
python3 src/test/protocol-check.py --rust
# Facultatif avec une capture autorisée
python3 scripts/protocol/compare.py capture.pcap --rust
```

Le [comparateur](../scripts/protocol/compare.py) compare 13 champs normalisés de statuts de 292 octets. Les 105 statuts de la capture XDJ-AZ locale ont concordé avec Java, Go, JavaScript et Rust le 2 janvier 2027. Aucun de ces statuts ne contenait de boucle active. Les bornes étendues de boucle sont testées séparément sur trames synthétiques. Le [décodeur Rust](rust/src/status.rs) ne tourne pas dans le serveur de simulation. Il ne maintient pas l’état inter-paquets de Beat Link.

## Suite proposée

Brancher une source de rejeu sur le serveur et comparer les transitions au moteur Java. Préserver la distinction entre valeurs observées, estimées et indisponibles. Valider ensuite le service sur Pi derrière l’accès HTTPS et l’appairage avant toute exposition réseau. Le [plan de régie](../docs/plan-serveur-regie.md) décrit les autres étapes, dont les composants libres, les médias, les commandes CDJ et la lumière.
