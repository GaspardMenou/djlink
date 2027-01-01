# Régie hybride · lot 0 du 1er janvier 2027

**Proposition à valider** — Garder le moteur Java. Ajouter d’abord une machine MIDI simulée à côté des CDJ, avec une seule référence lumière choisie par le régisseur. Le test doit démontrer qu’une source peut s’arrêter ou revenir sans prendre la main sur les autres. Le Raspberry Pi restera facultatif.

## Point de départ vérifié

Le code audité est [main à 9734d19](https://github.com/GaspardMenou/djlink/commit/9734d196af950b2d6d041cc797b1d6e3e0cb90fd). Les archives de CI portent encore le nom bêta 4. La [préversion publique](https://github.com/GaspardMenou/djlink/releases/tag/v1.1.0-beta.4) date de `29d7412` et précède le support CDJ.

| Vérification | Résultat et portée |
| --- | --- |
| GitHub Actions déclenché manuellement sur `9734d19` | [Windows x64](https://github.com/GaspardMenou/djlink/actions/runs/53160950926), [Linux x86_64 et macOS ARM64 / Intel](https://github.com/GaspardMenou/djlink/actions/runs/53160947635) réussis. JDK 17, tests, construction et vérification des archives. Aucune release. |
| Mac ARM64, JDK 25.0.2 ciblant Java 17, Node 26.12.1 | `./check.sh`, démo autonome et Chrome sans interface sur 17 formats réussis. Les ajouts du lot 0 sont testés localement. |
| Rejeu privé XDJ-AZ du 27 novembre | 3 sessions JSONL, 7 185 paquets traités, 2 802 états relus. Aucune ligne `capture_drop` dans le journal. Un PCAP distinct donne 13 annonces et 115 statuts ou beats, quatre decks sans conflit. Les fichiers restent privés. |
| Précision | Le rejeu vérifie le fonctionnement sur horloge simulée. Latence native et écart à la réception lumière non mesurés. Aucun matériel testé pendant cet audit. |

### Contrat à préserver

- [Construction](../build.py) et [11 dépendances](../THIRD_PARTY.md) sous licences documentées. Beat Link 8.0.0 avec adaptations locales à la compilation, notamment pour Lighting, USB 2, OneLibrary via dbserver et l’âge monotone des statuts. Vérifier les correctifs et les notices avant toute montée de version.
- [Découverte](../src/main/java/local/djlink/PlayerNetwork.java) par numéro et adresse, exclusion des collisions. Garder les quatre premières entrées de `decks`, puis jusqu’à six. La platine qui joue peut différer de celle qui héberge le morceau. Préserver la génération de chaque wave et le rejet des réponses périmées.
- [Sélection](../src/main/java/local/djlink/DeckStatusSelection.java) avec priorité Lighting par deck, retour au statut standard frais, master automatique ou deck imposé. Le [moteur](../src/main/java/local/djlink/DjLink.java) participe au réseau, demande des métadonnées et négocie Lighting sur AZ. Le suivi sans commande de lecture implique donc quand même des échanges réseau.
- [Sorties](../src/main/java/local/djlink/DjLink.java) coupées au lancement. Le tempo requiert un statut de lecture de moins de 2 s, une référence de piste et un BPM valide. Une seule destination MIDI, clock à 24 impulsions par noire, tap ou les deux. OSC envoie le beat à réception et lecture, tempo et deck toutes les 200 ms. [ClockSchedule](../src/main/java/local/djlink/ClockSchedule.java) saute les échéances manquées. Un changement de deck ou de piste relance la clock par STOP puis START, sans attendre le premier temps de mesure.
- HTTP sur toutes les interfaces au port 8080. Lectures sans authentification de `/api/state`, `/api/bpm`, `/api/midi` et `/api/waveform/1…6`. Les POST de réglages et capture exigent une connexion locale, un hôte autorisé et une origine cohérente si fournie. Conserver cette séparation. Ne jamais ouvrir de commande artiste via le monitoring.
- [Interface](../src/main/resources/web/app.js) interrogée 120 ms après chaque réponse. [Lissage](../src/main/resources/web/motion.js) limité à l’affichage. [Simulation](../src/main/resources/web/simulation.js) de 2, 4 ou 6 decks à 126 BPM. Choisir la simulation dans un navigateur laisse tourner les sorties du moteur réel. Pour travailler hors ligne, utiliser la démo autonome.
- [ReplayExport](../src/main/java/local/djlink/ReplayExport.java) échantillonne à 100 ms avec une dernière tranche éventuellement plus courte. Le [lecteur v1](../src/main/resources/web/player.js) exige 4 à 6 entrées contiguës, recalcule la sélection depuis le drapeau master et neutralise les sorties. Il ne restitue pas un routage de régie.

## Matrice de compatibilité au 1er janvier 2027

« Documenté » qualifie la source externe. « Simulé » désigne un essai logiciel. Les observations physiques antérieures ont leur propre date. Toute version de firmware absente du tableau reste à relever.

| Appareil ou protocole | État dans DJ Link | Limite et source |
| --- | --- | --- |
| XDJ-AZ 1.05 autonome | Test physique antérieur le 27/11/2026, puis rejeu | Quatre statuts, titres et waves USB 2 sur deux decks. Démarrage Lighting, reprise et boucles actives à qualifier. [Relevé](etude-mixeur-xdj-az.md) |
| XDJ-AZ avec lecteurs externes | Documenté, banc à faire | Mode PRO DJ LINK actif, decks internes 3 et 4 indisponibles, jusqu’à deux lecteurs filaires, Wi-Fi interne incompatible. Contrôler le repli de `playerFor` qui peut attribuer une case vide à l’AZ avant annonce. [Mode](https://downloads.support.alphatheta.com/manuals/all-in-one-dj-systems/XDJ-AZ/html/en/000COV_en/Settings/Settings.htm) et [LAN](https://downloads.support.alphatheta.com/manuals/all-in-one-dj-systems/XDJ-AZ/html/en/000COV_en/Product_overview/Product_overview.htm) |
| CDJ-3000 et 3000X | Expérimental, simulé jusqu’à six | Vérifier séparément les firmwares, la position, le catalogue partagé, OneLibrary et le streaming. [Tests réseau](../src/test/java/local/djlink/PlayerNetworkCheck.java) et [recette](recette-regie.md) |
| Xone:96 | Messages synthétiques uniquement, entrée absente | USB MIDI, canal 16, CC 0 à 3 et 5 pour faders et crossfader. Aucune déduction de niveau audio. **Ne jamais brancher X:LINK à Ethernet, au Pi ou au PC.** [Table MIDI](https://support.allen-heath.com/hc/en-gb/articles/43084536824849-Xone-96-MIDI-Implementation) et [avertissement constructeur](https://support.allen-heath.com/hc/en-gb/articles/24249679937297-Xone-96-X-link-with-K-series) |
| Push 3 autonome, Move, Digitakt II | MIDI Clock documentée, entrée absente | Vérifier le port, le mode autonome et les messages de transport réellement reçus. [Push](https://www.ableton.com/en/push/manual/), [Move](https://help.ableton.com/hc/en-us/articles/14661164865308-Using-MIDI-with-Move), [Digitakt II OS 1.17 p. 77](https://www.elektron.se/media/2026/10/Digitakt-2-User-Manual_ENG_OS1.17_260930.pdf#page=77) |
| Ableton Link, dont MPC et Force compatibles | Documenté, absent | Tempo et phase de session. Le transport des participants peut différer. Aucune information certaine sur le clip suivant. [Ableton](https://www.ableton.com/en/live-manual/12/synchronizing-with-link-tempo-follower-and-midi/) et [Akai](https://support.akaipro.com/en/support/solutions/articles/69000814493-akai-pro-mpc-series-force-ableton-link-setup-and-tutorial) |
| Raspberry Pi 4/5 ARM64 | Non testé | Le [paquet Linux](../build-linux.sh) exige x86_64. Tester le JAR sous JDK 17 ARM64 natif, y compris les dépendances natives utilisées, avant de statuer sur la compatibilité. |
| grandMA2 | Tap MIDI simulé. LTC/MTC absents | Essayer séparément note de tempo et slot de timecode externe. [Timecode MA2](https://help.malighting.com/grandMA2/en/help/key_timecode_what_is.html) et [différences MIDI Clock, SPP et MTC](https://help.ableton.com/hc/en-us/articles/209071149-Synchronizing-Live-via-MIDI) |
| Lecteur PC et transport distant | Absents | Séparer lecture audio locale, mise à disposition de média et transport. [Beat Link Trigger](https://blt-guide.deepsymmetry.org/beat-link-trigger/next/Players.html) documente le chargement sur 3000 et l’absence de Fader Start sur ce modèle. Ne rien extrapoler au 3000X ou à l’AZ. |

**Licence à instruire avant le lot 3.** DJ Link est sous [EPL-2.0](../LICENSE). Le [SDK Link](https://github.com/Ableton/link#license) propose GPLv2+ ou licence propriétaire. [Carabiner](https://github.com/Deep-Symmetry/carabiner) utilise la GPL et communique sur loopback avec un client partageant son horloge. Examiner les versions, composants et obligations de redistribution de la solution retenue. Un processus séparé ne suffit pas à conclure. Aucun de ces composants n’a été ajouté.

## Reproduire le scénario et les deux anomalies

Depuis la racine sur macOS ou Linux, sans lancer le serveur ni brancher d’appareil, avec JDK 17+, Python 3 et Node.js.

```sh
./check.sh
node src/test/browser-check.js
python3 scripts/build-demo.py
java -ea -cp target/checks:target/djlink-1.1.0.jar local.djlink.HybridFixture
java -cp target/djlink-1.1.0.jar local.djlink.ReplayExport target/hybrid.jsonl target/hybrid-cdj.json
```

[HybridFixture](../src/test/java/local/djlink/HybridFixture.java) produit huit secondes de données synthétiques. Chaque ligne contient un temps relatif en nanosecondes, une source et un événement. Les octets de `packet` et `midi` sont en hexadécimal. `select` simule une décision de l’opérateur et `disconnect` une perte explicite. Ces marqueurs doivent rester internes aux tests. Aucun fichier importé ne doit pouvoir armer une sortie.

**Vérifié aujourd’hui.** Le test contrôle les périodes MIDI, la chronologie des commandes et l’intervalle de silence. Le rejeu v1 ignore les événements autres que `packet`. Il accepte les 84 paquets des deux platines, conserve le deck 1 à 150 BPM sur 81 états et garde les sorties désactivées. Aucune entrée MIDI physique ou virtuelle n’est ouverte. Le fichier `hybrid-cdj.json` permet d’examiner la partie CDJ dans le simulateur.

**Anomalies observées sur récepteur simulé.** La commande `HybridFixture` affiche aussi deux mesures séparées. Elles restent informatives pour que les correctifs futurs ne soient pas considérés comme des régressions.

1. Un même objet beat présenté deux fois à `acceptBeat` produit deux taps. Vérifier la déduplication par source et génération, y compris côté OSC, sans perdre deux temps légitimes de même phase dans une boucle.
2. Après un beat à 120 BPM puis une pause à 100 ms et une reprise à 126 à 200 ms, le tempo de sortie calculé vaut encore 120. Il passe à 126 quand le beat atteint deux secondes. Invalider l’ancienne phase à la pause et tester séparément la réception d’un beat retardé. Ce cas synthétique ne démontre pas la cause des écarts constatés sur l’AZ.

### Critères pour le prochain moteur

| Instant de la trace | Attendu à implémenter |
| --- | --- |
| 0 à 1,25 s | Deux CDJ à 150, référence 1. Clock seule à 148, transport inconnu. Voie 1 du Xone inconnue puis zéro à 0,5 s. |
| 1,25 à 2,5 s | Start reçu, fader ouvert puis crossfader à 64. Aucun niveau audio déduit. À 2,1 s, choix explicite de la machine, une seule horloge lumière. |
| 2,5 à 4,5 s | Passage à 132, projection recalculée. Stop à 3,5 malgré les ticks persistants, Continue à 4. Invalider les projections à l’arrêt. |
| 4,5 à 7 s | Perte de la machine puis du Xone à 5. Sortie de la référence perdue suspendue. Les CDJ restent visibles, le mixeur redevient inconnu. |
| 7 à 8 s | Retour à 148 sans transport ni rattrapage. Revenir volontairement au CDJ 1 à 7,8 s. Aucun réarmement de timecode. |

## Lots proposés et critères de passage

1. **Socle et simulation.** Corriger les deux cas ci-dessus avec des assertions. Ajouter à côté de `decks` une liste de sources identifiées par session, provenance et identifiant. Décrire capacités, séquence, âge local, tempo, phase, transport à trois états et position avec unité. Distinguer une source de son média. Rejouer le tableau complet, tester le retour d’un ancien master et préserver les cas AZ/CDJ seuls. Décider si une bascule volontaire doit relancer la clock ou la maintenir avant d’activer des sorties hybrides.
2. **Entrée MIDI, puis passerelle facultative.** Commencer par une entrée locale seule. Confirmer l’identité du port après débranchement, interdire les retours vers l’artiste et associer manuellement les voies. Sur Pi, tester d’abord le JAR natif. Prévoir une liaison authentifiée hors du serveur web public, des messages bornés, un état complet au retour, une séquence par session et une expiration locale. Refuser les doublons, les anciens états et une passerelle non autorisée. Mesurer l’écart d’horloge entre hôtes avant toute reconstruction de phase.
3. **Link après examen des licences.** Rejoindre une session isolée sans modifier tempo ni transport. Tester perte de pair et tempo seul. Une session partagée représente une seule source collective.
4. **Régie simultanée.** Afficher heure réelle, durée du set, sources, écart de BPM, qualité de phase et référence verrouillable. Projeter les temps, puis les mesures et phrases de 4, 8 ou 16 mesures uniquement avec métrique et origine établies. Distinguer attente confirmée, estimation et inconnu. Retirer toute attente annulée ou périmée. Repasser les 17 tailles avec CDJ, machine et mixeur.
5. **Segment CDJ et lecteur autonome.** Armement local explicite lié à une platine, un média, des bornes, une cadence et un décalage. Séparer HH:MM:SS:FF, heure et position du morceau. Proposition prudente à tester en simulation, désarmement sur pause, saut, boucle, fin, perte ou changement de piste. Garder la référence tempo indépendante. Tester le lecteur audio local avec un média autorisé, sans commande réelle de platine.
6. **Qualification hors spectacle.** Compléter la [recette](recette-regie.md) par un essai d’une heure sous charge avec pertes, réordonnancement, redémarrage du Pi et coupure réseau. Sur une copie de show MA2, DMX déconnecté, vérifier le slot externe et les playbacks après arrêt et retour du signal, notamment [AutoStart et les options de timecode](https://help2.malighting.com/grandMA2/en/help/key_keyword_timecode.html). Aucune relance de cue sans réarmement. Conserver la commande manuelle.

**Décision Java/Rust.** Comparer uniquement après instrumentation de la référence Java. Rapporter séparément la parité sur traces, les délais logiciels natifs par étape et l’écart au récepteur sur une base temporelle commune. Relever p50, p95, p99, maximum, pertes, dérive, CPU et mémoire à 1, 2 et 6 lecteurs avec téléchargement de waves. L’objectif provisoire de 40 ms à 25 images/s exige une mesure physique. Aucune migration ni précision garantie à ce stade.
