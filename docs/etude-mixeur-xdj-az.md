# Données du mixeur XDJ-AZ dans DJLink

Étude du 23 novembre 2026. La disponibilité des données en lecture autonome et le routage audio USB restent à vérifier sur un XDJ-AZ.

## Synthèse et matrice

| Donnée recherchée | Ethernet / Beat Link 8.0.0 | USB MIDI | USB audio PCM | Sortie analogique |
| --- | --- | --- | --- | --- |
| Niveau audio des quatre voies | Aucun niveau chiffré documenté dans les statuts consommés. `onAir` est binaire, pas une mesure. | Fader et trim sont des positions de commande, pas le signal. | Un mix stéréo est une piste plausible ; quatre voies séparées et leur point de prise ne sont pas établis. | Mix master ou retour cabine mesurable avec une interface audio. Aucune de ces sorties n'isole les quatre voies. |
| Niveau master | Pas de niveau audio documenté ici. Le master de tempo est une autre notion. | Position MASTER LEVEL documentée (CC 24). | Un flux audio USB sortant est documenté ; disponibilité, paire et point exact du mix à confirmer sur la machine. Peak/RMS calculables en dBFS sur les échantillons reçus. | Peak/RMS calculables sur les échantillons de l'interface. Valeurs dBFS propres à celle-ci, pas directement dBu sans étalonnage. |
| EQ/ISO et trim | Pas exposés par l'application ni établis sur AZ. | Positions HI/MID/LOW et TRIM documentées, 0–127 ; fonctionnement réel selon mode à vérifier. EQ/ISO change la réponse ; les valeurs ne sont pas des dB mesurés. | Le son peut refléter le traitement présent au point de capture, sans identifier les positions. | Le mix reflète les traitements audibles en amont de la sortie, sans révéler leurs réglages. |
| Sound Color FX | Non établi. | Sélection, commandes COLOR et PARAMETER listées ; messages d'action ne prouvent pas l'état initial ou l'effet audible. | Effet audible si inclus dans le flux ; identification et valeur impossibles à garantir par analyse seule. | Même limite sur le mix capturé. |
| Beat FX | Non établi. | Sélecteur de type et affectation, boutons et paramètres listés séparément ; émission et état à valider. | Effet audible si inclus ; ne donne pas son type ni sa cible avec certitude. | Même limite. |

## Réseau et application existante

[Beat Link](https://github.com/Deep-Symmetry/beat-link) est une bibliothèque issue de rétro-ingénierie ; [8.0.0 est une version stable et 8.1.0-SNAPSHOT une préversion](https://github.com/Deep-Symmetry/beat-link/releases). Le projet fixe 8.0.0 dans `build.py`, et `DjLink.java` consomme les `CdjStatus`, beats, métadonnées et waves. Le statut expose `isOnAir()` seulement tant que frais ; ce champ ne mesure ni amplitude, ni clipping, ni présence réelle d'audio. Le [manuel](https://downloads.support.alphatheta.com/manuals/all-in-one-dj-systems/XDJ-AZ/html/en/000COV_en/Part_names/Part_names.htm) décrit ON AIR comme disponibilité de sortie vers MASTER. L'[analyse Deep Symmetry](https://djl-analysis.deepsymmetry.org/djl-analysis/mixer_integration.html) distingue les paquets Channels On Air et Mixer Status ; leur existence générale ne prouve pas que l'AZ expose des valeurs de mixeur supplémentaires.

Un relevé local du 2 octobre 2026, réalisé en Wi-Fi sur 30 secondes, compte 673 états répartis sur les quatre decks et 65 beats du deck 1. L’essai portait sur la lecture et ne couvre ni le mixeur ni Ethernet filaire.

## Observation sur XDJ-AZ du 27 novembre 2026

L’API de l’application en cours d’exécution a reçu 206 paquets pendant 8,03 secondes, avec la même génération de source. Les quatre decks ont transmis des statuts frais. Les decks 1 et 2 indiquaient USB 2 et fournissaient chacun un titre et une forme d’onde correspondant à la référence chargée (10 054 et 9 139 échantillons d’analyse). Le deck 1 était en pause. Le deck 2, master à 133,05 BPM, a transmis 18 beats et sa position estimée a avancé. Les decks 3 et 4 étaient vides. Aucun compteur de retard de statut n’a augmenté sur cette fenêtre.

Ce relevé en cours de lecture valide la réception des quatre états et l’accès aux titres et waves sur USB 2. Le démarrage du handshake, les changements de source, les gestes d’EQ et de FX et le routage audio USB restent à observer. Les sorties MIDI et OSC étaient désactivées.

### Analyse passive pendant le mix du 27 novembre

Le journal local de DJ Link enregistre les objets `CdjStatus` et `Beat` acceptés par le moteur. Les deux relevés ci-dessous portent sur ces familles. La comparaison utilise les octets de charge utile, depuis le premier octet de la signature PRO DJ LINK. La chaîne de version lue dans les statuts de cet appareil était `1.05`.

| Début (heure de Paris) | Durée | États (0x0a, 292 octets) | Beats (0x28, 96 octets) | Routage observé |
| --- | --- | ---: | ---: | --- |
| 23:03:36 | 60 s | 1 548 | 226 | Deck 1 On Air, deck 2 hors antenne même quand il envoyait des beats. |
| 23:08:44 | 60 s | 1 441 | 207 | Deck 1 On Air sur les 446 états. Sur le deck 2, le bit On Air est retombé vers +36,6 s et remonté vers +37,1 s. |

Le bit `0x08` à l’offset `0x89` du statut donne une information de routage binaire. Pendant le deuxième relevé, les seuls octets variables du deck 1 étaient `0xa3` (compteur de beats), `0xa6` (temps dans la mesure), `0x11d` et `0x11e`. Sur les decks 3 et 4, les statuts étaient identiques d’une réception à l’autre. Le compteur de captures rejetées par la file locale est resté stable.

- **Tampon de lecture.** Deep Symmetry décrit `0x11d` et `0x11e` comme des indications de mise en tampon autour de la tête de lecture, et `0x11f` comme un indicateur de morceau entièrement en mémoire. Sur le deck 1, le couple est passé de (87, 147) à (24, 210) avec une somme de 233 ou 234 et `0x11f = 1` pendant toute la minute. Cette observation est compatible avec l’interprétation documentée. [Format des statuts](https://djl-analysis.deepsymmetry.org/djl-analysis/vcdj.html)
- **Impulsion à l’offset 0x62.** Le passage 0 → 255 → 0 sur le deck 1 apparaît à 21:57:24 et de nouveau vers +25,9 s dans le relevé de 23:03. Cet octet reste à zéro dans celui de 23:08. Son rôle reste indéterminé.
- **Niveaux, EQ et effets.** Aucun champ observé dans les statuts et beats ne permet d’attribuer une amplitude à une voie ou au master, une position à HI/MID/LOW ou une valeur à Sound Color FX ou Beat FX. Le mix n’était pas accompagné d’un relevé horodaté des gestes ou d’une référence audio. Les valeurs live correspondantes restent indisponibles dans le Mixer.

### Capture Ethernet directe sur le Mac

À **23:12:36**, une capture distincte a échantillonné les datagrammes UDP provenant de l’adresse de l’AZ sur l’interface Ethernet du Mac, en écoutant le trafic normalement visible sur cette interface. Le filtre retenait les destinations 50000–50002 et, sur tout autre port, les charges utiles commençant par les quatre premiers octets de la signature PRO DJ LINK. L’analyse a vérifié la signature complète. La limite de 800 trames a été atteinte en 4,7 secondes. Cette fenêtre est postérieure à celle du journal applicatif. L’empreinte SHA-256 du PCAP conservé localement est `7d795c8fd7c01cd95ba088ab1445611bfa4a862d8afe7c323ef0fbda6c4394d4`.

| Port UDP de destination | Type | Taille de charge utile | Nombre | Observation |
| --- | --- | ---: | ---: | --- |
| 50000 | `0x06` | 54 octets | 13 | Annonces avec six identifiants distincts (1, 2, 3, 4, 5 et 33). |
| 50001 | `0x28` | 96 octets | 10 | Beats du deck 1. |
| 50002 | `0x0a` | 292 octets | 105 | États des quatre decks. |
| 50004 | `0x20` | 44 octets | 672 | Unicast, émetteur logique 33. Intervalle médian 7,13 ms. |

**Flux 50004.** Le mot de quatre octets en ordre réseau à l’offset `0x24` va de `0x0011cc71` à `0x0011cf10`. Les 671 transitions successives valent exactement +1. Seuls les deux octets de poids faible ont changé dans cette fenêtre. Les 40 octets en dehors de ce mot sont identiques sur les 672 charges utiles. Un relevé indépendant sur XDJ-AZ décrit également ce type, sa taille et sa cadence. Ce résultat caractérise ce flux précis. Il laisse ouvertes les autres familles de paquets et les autres modes de l’appareil. [Relevés XDJ-AZ de prolink-monitor](https://github.com/fidow/prolink-monitor) · [Types de paquets PRO DJ LINK](https://djl-analysis.deepsymmetry.org/djl-analysis/packets.html)

L’expérience indépendante avec mouvements de faders rapporte aussi le changement du bit On Air dans les statuts de deck. Notre capture du mix observe deux transitions de ce bit, sans chronologie des mouvements physiques. Les preuves obtenues justifient l’indicateur binaire de DJlink. Elles restent insuffisantes pour graduer un fader, un niveau, un EQ ou un effet. [Essai des voies du mixeur](https://github.com/fidow/prolink-monitor#the-mixer-channels)

## USB MIDI : commandes, pas télémétrie audio

La [liste MIDI officielle](https://downloads.support.alphatheta.com/software_info/all-in-one-dj-systems/XDJ-AZ/XDJ-AZ_MIDI_Message_List_E1.pdf), page 2, donne les messages XDJ-AZ → ordinateur. Sur la section mixeur / effets, canal MIDI 5, `B4` désigne un **Control Change**, pas une note ; le numéro Data1 identifie la commande et Data2 sa valeur. Le canal 5 emploie aussi des notes `94` pour certaines sélections : il faut décoder statut, numéro et valeur ensemble. Les champs vides ou tirets ne constituent pas un CC disponible. Un bouton documenté `0/127` peut être un événement de relâchement/appui : ne pas supposer que sa valeur est l'état persistant du traitement.

Les faders CH 1–4 utilisent CC 17, 18, 19 et 20, avec **0 en haut et 127 en bas**. TRIM est CC 1, 6, 12, 80 ; EQ HIGH 2, 7, 14, 81 ; MID 3, 8, 15, 92 ; LOW 4, 9, 21, 82. La table décrit une position sur 0–127 et donne des extrêmes nominaux ; il ne faut ni interpoler linéairement les dB ni supposer que le mode ISO a la même courbe. COLOR est CC 5, 10, 22, 83. Le crossfader utilise CC 11, de 0 à gauche à 127 à droite. Les affectations des voies 1 à 4 utilisent CC 65–68, avec les valeurs 0 pour A, 64 pour THRU et 127 pour B. MASTER LEVEL utilise CC 24. Les numéros sont en décimal.

La section EFFECT liste des messages distincts pour les sélections Beat FX (DELAY, ECHO, etc.), les cibles CH 1–4, MIC, CF.A, CF.B, MASTER, ainsi que TIME, LEVEL/DEPTH, ON/OFF et les bandes fréquentielles. TIME est un encodeur relatif : 1–30 et 98–127 codent les variations signées limitées à ±30, pas une valeur absolue en millisecondes. Un sélecteur produit des événements identifiés par commande et valeur, et non nécessairement une unique énumération absolue ; la table associe un numéro de CC à chaque choix. Sound Color : boutons SPACE, DUB ECHO, SWEEP, NOISE, CRUSH, FILTER, commande globale PARAMETER et COLOR par voie sont distincts ; un type sélectionné ne garantit pas un effet audible. Beat FX : séparer type, cible, activation, paramètres et bandes ; une queue d'effet peut persister après coupure. Ne pas confondre activation, appui et son effectivement traité.

Le [manuel officiel](https://downloads.support.alphatheta.com/manuals/all-in-one-dj-systems/XDJ-AZ/XDJ-AZ_DRI1937C_manual_FR.pdf) décrit SOFTWARE CONTROL via USB, activé par deck. Charger sur ce deck un morceau depuis une autre source désactive son mode de commande. La liste ne garantit pas que tous ces messages soient émis en lecture autonome ni qu'un instantané complet soit envoyé à la connexion. Tester ces conditions avant de promettre l'affichage. Au démarrage ou après reconnexion, conserver chaque propriété **inconnue** jusqu'à observation ou synchronisation vérifiée ; un événement relatif sans valeur initiale ne crée pas une valeur absolue fiable.

## Point de mesure et échelle audio

Sur la console, le vumètre de voie mesure le signal **avant le fader de voie**. Le vumètre master suit le signal des sorties MASTER 1/2. Le manuel donne −26 à +6 dB pour les potentiomètres en EQ et −∞ à +6 dB en ISO. Le protocole Ethernet actuellement lu ne transmet pas ces mesures de niveau à DJlink. [Manuel AlphaTheta, section audio](https://downloads.support.alphatheta.com/manuals/all-in-one-dj-systems/XDJ-AZ/html/en/000COV_en/Audio_output/Audio_output.htm)

Si un essai confirme une seule paire USB de mix stéréo, afficher **un seul indicateur master L/R**, avec la source et le point de prise vérifiés. Réserver les indicateurs par deck à des flux séparés dont l’affectation physique a été confirmée.

Le manuel documente `USB Output Level` à −19, −15, −10 ou −5 dB et `Mic Output to USB`, distinct de `Mic Output to Master REC` ([réglages officiels](https://downloads.support.alphatheta.com/manuals/all-in-one-dj-systems/XDJ-AZ/html/fr/000COV_fr/R%C3%A9glages/R%C3%A9glages.htm)). Il existe donc une sortie audio vers le port USB-C ; cela ne démontre pas à lui seul le numéro de paire, son identité exacte avec MASTER REC ou MASTER 1/2, sa position avant/après MASTER LEVEL, ni des pistes séparées par canal. Énumérer les entrées dans Core Audio sur macOS ou via le pilote audio dédié et ASIO sur Windows. Le manuel ne demande aucun pilote dédié sur macOS et distingue le pilote audio Windows du pilote Link Export USB de rekordbox. [Configuration PC/Mac](https://downloads.support.alphatheta.com/manuals/all-in-one-dj-systems/XDJ-AZ/html/en/000COV_en/PC_Mac_setup/PC_Mac_setup.htm?rhtocid=_3)

Pour PCM ou interface analogique, définir explicitement fenêtre et ballistique : par exemple crête d'échantillons et RMS de chaque canal L/R, en dBFS ; silence = −∞ et 0 dBFS = pleine échelle numérique. Ceci n'est ni LUFS, ni true peak, ni le niveau des LED de l'AZ. USB Output Level, gain d'interface analogique, atténuation, limiteur et point de prise modifient la comparaison. MASTER 1 XLR équilibré et MASTER 2 RCA fournissent un mix, et leur niveau électrique nécessite une interface et un étalonnage pour une lecture dBu. La sortie BOOTH (TRS équilibrée) a son propre niveau et ses propres réglages. Le Master REC écrit un WAV du mix master sur une clé USB, avec un réglage d'inclusion du micro distinct de celui de l'USB-C. L'enregistrement sur clé est indisponible si Bluetooth est sélectionné comme entrée. [Sorties audio et enregistrement](https://downloads.support.alphatheta.com/manuals/all-in-one-dj-systems/XDJ-AZ/XDJ-AZ_DRI1937C_manual_FR.pdf)

## Affectation, fraîcheur et présentation

De gauche à droite, les voies du mixeur sont CH 3, CH 1, CH 2, CH 4. Les commandes de lecture de gauche alternent entre decks 1 et 3 et celles de droite entre decks 2 et 4. CH 3 et CH 4 peuvent recevoir DECK/PC, LINE, PHONO ou Bluetooth. Le réglage PRO DJ LINK Mode est sur Off par défaut et permet les quatre decks internes. Sur On, il sert à connecter des lecteurs compatibles par câble et désactive les decks internes 3 et 4. Le Wi-Fi interne exclut cette connexion avec les lecteurs. [Manuel AlphaTheta, commandes et réglages](https://downloads.support.alphatheta.com/manuals/all-in-one-dj-systems/XDJ-AZ/XDJ-AZ_DRI1937C_manual_FR.pdf)

Un numéro de lecteur réseau n'identifie donc pas automatiquement la source audible sur une voie ; un périphérique externe, une sélection modifiée ou un routage logiciel casse cette association. Le master de tempo n'est pas la sortie master audio. Associer seulement sur preuve : source et voie, identité de l'appareil, mode, génération et horodatage ; sinon afficher « source inconnue ».

Distinguer indisponible, inconnu initial, observé, périmé et déconnecté ; ne pas remplacer absence par zéro ou OFF. Invalider les associations et les commandes lors de changement de source, deck, mode, interface ou reconnexion ; conserver l'âge et la provenance de chaque observation. Un timeout de statut deck ne suffit pas à dater un contrôle MIDI immobile : il faut signaler la connexion et la dernière observation séparément, sans prétendre qu'une valeur ancienne est actuelle. Les mesures PCM cessent à la perte de flux ; distinguer silence mesuré et absence de données. Les générations déjà utilisées par DJLink pour les sources et waves constituent un modèle utile, sans prétendre qu'elles assurent aujourd'hui la fraîcheur MIDI ou audio.

## Essais sur matériel nécessaires

1. Noter firmware, OS/pilote, mode, connexions et réglages ; capturer paquets Ethernet filaires et statuts Beat Link 8.0.0, puis comparer la préversion sans l'assimiler à la stable. Manœuvrer faders, crossfader, trim, EQ, FX et sources un par un, noter les messages et les données absentes.
2. Surveiller le port MIDI brut avant/après connexion, en autonome puis SOFTWARE CONTROL ; actionner chaque contrôle, relever statut, canal, Data1, Data2 et relâchement, puis débrancher/rebrancher sans mouvement. Vérifier si un état initial complet existe et si une autre application monopolise le port.
3. Pour chaque type/cible/on-off Beat FX et Sound Color, comparer messages, LED et son ; vérifier TIME relatif, LEVEL/DEPTH, bandes, sélections, changement externe, valeurs extrêmes, comportement au démarrage et queues d'effet.
4. Énumérer toutes les entrées PCM USB et enregistrer chaque paire : jouer une seule source à la fois, puis varier faders, EQ, FX, master, micro et `USB Output Level`. Comparer simultanément MASTER 1/2 avec une interface calibrée et Master REC ; vérifier si chaque voie est isolée ou si seul un mix existe, et son point exact.
5. Tester voies 3/4 en DECK, LINE, PHONO et Bluetooth, logiciel et lecteurs externes ; vérifier affectation réseau/voie, changement en lecture, plusieurs appareils, perte de réseau/USB et reprise. Vérifier aussi la coexistence d’Ethernet, du MIDI et de la capture audio USB. Consigner les délais, la fréquence d’échantillonnage, la taille du tampon et les réglages utilisés par configuration.

Une simulation peut vérifier le décodage des messages et l’affichage des valeurs inconnues, anciennes ou absentes. Les essais sur l’AZ établissent quels messages et flux sont disponibles dans chaque mode. Pour identifier précisément la version testée, suivre le [guide AlphaTheta de vérification du firmware](https://downloads.support.alphatheta.com/manuals/all-in-one-dj-systems/XDJ-AZ/XDJ-AZ_update_guide_En2.pdf).
