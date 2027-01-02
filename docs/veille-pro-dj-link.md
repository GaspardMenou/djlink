# PRO DJ LINK · Faut-il changer de bibliothèque ?

**Revue du 2 janvier 2027** · [DJ Link 1.1.0 bêta 7, a16c728](https://github.com/GaspardMenou/djlink/tree/a16c728448f9c127fdd5a860c735af67c656ff66) · [Plan d’intégration](plan-serveur-regie.md)

**Recommandation proposée** — garder Beat Link 8.0.0 avec les adaptations de DJ Link pour le premier serveur Raspberry Pi. Tester séparément un correctif d’arrêt Java, une bibliothèque Rust de suivi et une source de médias. Aucun candidat examiné n’apporte une preuve de bout en bout pour le parcours « choisir un fichier du Pi, le charger sur une 3000 ou 3000X précise, attendre puis lancer la lecture depuis le web » avec les firmwares actuels.

## Trois résultats à retenir

1. **Les platines savent le faire dans un environnement constructeur.** Pioneer DJ décrit le chargement, la lecture et l’arrêt à distance dans [Stagehand, Device Control → Sound Check](https://www.pioneerdj.com/en/product/software-interfaces/stagehand/) pour les CDJ-3000 et 3000X. Cette preuve concerne l’application iPad et les configurations compatibles. Elle ne fournit ni API pour DJ Link, ni preuve de service de fichiers par un Pi, ni garantie de départ à une image donnée.
2. **L’édition du firmware compte autant que le modèle.** [AlphaTheta, 10 décembre 2026, mise à jour du 18 décembre](https://alphatheta.com/fr/information/important-notice-second-update-on-our-response-to-the-pro-dj-link-vulnerability/) annonce le chiffrement des communications et le retrait temporaire de la version 3.64 de la CDJ-3000 après des problèmes de chargement. Vérifier l’avis en vigueur avant le banc. Les essais tiers antérieurs à décembre ne qualifient pas les versions mises à jour. La liaison TLS entre Pi et régie ne résout pas la compatibilité avec les lecteurs. Conserver les protections constructeur. Toute capacité non établie reste indisponible.
3. **La version publiée de DJ Link a déjà repris plusieurs améliorations Java.** La migration complète changerait également le traitement du catalogue, des lecteurs partageant une IP et des statuts Lighting. Ce sont les points à tester en priorité.

## 1. Beat Link depuis la dernière version stable

| Repère | Résultat vérifié |
| --- | --- |
| [Version stable GitHub](https://github.com/Deep-Symmetry/beat-link/releases/tag/v8.0.0) et [Maven Central](https://repo.maven.apache.org/maven2/org/deepsymmetry/beat-link/maven-metadata.xml) | 8.0.0, publiée en juillet 2025, commit `c072c364`. Version de départ du [build DJ Link](../build.py). |
| [Dernier changement Java](https://github.com/Deep-Symmetry/beat-link/commit/1483c006162237bd2681aab95288c345241bcd2d) | 27 octobre 2026. La référence mobile [latest-preview](https://github.com/Deep-Symmetry/beat-link/releases/tag/latest-preview) pointe sur ce commit au relevé. [Snapshot Maven](https://central.sonatype.com/repository/maven-snapshots/org/deepsymmetry/beat-link/8.1.0-SNAPSHOT/maven-metadata.xml) 8.1.0, compilation `20261027.135635-6`. |
| [Comparaison de la stable avec main](https://github.com/Deep-Symmetry/beat-link/compare/v8.0.0...91667dcc7f7ff32561ecfc70d77ab9b92ab4558f) | 45 commits, 20 fichiers modifiés dont 17 sous `src/main/java`. Aucune avance exclusive de `dbserver-per-ip` ou `pssi-to-id-map` sur ce main. |
| Depuis la préversion | [Plugin de publication Maven](https://github.com/Deep-Symmetry/beat-link/commit/75d1ef631b512a3afaccfe59b989bee1705591ed) le 12 décembre, puis [badge Maven du README](https://github.com/Deep-Symmetry/beat-link/commit/91667dcc7f7ff32561ecfc70d77ab9b92ab4558f) le 31 décembre UTC. Aucun changement de code Java entre ces deux repères et la préversion. |

### Inventaire des adaptations avant une migration

Le [script de construction](../build.py) impose une correspondance textuelle unique pour chaque remplacement dans huit fichiers. Plusieurs motifs ont disparu en amont. Changer simplement la version dans le script ferait échouer la construction. Garder la [notice des sources distribuées](../THIRD_PARTY.md) cohérente avec chaque essai destiné à être livré.

| Zone | Ce qui a changé | Décision proposée et vérification |
| --- | --- | --- |
| CDJ-3000X | [Reconnaissance OneLibrary et requêtes de métadonnées](https://github.com/Deep-Symmetry/beat-link/commit/ff0008d2709df2c5c3d0e2ed4428c855fc0d6008). DJ Link reprend la liste de périphériques flexibles. | Retirer seulement le doublon dans `DeviceFinder` lors d’une migration. Tester deux médias portant le même identifiant et des titres différents. |
| Fraîcheur et arrêt | [Âge des états sur horloge monotone](https://github.com/Deep-Symmetry/beat-link/commit/62cd92e65400c901da4d733c4642576479be46eb) déjà repris. [Arrêt de VirtualCdj](https://github.com/Deep-Symmetry/beat-link/commit/855d0bd664716886445fefaddd587aab7b222934) encore distinct. | Premier essai de rétroportage à isoler. Vérifier arrêt pendant découverte, perte du réseau et redémarrage. Un seul moniteur et une seule boucle Lighting après reprise. |
| Sources et formes d’onde | [Boucle de secours](https://github.com/Deep-Symmetry/beat-link/commit/3029013479265fac6adae8d688b7c61930626ad2), [streaming](https://github.com/Deep-Symmetry/beat-link/commit/c1546c73bced0d3840be7082fabfebce2d3a363c), [slot AZ](https://github.com/Deep-Symmetry/beat-link/commit/26f18659e5cff0e6d89967338709131170788a9a) et [requêtes de métadonnées](https://github.com/Deep-Symmetry/beat-link/commit/1483c006162237bd2681aab95288c345241bcd2d). | Les valeurs utiles de `CdjStatus`, la logique de `MetadataFinder` et la nouvelle tentative de `WaveformFinder` sont déjà présentes. Tester source sans analyse et remplacement de piste. Le [signalement RGB](https://github.com/Deep-Symmetry/beat-link/issues/106) demande une comparaison visuelle de référence avant correction. |
| Position | [TimeFinder sans position précédente](https://github.com/Deep-Symmetry/beat-link/commit/9c0db7d6cfa6dda82688655e413fbb12ac812128). | Les deux variantes évitent l’exception. En l’absence de position, notre variante notifie les abonnés et l’amont saute le bloc. Tester l’effacement d’une ancienne position avant tout armement. |
| AZ et réseau mixte | [Premiers travaux quatre decks](https://github.com/Deep-Symmetry/beat-link/commit/76e951e26da97cdf7c86b66f68b77f0ed5e8eee0), [évolution du catalogue](https://github.com/Deep-Symmetry/beat-link/commit/b3144e97b52e7261ff0cf528bf09fc4668db7d82). | Préserver le traitement des statuts Lighting dans `VirtualCdj`, la redécouverte et le partage du port dans `ConnectionManager`, ainsi que la politique prudente de `CrateDigger` sur réseau mixte. L’amont suit une autre politique par appareil. Tester retrait d’un deck sans disparition des autres et arrivée tardive d’un lecteur. |
| Cohabitation | [Filtrage par nom](https://github.com/Deep-Symmetry/beat-link/commit/a12c213002a5309888a3ad95805dd7355e0bda0e) et [signalement de conflit d’identité](https://github.com/Deep-Symmetry/beat-link/issues/98). | Tester la sélection de carte et les collisions en multiréseau. Le test Auto-IP de la bêta 7 couvre le lien PC–Pi, pas la découverte de platines par le Pi. |
| Commandes | Le [diff de VirtualCdj](https://github.com/Deep-Symmetry/beat-link/compare/v8.0.0...91667dcc7f7ff32561ecfc70d77ab9b92ab4558f) n’ajoute pas de nouveau chemin de lecture. | Les fonctions de chargement et Fader Start ne suffisent pas à établir la compatibilité Play. Pour une future écoute des commandes, vérifier aussi la [notification dans la boucle des quatre canaux](https://github.com/Deep-Symmetry/beat-link/blob/91667dcc7f7ff32561ecfc70d77ab9b92ab4558f/src/main/java/org/deepsymmetry/beatlink/BeatFinder.java#L247-L277). Risque de notifications multiples relevé à la lecture, non reproduit ici. |

### Ce qui a été exécuté pour cette étude

Sur macOS ARM64, JDK 25.0.2, cible Java 17, deux essais isolés ont utilisé les mêmes tests DJ Link de `a16c728`. Aucune platine, aucun réseau de spectacle, aucune sortie réelle. Les captures restent locales.

| Essai | JAR publié bêta 7 | Sources Beat Link `91667dcc` sans adaptations locales |
| --- | --- | --- |
| [SelfCheck](../src/test/java/local/djlink/SelfCheck.java) avec assertions et ressources web | Réussi | Réussi après ajout des ressources web au chemin des classes |
| Lecture locale d’une capture AZ du 27 novembre via un utilitaire de diagnostic local | 13 annonces, 115 statuts ou beats, 4 decks sans conflit | Mêmes compteurs et mêmes numéros de decks |
| Session réelle de découverte, transfert de média, lecture, latence, endurance sur Pi | Non mesurés dans cette comparaison | Non mesurés dans cette comparaison |

La première compilation comparative a produit 13 avertissements. La première exécution sans les ressources web échouait sur la page d’accueil. Rétablir `src/main/resources` a suffi, sans modifier le logiciel. L’essai utilise les autres dépendances de DJ Link, dont Crate Digger 0.2.1 et SQLite JDBC 3.49.0.0. Le [POM amont](https://github.com/Deep-Symmetry/beat-link/blob/91667dcc7f7ff32561ecfc70d77ab9b92ab4558f/pom.xml) demande notamment Crate Digger 0.2.2-SNAPSHOT et SQLite JDBC 3.50.1.0. Le résultat vaut pour cette combinaison expérimentale. Le rejeu injecte les états décodés et ne traverse pas la découverte UDP de `VirtualCdj`. Une parité des compteurs ne garantit ni l’identité des métadonnées ni celle des timings.

**Reproduire la comparaison Java** — depuis la racine de la bêta 7, avec les dépendances présentes dans `.tools/lib` après `./check.sh`. Le premier contrôle utilise le JAR local construit avec les adaptations. Pour reproduire exactement la référence publiée, remplacer son chemin par celui du JAR téléchargé et vérifié. Le second contrôle compile uniquement dans un répertoire temporaire. La capture privée et son utilitaire local sont exclus de cette procédure.

```bash
set -eu
work=$(mktemp -d)
git clone --filter=blob:none --no-checkout https://github.com/Deep-Symmetry/beat-link.git "$work/beat-link"
git -C "$work/beat-link" checkout --detach 91667dcc7f7ff32561ecfc70d77ab9b92ab4558f
mkdir "$work/base" "$work/upstream"
javac --release 17 -proc:none -encoding UTF-8 -cp target/djlink-1.1.0.jar \
  -d "$work/base" src/test/java/local/djlink/*.java
java -ea -Djava.awt.headless=true -cp "$work/base:target/djlink-1.1.0.jar" local.djlink.SelfCheck
libs=$(find .tools/lib -name '*.jar' ! -name 'beat-link*' | paste -sd: -)
find "$work/beat-link/src/main/java" src/main/java src/test/java \
  -name '*.java' ! -name module-info.java > "$work/files"
javac --release 17 -proc:none -encoding UTF-8 -cp "$libs" -d "$work/upstream" @"$work/files"
java -ea -Djava.awt.headless=true -cp "$work/upstream:src/main/resources:$libs" local.djlink.SelfCheck
```

## 2. Bibliothèques et projets comparables

Relevé de dépôts publics, de leurs manifestes, historiques et comptes rendus matériels. Les liens fixent les révisions examinées. Les résultats matériels cités appartiennent aux auteurs. Aucun candidat Rust n’a été compilé, chronométré ou testé sur notre Pi. Les licences indiquées décrivent les fichiers du projet, sans conclure sur les conditions de redistribution d’un assemblage.

| Projet et date du commit relevé | Périmètre étayé | Usage proposé et limite |
| --- | --- | --- |
| [chrisle/alphatheta-connect-rs](https://github.com/chrisle/alphatheta-connect-rs/tree/ed1c5b70cfc420ae3859461a12570bba8564567c) · 20/12/2026 · MIT | Rust 1.85 minimum, version du manifeste 0.28.6. États, position, métadonnées, formes d’onde, commandes. Port de la [bibliothèque TypeScript](https://github.com/chrisle/alphatheta-connect/tree/6cf84ebab61a83cf5872221d3aeda6328ebe8afb). | **Premier candidat Rust pour comparer le décodage.** Les [notes d’essai](https://github.com/chrisle/alphatheta-connect-rs/blob/ed1c5b70cfc420ae3859461a12570bba8564567c/docs/REMOTE.md) indiquent un chargement depuis une clé sur 3000, une tentative non reproductible depuis une source réseau et des essais de transport. Les [essais Play/Pause](https://github.com/chrisle/alphatheta-connect-rs/blob/ed1c5b70cfc420ae3859461a12570bba8564567c/docs/STAGEHAND.md) citent le client TypeScript, deux 3000, un DJM-A9 et le firmware 3.22. À reproduire avec le port Rust. CUE, 3000X et versions récentes non acquis. |
| [Compellerai/prodjlink-rs](https://github.com/Compellerai/prodjlink-rs/tree/3393dcb15a7c6eb1f0117e0d00dd1e3638923a8f) · 16/05/2026 · MIT | Bibliothèque Rust, version 0.2.0 du manifeste. Suivi des BPM, états, slots, identifiants et métadonnées. CDJ-3000 cité parmi les matériels testés. | Bon témoin minimal pour mesurer le suivi. Sa découverte active occupe une identité. Aucune preuve de serveur média ou de commande complète. |
| [usr-ein/prolink](https://github.com/usr-ein/prolink/tree/ae895adc0a97fe2c791ed3bec0d5bcfd446b3fed) · 15/10/2026 · GPL-3.0-only | [Crate prolink 0.5.0](https://docs.rs/prolink/0.5.0/prolink/). Client et serveur média. Navigation et lecture rapportées sur deux CDJ-2000NXS 1.44. | Référence pour le catalogue et les fichiers. Les résultats sur NXS ne couvrent pas les CDJ-3000 ni la commande du départ. |
| [k3lb-808/prolink](https://github.com/k3lb-808/prolink/tree/7ac9144d491508c6955025df3b19863ef02379e2) · 31/10/2026 · GPL-3.0-only | Dérivé du précédent. Navigation, chargement et lecture depuis le serveur annoncés sur XDJ-AZ physique. Écritures de repères sur le support également prévues. | Piste AZ à isoler sur média jetable. Le fait de lire depuis le serveur ne prouve pas une commande Play depuis le web. Exclure les écritures sur les médias artistes. |
| [chrisle/rbxport](https://github.com/chrisle/rbxport/tree/33a1f55ee81284eb0eb0e5060b4ea3504c69df24) · 30/12/2026 · GPL-2.0-or-later | Application de gestion de bibliothèque avec une [source Link Export](https://github.com/chrisle/rbxport/tree/33a1f55ee81284eb0eb0e5060b4ea3504c69df24/crates/rbl-link). Son [catalogue de tests](https://github.com/chrisle/rbxport/blob/33a1f55ee81284eb0eb0e5060b4ea3504c69df24/docs/reference/link-testing.md) distingue émulation 3000, export USB AZ et matériel réel. | **Piste pour un fichier hébergé côté serveur.** Vérifier les formats, l’analyse, la lecture jusqu’au bout et le coût mémoire sur ARM64. Aucun verdict sur une installation Pi → 3000X. |
| [anweiss/prodjlink-rs](https://github.com/anweiss/prodjlink-rs/tree/4fc2bb302b0c3f8a07bb27598f64bd38aa1ce4ea) · 16/04/2026 | Projet distinct de Compellerai. Annonce des décodeurs, formes d’onde, commandes et tests synthétiques. | Licence de réutilisation non identifiée dans le manifeste, le README ni à la racine. Écarter toute reprise de code en attendant une clarification. |
| [Lumi](https://github.com/victorblanco-tech/lumi/tree/72b038fb7b8d9a173935b7ca43014cfd8558cf52) · 13/11/2026 · EPL-2.0 | Application Rust avec [adaptateur Java Beat Link](https://github.com/victorblanco-tech/lumi/blob/72b038fb7b8d9a173935b7ca43014cfd8558cf52/bridges/prolink/src/main/java/co/victorblan/tech/lumi/prolink/BeatLinkRuntime.java). | Exemple de séparation du moteur et de l’interface. Ne fournit pas un second moteur de décodage indépendant pour le comparatif. |

**Autres écosystèmes.** [prolink-connect](https://github.com/evanpurkhiser/prolink-connect/tree/3705658c44aae83a21f4d39538041f9e6a7fc5f1) (TypeScript, MIT) propose états, métadonnées et contrôle. [prolink-go](https://github.com/evanpurkhiser/prolink-go/tree/c3d04cc96760205e8c54f2b0c30bfeaee89d755f) (Go, MIT) fournit un autre point de comparaison pour les états. [python-prodj-link](https://github.com/flesniak/python-prodj-link/tree/b08921e91a72f0f170916f425ad79e8ed4bd153b) (Apache-2.0) comprend un lecteur virtuel, un client du catalogue et des vues de forme d’onde. Aucun de ces dépôts n’établit à lui seul le parcours complet sur nos deux modèles.

**Distribution.** Avant d’inclure un composant, relever sa licence, ses dépendances et les notices à reproduire, puis faire valider la distribution envisagée sous la [licence actuelle](../LICENSE). Un programme séparé facilite les tests et le retrait. Cela ne suffit pas à trancher les questions de licence. Aucun de ces composants n’est ajouté aux livrables par cette étude.

## 3. Ce que la régie peut demander à une platine

| Étape | Preuve disponible | Ce que DJ Link doit encore démontrer |
| --- | --- | --- |
| Accéder au titre | [Source USB ou rekordbox LINK Export](https://downloads.support.alphatheta.com/manuals/dj-players/CDJ-3000X/html/en/000_CDJ-3000X_IM_01_EN_DRI1956-A_en/Product_overview/Product_overview.htm). Un fichier choisi dans notre navigateur reste sur le poste. | Vérifier le support, le lecteur source, la bibliothèque et l’identité du titre. Le cas du fichier uniquement sur le Pi exige son propre serveur média. |
| Charger | [Beat Link Trigger](https://blt-guide.deepsymmetry.org/beat-link-trigger/next/Players.html) documente le chargement tiers sur 3000. [Beat Link](https://deepsymmetry.org/beatlink/apidocs/org.deepsymmetry.beatlink/org/deepsymmetry/beatlink/VirtualCdj.html) demande une référence déjà accessible. | Sur chaque modèle, confirmer le titre reçu et le comportement Auto Cue. Un chargement peut déjà produire du son. Aucune hypothèse de pause. |
| Déclencher | Le Fader Start historique n’est pas pris en charge sur 3000 selon Beat Link Trigger. Stagehand propose un autre parcours. Le [logiciel tiers ProDJLink](https://www.prodjlink.com/help/compatibility) déclare Play/Cue sur 3000 et demande de vérifier la 3000X. | Qualifier chaque action et chaque firmware séparément. Ne jamais présenter le support constructeur comme une intégration DJ Link. Un bouton à bascule ne doit pas être rejoué après un délai ou une déconnexion. |
| Confirmer | L’état et la progression de la position renseignent sur la lecture. | Exiger un état frais de la bonne session et du bon titre. Mesurer séparément le son qui arrive et le décalage lumière. Un acquittement réseau ne prouve aucun des deux. |

**Verdict pratique** — commencer par une bibliothèque déjà lisible par une platine dédiée, puis tester le départ volontaire. Introduire les fichiers du Pi dans un essai distinct. Si le départ distant ne peut pas être validé avec les protections en vigueur, conserver l’opérateur à la platine et suivre sa lecture depuis la régie. Pour les détails de l’interface, des profils et des essais, voir le [plan par lots](plan-serveur-regie.md).
