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

Ouvrir [la régie locale](http://127.0.0.1:8282) et garder le terminal ouvert. L'adresse exacte est aussi affichée au lancement. Le port peut être changé avec `DJLINK_V2_PORT`. Ctrl+C arrête le moteur. Le serveur n’écoute que sur la boucle locale IPv4. Un autre poste du réseau ne peut pas s’y connecter. Le droit de commande est attaché à une connexion locale. Il n’y a pas d’authentification réseau dans ce prototype.

### Lire une boucle

Les quatre platines partagent le même code couleur. Le bleu représente les graves, le cuivre les médiums et l’ivoire les aigus. Ces bandes sont simulées. Elles ne détectent ni les voix ni les drops.

Les deux crochets vert menthe marquent **IN** et **OUT** dès que les bornes sont connues. La durée en temps les relie. La tête de lecture revient de droite à gauche et la suite du morceau reste visible après OUT. Si la boucle est trop courte ou trop longue pour être lisible, cette piste adapte son échelle indépendamment du zoom général. Les autres platines gardent leur échelle. Quand les bornes manquent, seule la mention **Boucle active** apparaît, sans crochets ni durée.

**Scène** masque les commandes et agrandit les identifiants. Le témoin à quatre segments suit le master simulé. **Régie** ou **Échap** revient aux commandes. Changer de vue ne transfère pas la main. Pour dédier un écran au suivi, laisser cet écran en observation.

### Essai en deux minutes

1. Ouvrir deux onglets. Sur le premier, choisir **Prendre la main**. Le second suit en lecture seule. La platine 2 tourne à 200 BPM sur une boucle de quatre temps.
2. Sur cette platine, cliquer sur **¼** pour passer à 75 ms, puis sur **?** pour simuler l’absence de bornes. Le moteur simule alors huit temps et ne publie ni IN ni OUT. **Sortir** quitte la boucle. Les touches A à D déplacent la tête de lecture. La miniature sous le titre, en haut de l’écran, permet de se déplacer dans le morceau. Une platine en pause reste en pause après un saut.
3. Dans **Disposition**, déplacer les pistes par glisser-déposer ou avec les flèches. Masquer une piste et choisir le zoom. Enregistrer et vérifier le deuxième onglet. Le zoom du Mix est temporaire, celui de Disposition s’applique aux écrans à l’enregistrement. Exporter une copie JSON sur le PC. L’import crée un brouillon.
4. Dans **Diagnostic**, déconnecter le master puis le reconnecter. La platine revient en pause sans reprendre le rôle de master. Réinitialiser la simulation si besoin.
5. Fermer tous les onglets et rouvrir le site. La simulation continue en fonction du temps passé. La main reste libre. Au redémarrage du processus, seule la disposition revient. Les titres simulés s’arrêtent en fin de morceau.

Les morceaux et les formes d’onde sont fictifs. L’alpha reste silencieuse et ne pilote aucun appareil. Les commandes de transport modifient seulement la simulation.

## Fonctionnement

Le serveur Node héberge le moteur TypeScript. Le client React et les tests utilisent le même [contrat](src/protocol.ts). Le serveur attribue un identifiant par WebSocket, puis émet un état complet contenant la session, une séquence et le temps monotone du serveur. Les commandes sont validées et produisent une mise à jour immédiate. Hors commande, un état arrive toutes les 100 ms. Le rendu interpole localement jusqu’à 300 ms et applique le modulo des bornes connues. Une boucle de 75 ms peut donc effectuer plusieurs tours entre deux états. Cela ne mesure pas la latence d’une platine physique.

La perte de connexion libère la commande dès que le serveur la constate. La page se reconnecte en observation. Les ordres ne sont jamais mis en attente pour la reconnexion. La sauvegarde du fichier `~/.djlink/v2-simulation/layout.json` vérifie la révision, puis remplace le fichier par renommage. Un fichier invalide est conservé à part. Utiliser un seul processus pour ce répertoire.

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
