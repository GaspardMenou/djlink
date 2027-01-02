# Bibliothèques et correctifs

DJ Link utilise [Beat Link 8.0.0](https://github.com/Deep-Symmetry/beat-link), copyright © 2016–2025 Deep Symmetry, LLC, sous Eclipse Public License 2.0. Son code source et ses notices sont conservés dans les sources téléchargées et l’archive distribuée. Ce projet est indépendant d’AlphaTheta.

`build.py` applique les adaptations locales suivantes avant compilation, complétées par les apports amont du 12 décembre décrits ci-dessous.

- `VirtualCdj` accepte aussi les états Lighting `0x10` du XDJ-AZ.
- `CdjStatus.TrackSourceSlot` conserve la valeur `7` de la seconde clé USB du XDJ-AZ en mode quatre decks.
- `TimeFinder` vérifie l’absence de position avant de lire `precise`.
- `ConnectionManager` conserve le port du catalogue tant qu’un autre deck partage la même adresse et relance sa découverte lorsqu’il manque.
- `DeviceFinder` accepte les requêtes de catalogue du moniteur pour le CDJ-3000X comme pour le CDJ-3000. Ce changement du 27 décembre 2026 reprend la liste de la [contribution Beat Link nº 103](https://github.com/Deep-Symmetry/beat-link/pull/103). Le moniteur utilise l’attribution automatique de Beat Link à partir du numéro 7.
- `CrateDigger` désactive son démarrage automatique en présence du XDJ-AZ, du CDJ-3000 ou du CDJ-3000X. DJ Link utilise le serveur de métadonnées des platines sur tout le réseau pour éviter de confondre les identifiants DeviceSQL et OneLibrary, y compris si un 3000X rejoint une installation déjà active. La lecture directe de la base OneLibrary ne fait pas partie du portage.

Le handshake Lighting reprend les structures publiques de `VirtualRekordbox` de Beat Link. Les champs d’adresse, de MAC et d’identifiant sont calculés à l’exécution. Les classes modifiées et ces structures restent régies par EPL-2.0. La génération s’arrête si le code source ne correspond pas exactement aux correctifs attendus.

## Licences des composants distribués

La [revue du 2 janvier 2027](docs/veille-pro-dj-link.md) compare les correctifs locaux avec les 45 commits suivants de Beat Link et examine des alternatives Rust. Elle ne modifie ni les dépendances ni les versions distribuées.

La [licence EPL-2.0 de DJ Link](LICENSE) couvre le projet. Les dépendances gardent leurs propres conditions. Les [sources de DJ Link par version](https://github.com/GaspardMenou/djlink/tags) et le [script de construction](https://github.com/GaspardMenou/djlink/blob/main/build.py) permettent de retrouver les versions et les transformations appliquées. Pour reproduire une distribution, utilise le tag de la version concernée.

| Composant | Version | Licence ou notice de la version utilisée |
| --- | --- | --- |
| Beat Link | 8.0.0 | [EPL-2.0](https://github.com/Deep-Symmetry/beat-link/blob/v8.0.0/LICENSE.md), avec les adaptations décrites dans ce document |
| Electro | 0.1.4 | [EPL-1.0](https://github.com/Deep-Symmetry/electro/blob/v0.1.4/LICENSE), copyright © 2018 Deep Symmetry, LLC |
| Crate Digger | 0.2.1 | [EPL-2.0](https://github.com/Deep-Symmetry/crate-digger/blob/v0.2.1/LICENSE), avec la mention de licences secondaires propre à cette bibliothèque |
| Apache Commons Math | 3.6.1 | Apache-2.0, fichiers `META-INF/LICENSE.txt` et `META-INF/NOTICE.txt` du JAR |
| Remote Tea ONC/RPC | 1.1.4 | GNU Library General Public License, version 2 de juin 1991, fichier `META-INF/LICENSE.txt` du JAR. [Sources de la version](https://repo.maven.apache.org/maven2/org/acplt/remotetea/remotetea-oncrpc/1.1.4/remotetea-oncrpc-1.1.4-sources.jar) |
| Kaitai Struct Java Runtime | 0.10 | [MIT](https://github.com/kaitai-io/kaitai_struct_java_runtime/blob/0.10/LICENSE), copyright © 2015–2022 Kaitai Project |
| SQLite JDBC (Willena) | 3.49.0.0 | Apache-2.0 et notice BSD de David Crawshaw dans `LICENSE.zentus` |
| API Guardian | 1.1.2 | Apache-2.0, fichier `META-INF/LICENSE` du JAR |
| SLF4J API | 1.7.36 | [MIT, QOS.ch](https://github.com/qos-ch/slf4j/blob/v_1.7.36/slf4j-api/src/main/java/org/slf4j/Logger.java) |
| SLF4J Simple | 1.7.36 | [MIT, QOS.ch](https://github.com/qos-ch/slf4j/blob/v_1.7.36/slf4j-simple/src/main/java/org/slf4j/impl/SimpleLogger.java) |
| Gson | 2.13.2 | [Apache-2.0](https://github.com/google/gson/blob/gson-parent-2.13.2/LICENSE) |

**Écarts de métadonnées.** Les POM inclus dans Beat Link 8.0.0 et Crate Digger 0.2.1 indiquent EPL-1.0. Le tableau reprend les licences des tags amont cités, qui indiquent EPL-2.0. Le texte de Crate Digger précise les conditions applicables à ses licences secondaires. Ce choix ne modifie pas la licence du code DJ Link.

**Contenu des archives.** Le JAR contient les sources Beat Link modifiées et l’archive source d’origine dans `META-INF/sources/`. Les notices présentes dans les JAR amont sont conservées sous `META-INF/licenses/<bibliothèque-version>/`. Depuis la mise à jour documentaire du 13 décembre 2026, la construction y ajoute aussi les [textes complémentaires](https://github.com/GaspardMenou/djlink/tree/main/LICENSES) absents des JAR amont. Les archives de la bêta 4 publiées le 12 décembre ne contiennent pas encore ces compléments.

**Java embarqué.** Les workflows GitHub Actions utilisent Eclipse Temurin 17. Le runtime créé par `jlink` fournit ses propres textes dans `runtime/legal/` sur Windows et Mac et dans `lib/runtime/legal/` sur Linux. Le fichier `release` du runtime identifie la distribution et sa version. Voir les [sources de Temurin 17](https://github.com/adoptium/temurin17-binaries/releases) pour la version correspondante.

Références du protocole : [états détaillés](https://djl-analysis.deepsymmetry.org/djl-analysis/vcdj.html), [requêtes de métadonnées](https://djl-analysis.deepsymmetry.org/djl-analysis/track_metadata.html).

## Vérification du 2 janvier 2027

Les 14 remplacements de `build.py` portent sur huit fichiers Java de Beat Link 8.0.0. Le [comparateur hors ligne](docs/comparatif-protocoles.md) peut aussi appeler deux décodeurs fournis séparément par l’opérateur. Leurs sources ne sont ni redistribuées ni liées au JAR.

## Décision du 23 novembre 2026

**DJlink conserve Beat Link 8.0.0 et ses cinq correctifs.** Deep Symmetry a publié cette stable le 22 juillet 2025. Maven Central indique toujours `8.0.0` dans les champs `latest` et `release`. Le 27 octobre 2026, Deep Symmetry a publié la préversion 8.1.0-SNAPSHOT au commit `1483c00616`, également en tête de la branche `main` lors de la vérification. [Release stable](https://github.com/Deep-Symmetry/beat-link/releases/tag/v8.0.0) · [Maven Central](https://repo.maven.apache.org/maven2/org/deepsymmetry/beat-link/maven-metadata.xml) · [Préversion](https://github.com/Deep-Symmetry/beat-link/releases/tag/latest-preview) · [43 commits depuis la stable](https://github.com/Deep-Symmetry/beat-link/compare/v8.0.0...1483c006162237bd2681aab95288c345241bcd2d)

### Compatibilité XDJ-AZ

| Correctif sur 8.0.0 | Décision pour un portage sur la préversion |
| --- | --- |
| `VirtualCdj` — statuts Lighting | **Conserver** la réception de `0x10` et le handshake de DJlink. L’amont reconnaît l’AZ et utilise les paquets Channels On-Air pour détecter le mode PRO DJ LINK. DJlink continue d’envoyer son annonce Lighting sur UDP 50000 et sa demande ciblée sur 50002 pour recevoir les états en quatre decks. [Changement quatre decks](https://github.com/Deep-Symmetry/beat-link/commit/76e951e26da97cdf7c86b66f68b77f0ed5e8eee0) |
| `CdjStatus` — second port USB | **Retirer** l’ajout local lors du portage. La préversion décode déjà le slot 7 en `USB_2_SLOT`. [CdjStatus](https://github.com/Deep-Symmetry/beat-link/blob/1483c006162237bd2681aab95288c345241bcd2d/src/main/java/org/deepsymmetry/beatlink/CdjStatus.java) |
| `TimeFinder` — position absente | **Adapter** si la notification de perte de position doit être conservée. Les deux versions corrigées évitent l’exception quand un beat arrive sans position. L’amont saute alors la notification aux écouteurs. L’essai a conservé le comportement local. DJlink lit directement la position dans `TimeFinder` pour ses compteurs et ses captures. [TimeFinder](https://github.com/Deep-Symmetry/beat-link/blob/1483c006162237bd2681aab95288c345241bcd2d/src/main/java/org/deepsymmetry/beatlink/data/TimeFinder.java) |
| `ConnectionManager` — dbserver | **Conserver** les deux changements. DJlink relance la découverte d’un port manquant et conserve le port à la disparition d’un deck si un autre utilise encore la même adresse. [ConnectionManager](https://github.com/Deep-Symmetry/beat-link/blob/1483c006162237bd2681aab95288c345241bcd2d/src/main/java/org/deepsymmetry/beatlink/dbserver/ConnectionManager.java) |
| `CrateDigger` — catalogue | **Conserver** la désactivation sur l’AZ. L’amont distingue DeviceSQL et Device Library Plus. Son nouveau chemin SQLite demande une annonce de média appropriée, un export accessible via NFS et une clé valide. DJlink utilise le dbserver TCP et ne configure aucune clé SQLite. Vérifier titres, grilles, cues et waves sur les deux clés avant d’activer ce chemin. [CrateDigger](https://github.com/Deep-Symmetry/beat-link/blob/1483c006162237bd2681aab95288c345241bcd2d/src/main/java/org/deepsymmetry/beatlink/data/CrateDigger.java) |

La préversion ajoute les métadonnées Beatport Streaming et reconnaît la valeur 14 utilisée par l’AZ pour cette source. La disponibilité des formes d’onde, des cues et de la grille dépend toujours du contenu accessible pour le morceau. Les évolutions de position précise et de génération de beats pour l’Opus Quad ne démontrent aucun gain de précision sur l’AZ. Aucune nouvelle mesure de niveau audio, de position d’EQ ou d’état d’effet par voie n’a été identifiée pour l’AZ. [Slot Beatport de l’AZ](https://github.com/Deep-Symmetry/beat-link/commit/26f18659e5cf) · [Métadonnées Beatport](https://github.com/Deep-Symmetry/beat-link/commit/1483c006162237bd2681aab95288c345241bcd2d) · [Historique amont](https://github.com/Deep-Symmetry/beat-link/compare/v8.0.0...1483c006162237bd2681aab95288c345241bcd2d)

### Essai isolé de la préversion

L’essai utilisait le binaire officiel (SHA-256 `58c43592f889d5cbfd2978a7225a29fc0e885f1eb3f572c0fdd42990dbca2879`) et recompilait les classes corrigées depuis les sources du commit. Le cache de la copie d’essai contenait Crate Digger `0.2.2-20261026.025444-2` et SQLite JDBC Willena `3.50.1.0`, conformément au POM de la préversion. Le build de production continue de télécharger des versions stables depuis Maven Central. [Binaire officiel](https://api.github.com/repos/Deep-Symmetry/beat-link/releases/assets/681756724) · [POM testé](https://github.com/Deep-Symmetry/beat-link/blob/1483c006162237bd2681aab95288c345241bcd2d/pom.xml)

| Vérification | Stable corrigée | Préversion adaptée |
| --- | --- | --- |
| `./check.sh` et build JAR, cible Java 17 | Réussis | Réussis |
| Build macOS, concordance du JAR embarqué | Réussis | Réussis après adaptation de TimeFinder |
| Rejeu local de la capture AZ du 2 octobre 2026 | 738 paquets décodés | 738 décodés, mêmes valeurs pour les champs comparés |

Le rejeu sur les constructeurs de Beat Link couvre 673 états **0x0a** des quatre decks et 65 beats **0x28** du deck 1. Les deux versions donnent les mêmes decks, slots, tempos, pitchs, états de transport et champs de boucle sur cet échantillon. Les statuts contiennent USB 1 ou une source vide. Le test synthétique couvre le slot 7. La prochaine recette matérielle doit établir la séquence de connexion Lighting et le traitement des états `0x10`, charger une référence connue de chaque USB, vérifier titre, wave, grille et position, puis retirer un deck ou reconnecter l’AZ et vérifier le dbserver et les sorties au prochain beat.

### Revue des branches et publications — 27 novembre 2026

Le relevé `git ls-remote --heads` et l’historique complet du dépôt officiel confirment trois branches publiques. Les dates ci-dessous sont celles des commits ; les comparaisons utilisent le commit testé le 23 novembre, `1483c006162237bd2681aab95288c345241bcd2d`.

| Branche | Dernier commit | Comparaison et portée AZ / Mixer |
| --- | --- | --- |
| [`main`](https://github.com/Deep-Symmetry/beat-link/tree/1483c006162237bd2681aab95288c345241bcd2d) | [1483c0061622](https://github.com/Deep-Symmetry/beat-link/commit/1483c006162237bd2681aab95288c345241bcd2d), 27 octobre 2026 | Identique à la préversion testée : requêtes de métadonnées streaming et slot Beatport. Aucun nouveau commit depuis le 23 novembre. |
| [`dbserver-per-ip`](https://github.com/Deep-Symmetry/beat-link/tree/93cd1931c4098224ab8c1dea791548f2b66434fe) | [93cd1931c409](https://github.com/Deep-Symmetry/beat-link/commit/93cd1931c4098224ab8c1dea791548f2b66434fe), 30 juin 2025 | Ancêtre de `main`, 59 commits en retard et aucun commit exclusif. Travaux historiques sur les requêtes dbserver par adresse ; aucune nouveauté AZ ou Mixer à reprendre. |
| [`pssi-to-id-map`](https://github.com/Deep-Symmetry/beat-link/tree/fa101e91706c334734abc5d0d93ecc0f10f0ec11) | [fa101e91706c](https://github.com/Deep-Symmetry/beat-link/commit/fa101e91706c334734abc5d0d93ecc0f10f0ec11), 4 avril 2025 | Ancêtre de `main`, 91 commits en retard et aucun commit exclusif. Travaux historiques de correspondance PSSI / identifiants ; aucune nouveauté AZ ou Mixer à reprendre. |

La recherche dans les branches et les sources confirme la prise en charge existante des canaux **on-air**, distincte d’une mesure continue des niveaux, faders, EQ ou effets : aucune nouvelle exposition de ces mesures AZ n’a été identifiée. [BeatFinder épinglé](https://github.com/Deep-Symmetry/beat-link/blob/1483c006162237bd2681aab95288c345241bcd2d/src/main/java/org/deepsymmetry/beatlink/BeatFinder.java) · [MixerStatus épinglé](https://github.com/Deep-Symmetry/beat-link/blob/1483c006162237bd2681aab95288c345241bcd2d/src/main/java/org/deepsymmetry/beatlink/MixerStatus.java).

La dernière [release stable GitHub](https://github.com/Deep-Symmetry/beat-link/releases/latest) et la [version stable Maven Central](https://repo.maven.apache.org/maven2/org/deepsymmetry/beat-link/maven-metadata.xml) restent **8.0.0** (tag `v8.0.0`, commit `c072c3642bd76b3dbeabbd92eaf3d102eceb0be8`). Le tag [`latest-preview`](https://github.com/Deep-Symmetry/beat-link/releases/tag/latest-preview) pointe toujours sur `1483c0061622`. Les métadonnées du [snapshot Maven Beat Link](https://central.sonatype.com/repository/maven-snapshots/org/deepsymmetry/beat-link/8.1.0-SNAPSHOT/maven-metadata.xml) indiquent `8.1.0-20261027.135635-6`, daté du 27 octobre, et celles de [Crate Digger](https://central.sonatype.com/repository/maven-snapshots/org/deepsymmetry/crate-digger/0.2.2-SNAPSHOT/maven-metadata.xml) indiquent toujours `0.2.2-20261026.025444-2`. Aucun snapshot horodaté plus récent n’a été relevé. La release preview et son binaire ont été publiés le 27 octobre 2026 ; les tags et les métadonnées de release ont été vérifiés séparément.

**Décision :** conserver Beat Link 8.0.0 et les correctifs actuels. Cette revue n’apporte pas de candidat plus récent justifiant une migration ; les limites et essais matériels décrits ci-dessus restent applicables. Aucune modification du build n’a été réalisée.

Sur la minute capturée le 27 novembre à 23:08:44, les JAR de DJlink construits avec la stable corrigée et la préversion adaptée ont chacun décodé les 1 648 paquets enregistrés sans erreur. Les résultats sont identiques sur les champs comparés, avec **841 statuts USB 2** (decks 1 et 2). Il s’agit d’un rejeu hors réseau via les constructeurs, distinct du test sur l’AZ en direct avec la stable. Les titres et waves de deux morceaux USB 2 ont aussi été vérifiés en direct le même jour. Le démarrage de la négociation Lighting et la redécouverte du catalogue après débranchement restent à vérifier. [Relevés sur le matériel](docs/etude-mixeur-xdj-az.md)

### Autres dépendances

- **Gson** est indépendant du décodage Beat Link. L’essai isolé de `2.13.2 → 2.15.0` passe le build et `./check.sh` sur JDK 25 avec compilation `--release 17`. Garder le changement dans un lot séparé jusqu’au test sur le runtime Windows Java 17. [Maven Central](https://central.sonatype.com/artifact/com.google.code.gson/gson)
- **Crate Digger 0.2.1, electro 0.1.4, commons-math3 3.6.1 et apiguardian 1.1.2** sont au dernier niveau stable relevé pour ces artefacts. **Kaitai 0.10, remotetea 1.1.4 et SQLite JDBC Willena 3.49.0.0** suivent les versions attendues par le chemin Beat Link stable. Les candidats 0.11, 1.1.6 et 3.53.4.0 touchent respectivement le décodage binaire, les accès RPC et le catalogue natif. Garder ces versions épinglées en attendant des essais de catalogue et de wave sur l’AZ. [POM Beat Link 8.0.0](https://central.sonatype.com/artifact/org.deepsymmetry/beat-link/8.0.0) · [Crate Digger](https://repo.maven.apache.org/maven2/org/deepsymmetry/crate-digger/maven-metadata.xml) · [Kaitai](https://repo.maven.apache.org/maven2/io/kaitai/kaitai-struct-runtime/maven-metadata.xml) · [remotetea](https://repo.maven.apache.org/maven2/org/acplt/remotetea/remotetea-oncrpc/maven-metadata.xml) · [SQLite JDBC](https://repo.maven.apache.org/maven2/io/github/willena/sqlite-jdbc/maven-metadata.xml)
- **SLF4J** reste en 1.7.36 pour l’API et le moteur `simple`, au niveau de la dernière 1.7. Tester leur migration ensemble vers la stable 2.0.20, notamment le chargement du fournisseur dans le JAR assemblé. La version 2.1.0-alpha1 est une préversion. [Versions SLF4J](https://www.slf4j.org/download.html)

### CI Windows et distribution

Le `main` distant et le commit local pointaient vers `64ffacc`. Le workflow Windows de ce commit a réussi le 15 octobre 2026. Lors de cette vérification du 27 novembre, la release la plus récente était `v1.0.0-beta.3`, du 2 octobre, sur `915e486`, trois commits avant `main`. Les changements de la copie de travail restaient à vérifier sur Windows. [Run Windows](https://github.com/GaspardMenou/djlink/actions/runs/38710027932) · [Release bêta 3](https://github.com/GaspardMenou/djlink/releases/tag/v1.0.0-beta.3)

Garder les versions des actions pour la recette du Mixer. `checkout` est au dernier niveau relevé, 7.0.1. Une mise à jour séparée de `setup-java` de 6.0.1 à 6.3.0 demande de choisir si les annotations du compilateur restent actives. `setup-python` 7.1.0 ajoute notamment la sélection d’un miroir, facultative pour le Python 3.12 actuel en 7.0.0. L’évolution d’`upload-artifact` 7.0.1 vers 7.0.2 concerne notamment les reprises de téléchargement sur HTTP 429. [checkout](https://github.com/actions/checkout/releases/tag/v7.0.1) · [setup-java](https://github.com/actions/setup-java/releases/tag/v6.3.0) · [setup-python](https://github.com/actions/setup-python/releases/tag/v7.1.0) · [upload-artifact](https://github.com/actions/upload-artifact/releases/tag/v7.0.2)

## Bêta 4 du 12 décembre 2026

La version stable retenue reste [Beat Link 8.0.0](https://github.com/Deep-Symmetry/beat-link/releases/tag/v8.0.0). La [comparaison avec le commit 75d1ef63](https://github.com/Deep-Symmetry/beat-link/compare/v8.0.0...75d1ef631b512a3afaccfe59b989bee1705591ed) compte 44 commits. Depuis la préversion du 27 octobre, le seul changement de main est une [mise à jour du plugin Maven de publication](https://github.com/Deep-Symmetry/beat-link/commit/75d1ef631b512a3afaccfe59b989bee1705591ed). Les apports suivants de Deep Symmetry sont adaptés aux sources stables dans `build.py` sous EPL-2.0.

- `VirtualCdj` compare l’âge des statuts sur une horloge monotone, en nanosecondes. [Correctif 62cd92e6](https://github.com/Deep-Symmetry/beat-link/commit/62cd92e65400c901da4d733c4642576479be46eb)
- `CdjStatus` distingue les états Emergency Loop et Slip. Ils n’ajoutent aucune borne de boucle aux statuts courts. [États 30290134](https://github.com/Deep-Symmetry/beat-link/commit/3029013479265fac6adae8d688b7c61930626ad2)
- `CdjStatus`, `MetadataFinder` et `WaveformFinder` reconnaissent le type streaming 6, les slots 9 et 14, sélectionnent la requête de métadonnées correspondante et autorisent une nouvelle tentative pendant l’analyse. [Streaming](https://github.com/Deep-Symmetry/beat-link/commit/c1546c73bced0d3840be7082fabfebce2d3a363c) · [Slot AZ](https://github.com/Deep-Symmetry/beat-link/commit/26f18659e5cff0e6d89967338709131170788a9a) · [Requête de métadonnées](https://github.com/Deep-Symmetry/beat-link/commit/1483c006162237bd2681aab95288c345241bcd2d)

La comparaison hors ligne des trois captures du 27 novembre a porté sur 7 185 paquets en entrée et 2 802 états échantillonnés. Les valeurs de deck déjà présentes, le deck sélectionné, le BPM de sortie, le compteur de réception et la connexion sont identiques avant et après ces adaptations. Le streaming et les bornes longues sont vérifiés sur paquets synthétiques uniquement. Un essai réel reste nécessaire pour la récupération des métadonnées et waves Beatport.

[Dysentery](https://github.com/Deep-Symmetry/dysentery#dysentery) a servi de référence pour visualiser les changements d’octets. Aucun code ni binaire de cet outil n’est embarqué. Son [analyse des statuts](https://djl-analysis.deepsymmetry.org/djl-analysis/vcdj.html) documente les bornes dans les paquets longs du CDJ-3000. Les 6 541 statuts AZ des captures locales du 27 novembre mesurent 292 octets et aucun ne signale une boucle active. Ils ne permettent pas de conclure sur l’existence d’un autre message au moment de l’activation.

## Service Ableton Link facultatif

Le lot 3 utilise le protocole TCP local de [Carabiner 1.3.0](https://github.com/Deep-Symmetry/carabiner/releases/tag/v1.3.0). Le client Java est implémenté dans DJ Link. Le programme externe est fourni et lancé séparément par l’opérateur. Les archives de DJ Link ne contiennent ni Carabiner ni le SDK Ableton Link.

Carabiner déclare une [licence GPL version 2 ou ultérieure](https://github.com/Deep-Symmetry/carabiner/blob/v1.3.0/README.md#licenses). La version 1.3.0 annonce Ableton Link 4.1.1 et gflags 2.3.1. Le [SDK Link](https://github.com/Ableton/link#license) propose une licence GPLv2+ ou propriétaire. Voir également les notices amont de Mongoose et [gflags](https://github.com/Deep-Symmetry/carabiner/blob/v1.3.0/GFLAGS_LICENSE.txt). La CI ARM64 utilise temporairement l’exécutable officiel vérifié par empreinte. Tout projet d’intégration du SDK, de redistribution groupée ou d’installation automatique demande un nouvel examen des licences et des obligations de fourniture des sources.
