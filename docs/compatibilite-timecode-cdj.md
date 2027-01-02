# Charger un titre depuis le PC et suivre un segment sur grandMA2

**Lot 5 · 1er janvier 2027 · étude documentaire, sans essai matériel.** Pour lire un titre depuis la régie, utiliser le lecteur audio local du navigateur avec un fichier autorisé et vérifier la sortie son du PC. La lecture reste indépendante des platines. DJ Link ne partage pas ce fichier sur PRO DJ LINK et n’envoie aucune commande de chargement ou de lecture aux artistes.

## Peut-on lancer le titre sur la platine depuis le PC ?

**Complément du 2 janvier 2027.** Le constructeur documente le chargement et la lecture à distance dans [Stagehand pour iPad, Sound Check](https://www.pioneerdj.com/en/product/software-interfaces/stagehand/) sur CDJ-3000 et CDJ-3000X. Le tableau ci-dessous distingue les autres voies, dont Fader Start. Aucun de ces parcours n’est activé dans DJ Link. Vérifier la [compatibilité par firmware et les limites des bibliothèques](veille-pro-dj-link.md) avant de préparer le [parcours de commande depuis la régie](plan-serveur-regie.md).

**Un chargement peut déjà produire du son.** Le [manuel rekordbox 7.3, p. 115](https://cdn.rekordbox.com/files/20261125175011/rekordbox7.3.0_manual_EN.pdf#page=115) décrit un glisser-déposer sur l’icône du lecteur qui charge et lance le titre. Ce comportement général reste à vérifier par modèle, firmware et réglage Auto Cue. Conserver le verrouillage de chargement en lecture (`Eject/Load Lock`). Pour un départ à un instant choisi, prévoir un opérateur à la platine.

| Appareil | Accès au fichier du PC via rekordbox LINK EXPORT | LOAD par un logiciel tiers | Départ et retour au Cue par Fader Start réseau |
| --- | --- | --- | --- |
| CDJ-3000 | [Documenté sur LAN](https://cdn.rekordbox.com/files/20261125175011/rekordbox7.3.0_manual_EN.pdf#page=89) | Oui selon [Beat Link Trigger](https://blt-guide.deepsymmetry.org/beat-link-trigger/next/Players.html) | Non selon ce même guide |
| CDJ-3000X | [Documenté sur LAN](https://downloads.support.alphatheta.com/manuals/dj-players/CDJ-3000X/html/en/000_CDJ-3000X_IM_01_EN_DRI1956-A_en/Product_overview/Product_overview.htm) | Non vérifié | Non vérifié |
| XDJ-AZ | [LAN, USB ou Wi-Fi](https://downloads.support.alphatheta.com/manuals/all-in-one-dj-systems/XDJ-AZ/html/en/000COV_en/Connections_%28basic_styles%29/Connections_%28basic_styles%29.htm) | Non vérifié par deck | Non vérifié |

Sur l’AZ, le [bouton LOAD du deck](https://downloads.support.alphatheta.com/manuals/all-in-one-dj-systems/XDJ-AZ/html/en/000COV_en/Track_selection/Track_selection.htm) laisse la lecture en pause si Auto Cue est actif. Les observations du [mixeur AZ](etude-mixeur-xdj-az.md) et les limites publiées pour le XDJ-XZ ne permettent pas de conclure sur les commandes réseau de l’AZ.

Dans [Beat Link 8.0.0 utilisé par DJ Link](../build.py), [VirtualCdj](https://deepsymmetry.org/beatlink/apidocs/org.deepsymmetry.beatlink/org/deepsymmetry/beatlink/VirtualCdj.html) distingue deux demandes. `sendLoadTrackCommand` désigne un titre déjà accessible par sa source, son emplacement, son type et son identifiant rekordbox. `sendFaderStartCommand` diffuse une commande limitée aux lecteurs 1 à 4. Sur les appareils compatibles, le [départ exige un lecteur arrêté au Cue](https://blt-guide.deepsymmetry.org/beat-link-trigger/next/Players.html). DJ Link n’appelle aucune de ces méthodes.

## Du repère visuel à la grandMA2

**Dans DJ Link**, armer explicitement le segment du morceau sur le lecteur choisi. L’affichage `HH:MM:SS:FF` exige une [position précise](../src/main/java/local/djlink/DjLink.java) (`positionPrecise`). Sans cette donnée, laisser le segment désarmé, même si le tempo est connu. Le [tap MIDI grandMA2](../README.md#lumière) donne le tempo. **Le lot 5 n’émet ni LTC ni MTC.**

Sur [grandMA2 3.9](https://help.malighting.com/grandMA2/en/help/key_timecode_what_is.html), qualifier chaque entrée séparément avec un générateur externe.

- **LTC** — sortie audio dédiée, hors diffusion et retours, vers l’[entrée LTC IN](https://help.malighting.com/grandMA2/en/help/key_fs_connect_smpte_ltc.html) de la console. Minimum 200 mV. MA indique 24, 25 ou 30 i/s et interprète 29,97 ou 30 drop-frame comme 30 i/s.
- **MTC** — générateur MIDI Time Code vers MIDI IN de la console ou [MIDI In Device sur onPC](https://help.malighting.com/grandMA2/en/help/key_onpc_details.html). Vérifier le port et la réception du temps absolu. Une MIDI Clock seule ne le fournit pas.

Dans `Setup → Network → MA Network Configuration → Console / onPC`, contrôler `SMPTE TC` ou `MIDI TC` puis affecter le même slot au Timecode Show. Par défaut sur un nouveau show, LTC arrive au slot 1 et MTC au 2. Fixer la même cadence et appliquer le décalage une seule fois. À 25 i/s, une image vaut 40 ms.

## Essai à prévoir hors spectacle

1. Isoler le banc des artistes et de la diffusion. Débrancher le DMX et isoler la console des réseaux lumière. Couper les sorties MIDI et OSC de DJ Link. Le [simulateur dans l’interface](regie-hybride.md) laisse tourner le moteur réel. Pour tout essai de commande ultérieur, obtenir l’autorisation locale et utiliser un seul lecteur de test avec un fichier synthétique. Relever modèle, firmware, source, Auto Cue, verrouillage et état après chargement.
2. Sur une copie du show avec une cue factice, partir avec [AutoStart désactivé](https://help2.malighting.com/grandMA2/en/help/key_keyword_timecode.html). Noter `StatusCall` (synchronisation immédiate) et `SwitchOff` (arrêt ou maintien des playbacks à l’extinction du show). Vérifier le slot et les playbacks séparément.
3. Comparer le repère source et le temps reçu en lecture stable, puis essayer pause, saut, boucle, fin de segment, changement de titre, perte et retour du signal. Noter l’écart en images. Refuser la mise en service si une cue repart sans réarmement volontaire ou si la commande manuelle devient indisponible.
